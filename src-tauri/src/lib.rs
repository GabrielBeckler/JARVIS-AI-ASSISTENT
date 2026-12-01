mod browser;
mod chat_store;
#[cfg(target_os = "linux")]
mod custom_commands;
mod essay;
mod github;
mod local_tools;
mod ollama;
mod project_git;
mod projects;
mod system_metrics;
mod voice;
#[cfg(target_os = "linux")]
mod wake;
mod web_search;

use serde::Serialize;
use std::{
    collections::{HashMap, HashSet},
    path::Path,
    sync::{Mutex, OnceLock},
    time::Instant,
};
use tauri::ipc::Channel;
use tauri_plugin_dialog::DialogExt;
use tokio_util::sync::CancellationToken;

#[derive(Default)]
struct ChatCancellationRegistry {
    active: HashMap<String, CancellationToken>,
    cancelled_before_start: HashSet<String>,
}

static CHAT_CANCELLATIONS: OnceLock<Mutex<ChatCancellationRegistry>> = OnceLock::new();

fn chat_cancellations() -> &'static Mutex<ChatCancellationRegistry> {
    CHAT_CANCELLATIONS.get_or_init(|| Mutex::new(ChatCancellationRegistry::default()))
}

struct RequestCancellation<'a> {
    id: &'a str,
    token: CancellationToken,
}

impl<'a> RequestCancellation<'a> {
    fn begin(id: &'a str) -> Self {
        let token = CancellationToken::new();
        let mut registry = chat_cancellations()
            .lock()
            .expect("chat cancellation registry poisoned");
        if registry.cancelled_before_start.remove(id) {
            token.cancel();
        }
        registry.active.insert(id.to_owned(), token.clone());
        Self { id, token }
    }
}

impl Drop for RequestCancellation<'_> {
    fn drop(&mut self) {
        chat_cancellations()
            .lock()
            .expect("chat cancellation registry poisoned")
            .active
            .remove(self.id);
    }
}

#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

#[tauri::command]
async fn ollama_list_models(
    base_url: String,
) -> Result<Vec<ollama::OllamaModel>, ollama::OllamaError> {
    ollama::list_models(&base_url).await
}

#[tauri::command]
async fn local_tool_execute(
    request: local_tools::LocalToolRequest,
) -> Result<local_tools::LocalToolResult, String> {
    tauri::async_runtime::spawn_blocking(move || local_tools::execute(request))
        .await
        .map_err(|error| format!("Falha ao executar ferramenta local: {error}"))
}

#[derive(Debug, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
enum ChatStreamEvent {
    Generating,
    PreparingResearch,
    PreparingEssay,
    Content { content: String },
}

#[derive(Serialize)]
struct ChatResponse {
    #[serde(flatten)]
    completion: ollama::ChatCompletion,
    sources: Vec<web_search::WebSource>,
    notice: Option<String>,
    timings: ChatTimings,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ChatTimings {
    search_ms: Option<u128>,
    context_ms: u128,
    generation_ms: u128,
}

#[tauri::command]
async fn ollama_chat(
    request_id: String,
    base_url: String,
    model: String,
    mut messages: Vec<ollama::ChatMessage>,
    think: Option<bool>,
    keep_alive: Option<String>,
    research: Option<web_search::ResearchPlan>,
    essay: Option<essay::EssayRequest>,
    on_event: Channel<ChatStreamEvent>,
) -> Result<ChatResponse, ollama::OllamaError> {
    let request = RequestCancellation::begin(&request_id);
    let cancellation = request.token.clone();
    let result = async {
        let mut notice = None;
        let mut search_ms = None;
        let evidence = if let Some(plan) = &research {
            let started = Instant::now();
            let outcome = web_search::research(plan, &cancellation).await;
            search_ms = Some(started.elapsed().as_millis());
            match outcome {
                Ok(found) => {
                    notice = found.notice;
                    if essay.is_none() && found.results.is_empty() {
                        return Err(ollama::OllamaError::web_search(notice.unwrap_or_else(|| "A pesquisa não conseguiu verificar as informações solicitadas.".into())));
                    }
                    found.results
                }
                Err(error) if essay.is_some() && !cancellation.is_cancelled() => {
                    notice = Some(error);
                    Vec::new()
                }
                Err(error) => return Err(ollama::OllamaError::web_search(error)),
            }
        } else {
            Vec::new()
        };
        if research.as_ref().is_some_and(|plan| plan.detailed) && !evidence.is_empty() {
            let method = "A base consultada foi composta pelos trechos retornados pelo buscador.";
            notice = Some(match notice {
                Some(previous) => format!("{method} {previous}"),
                None => method.into(),
            });
        }
        let context_started = Instant::now();
        let verify_research = essay.is_none() && research.as_ref().is_some_and(|plan| plan.verified);
        if let Some(plan) = research.as_ref().filter(|_| essay.is_none()) {
            if verify_research {
                web_search::add_findings_context(&mut messages, &evidence);
            } else {
                web_search::add_search_context(&mut messages, &evidence, plan.detailed);
            }
        }
        let context_ms = context_started.elapsed().as_millis();
        let generation_started = Instant::now();
        let (completion, cited) = if let Some(request) = &essay {
            on_event.send(ChatStreamEvent::PreparingEssay).map_err(|_| ollama::OllamaError::channel_closed())?;
            let result = essay::compose(request, &messages, &evidence, |stage, max_tokens, schema| {
                let cancellation = cancellation.clone();
                let base_url = &base_url;
                let model = &model;
                let keep_alive = keep_alive.as_deref();
                async move {
                    ollama::chat_with_options(base_url, model, &stage, ollama::ChatOptions {
                        think: Some(false), keep_alive, json: true, schema: schema.as_ref(), max_tokens: Some(max_tokens),
                    }, cancellation, |_| Ok(())).await
                }
            }).await?;
            if let Some(limitations) = result.notice {
                notice = Some([notice.as_deref(), Some(&limitations)].into_iter().flatten().collect::<Vec<_>>().join(" "));
            }
            (result.completion, result.cited)
        } else if verify_research {
            on_event.send(ChatStreamEvent::PreparingResearch).map_err(|_| ollama::OllamaError::channel_closed())?;
            let schema = web_search::findings_schema(evidence.len());
            let mut completion = tokio::time::timeout(std::time::Duration::from_secs(55), ollama::chat_with_options(
                &base_url, &model, &messages,
                ollama::ChatOptions { think: Some(false), keep_alive: keep_alive.as_deref(), schema: Some(&schema), max_tokens: Some(720), ..Default::default() },
                cancellation, |_| Ok(()),
            )).await.map_err(|_| ollama::OllamaError::web_search("O modelo excedeu o tempo de preparação dos achados.".into()))??;
            let (answer, cited, omitted) = web_search::verify_findings(&completion.content, &evidence).map_err(ollama::OllamaError::web_search)?;
            completion.content = answer;
            if omitted {
                notice = Some([notice.as_deref(), Some("Os achados sem apoio em um trecho correspondente foram descartados.")].into_iter().flatten().collect::<Vec<_>>().join(" "));
            }
            (completion, cited)
        } else {
            on_event.send(ChatStreamEvent::Generating).map_err(|_| ollama::OllamaError::channel_closed())?;
            let mut completion = ollama::chat(
                &base_url, &model, &messages, think, keep_alive.as_deref(), cancellation,
                |content| on_event.send(ChatStreamEvent::Content { content }).map_err(|_| ollama::OllamaError::channel_closed()),
            ).await?;
            let mut cited = HashSet::new();
            if research.is_some() {
                let (reviewed, found, invalid) = web_search::review_citations(&completion.content, evidence.len());
                completion.content = reviewed;
                cited = found;
                if invalid || cited.is_empty() {
                    let note = if cited.is_empty() {
                        "A resposta não identificou trechos que confirmassem as afirmações externas."
                    } else { "Algumas referências da resposta não puderam ser associadas aos resultados da busca." };
                    notice = Some([notice.as_deref(), Some(note)].into_iter().flatten().collect::<Vec<_>>().join(" "));
                }
            }
            (completion, cited)
        };
        Ok(ChatResponse {
            completion,
            sources: web_search::source_links(&evidence, &cited),
            notice,
            timings: ChatTimings { search_ms, context_ms, generation_ms: generation_started.elapsed().as_millis() },
        })
    }
    .await;
    result
}

#[tauri::command]
fn ollama_cancel_chat(request_id: String) -> bool {
    let mut registry = chat_cancellations()
        .lock()
        .expect("chat cancellation registry poisoned");
    if let Some(cancellation) = registry.active.get(&request_id).cloned() {
        cancellation.cancel();
        true
    } else {
        if registry.cancelled_before_start.len() >= 256 {
            registry.cancelled_before_start.clear();
        }
        registry.cancelled_before_start.insert(request_id);
        true
    }
}

#[tauri::command]
async fn export_markdown_dialog(
    app: tauri::AppHandle,
    suggested_name: String,
    content: String,
) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let selected = app
            .dialog()
            .file()
            .set_file_name(suggested_name)
            .add_filter("Markdown", &["md"])
            .blocking_save_file();
        let Some(path) = selected else {
            return Ok(false);
        };
        let path = path
            .into_path()
            .map_err(|error| format!("Caminho de exportação inválido: {error}"))?;
        write_markdown_file(&path, &content)?;
        Ok(true)
    })
    .await
    .map_err(|error| format!("Falha ao abrir diálogo de exportação: {error}"))?
}

fn write_markdown_file(path: &Path, content: &str) -> Result<(), String> {
    std::fs::write(path, content)
        .map_err(|error| format!("Falha ao gravar arquivo Markdown: {error}"))
}

#[cfg(test)]
mod export_tests {
    use super::write_markdown_file;

    #[test]
    fn reports_markdown_write_failures() {
        let directory = std::env::temp_dir();
        let error = write_markdown_file(&directory, "# teste").unwrap_err();
        assert!(error.starts_with("Falha ao gravar arquivo Markdown:"));
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(target_os = "linux")]
    let builder = builder
        .plugin(tauri_plugin_single_instance::init(|app, args, _| {
            if !args.iter().any(|arg| arg == wake::BACKGROUND_ARG) {
                wake::show_window(app);
            }
        }))
        .manage(wake::WakeState::default())
        .setup(|app| {
            wake::setup(app.handle());
            Ok(())
        });
    #[cfg(not(target_os = "linux"))]
    let builder = builder.setup(|app| {
        use tauri::Manager;
        if let Some(window) = app.get_webview_window("main") {
            window.show()?;
        }
        Ok(())
    });

    #[cfg(target_os = "linux")]
    let builder = builder.manage(custom_commands::CommandStore::default());
    builder
        .manage(github::Github::default())
        .manage(voice::VoiceState::default())
        .on_window_event(|window, event| {
            use tauri::Manager;
            if window.label() != "main" {
                return;
            }
            match event {
                #[cfg(target_os = "linux")]
                tauri::WindowEvent::CloseRequested { api, .. }
                    if wake::close_to_tray(window.app_handle()) =>
                {
                    if window.hide().is_ok() {
                        api.prevent_close();
                    }
                }
                tauri::WindowEvent::Destroyed => {
                    #[cfg(target_os = "linux")]
                    wake::shutdown(window.app_handle());
                    window.state::<voice::VoiceState>().shutdown();
                }
                _ => {}
            }
        })
        .plugin(tauri_plugin_sql::Builder::default().build())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            greet,
            chat_store::chat_store_database_url,
            chat_store::initialize_chat_store,
            chat_store::save_chat_store,
            github::github_connection,
            github::github_connect,
            github::github_poll,
            github::github_cancel,
            github::github_disconnect,
            github::github_repository,
            github::github_calendar,
            projects::projects_load,
            projects::project_choose_folder,
            projects::project_save,
            projects::project_flags,
            projects::project_remove,
            projects::project_link_conversation,
            projects::project_folder_status,
            projects::project_git_status,
            projects::project_action,
            projects::project_open_repository,
            system_metrics::system_snapshot,
            ollama_list_models,
            local_tool_execute,
            browser::browser_open,
            browser::browser_open_application,
            browser::browser_find_youtube,
            #[cfg(target_os = "linux")]
            custom_commands::custom_commands_list,
            #[cfg(target_os = "linux")]
            custom_commands::custom_commands_apps,
            #[cfg(target_os = "linux")]
            custom_commands::custom_command_save,
            #[cfg(target_os = "linux")]
            custom_commands::custom_command_delete,
            #[cfg(target_os = "linux")]
            custom_commands::custom_command_run,
            ollama_chat,
            ollama_cancel_chat,
            export_markdown_dialog,
            voice::voice_reserve,
            voice::voice_capture,
            voice::voice_speak,
            voice::voice_control,
            #[cfg(target_os = "linux")]
            wake::wake_status,
            #[cfg(target_os = "linux")]
            wake::voice_session_configure,
            #[cfg(target_os = "linux")]
            wake::wake_configure,
            #[cfg(target_os = "linux")]
            wake::wake_autostart,
            #[cfg(target_os = "linux")]
            wake::wake_acknowledge,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
