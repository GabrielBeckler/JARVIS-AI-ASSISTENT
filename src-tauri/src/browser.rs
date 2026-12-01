#[cfg(target_os = "linux")]
pub(crate) mod firefox;
#[cfg(target_os = "linux")]
pub(crate) mod linux;

use std::collections::HashSet;

use reqwest::Url;
use serde::{Deserialize, Serialize};
use tokio_util::sync::CancellationToken;

use crate::{
    RequestCancellation,
    web_search::{self, SearchResult, normalize},
};

const INVALID_URL: &str =
    "Informe um endereço HTTP ou HTTPS válido, sem espaços ou credenciais na URL.";
const INVALID_QUERY: &str =
    "Use uma consulta de 1 a 300 caracteres, sem caminhos, arquivos locais ou credenciais.";
const CANCELLED: &str = "Navegação cancelada.";
const YOUTUBE_HOST: &str = "www.youtube.com";
const PRIVATE_PARAMETERS: &[&str] = &[
    "senha",
    "password",
    "token",
    "access_token",
    "refresh_token",
    "id_token",
    "api_key",
    "apikey",
    "cookie",
    "session",
    "sessionid",
    "secret",
    "cpf",
];

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum BrowserMode {
    Tab,
    Window,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Engine {
    Web,
    Youtube,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum BrowserTarget {
    Url { url: String },
    Search { query: String, engine: Engine },
    Blank,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct SavedBrowserTarget {
    #[serde(flatten)]
    pub target: BrowserTarget,
    pub mode: BrowserMode,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DesktopApplication {
    Spotify,
    VsCode,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum DesktopLaunch {
    Launched,
    Unavailable,
}

#[derive(Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Media {
    Channel,
    Video,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct Candidate {
    title: String,
    url: String,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum Lookup {
    Found { candidate: Candidate },
    Choices { candidates: Vec<Candidate> },
    Missing,
    Unavailable,
}

fn http_url(value: &str) -> Result<Url, &'static str> {
    let value = value.trim();
    let (scheme, address) = value.split_once("://").ok_or(INVALID_URL)?;
    if !matches!(scheme.to_ascii_lowercase().as_str(), "http" | "https")
        || address.is_empty()
        || address.starts_with('/')
        || value.len() > 4096
        || value
            .chars()
            .any(|ch| ch.is_control() || ch.is_whitespace() || ch == '\\')
    {
        return Err(INVALID_URL);
    }
    let url = Url::parse(value).map_err(|_| INVALID_URL)?;
    if url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || address
            .split(['/', '?', '#'])
            .next()
            .is_some_and(|authority| authority.contains('@'))
    {
        return Err(INVALID_URL);
    }
    Ok(url)
}

fn query_text(value: &str) -> Result<&str, &'static str> {
    let value = value.trim();
    if value.is_empty() || value.chars().count() > 300 || value.chars().any(char::is_control) {
        return Err(INVALID_QUERY);
    }
    let lower = value.to_lowercase();
    let private_value = has_private_assignment(&lower);
    let local_path = lower.split_whitespace().any(|word| {
        let word = word.trim_matches(|ch| {
            matches!(
                ch,
                '"' | '\'' | '(' | ')' | '[' | ']' | ',' | ';' | '!' | '?'
            )
        });
        word.starts_with(['/', '~'])
            || word.starts_with("./")
            || word.starts_with("../")
            || word.contains('\\')
            || word.contains("://")
            || word.starts_with("file:")
            || word.get(1..3) == Some(":/")
            || word.contains('@') && !word.starts_with('@')
            || word
                .trim_end_matches('.')
                .rsplit_once('.')
                .is_some_and(|(_, ext)| {
                    matches!(
                        ext,
                        "txt"
                            | "pdf"
                            | "csv"
                            | "docx"
                            | "xlsx"
                            | "sqlite"
                            | "env"
                            | "pem"
                            | "odt"
                            | "json"
                            | "log"
                            | "md"
                            | "conf"
                            | "key"
                    )
                })
    });
    if private_value || local_path {
        return Err(INVALID_QUERY);
    }
    Ok(value)
}

fn has_private_assignment(value: &str) -> bool {
    PRIVATE_PARAMETERS.iter().any(|key| {
        value.match_indices(key).any(|(start, _)| {
            value[start + key.len()..]
                .trim_start()
                .starts_with(['=', ':'])
        })
    })
}

pub(crate) fn direct_url(value: &str) -> Result<Url, &'static str> {
    let url = http_url(value)?;
    let private = url
        .query_pairs()
        .any(|(key, _)| PRIVATE_PARAMETERS.contains(&key.to_ascii_lowercase().as_str()));
    let private_fragment = url
        .fragment()
        .is_some_and(|fragment| has_private_assignment(&fragment.to_ascii_lowercase()));
    if private || private_fragment {
        return Err(INVALID_URL);
    }
    Ok(url)
}

fn search_url(query: &str, engine: Engine) -> Result<Url, &'static str> {
    let query = query_text(query)?;
    let (url, key) = match engine {
        Engine::Web => ("https://duckduckgo.com/", "q"),
        Engine::Youtube => ("https://www.youtube.com/results", "search_query"),
    };
    let mut url = Url::parse(url).expect("valid constant search URL");
    url.query_pairs_mut().append_pair(key, query);
    Ok(url)
}

impl BrowserTarget {
    fn resolve_url(self) -> Result<String, &'static str> {
        match self {
            Self::Url { url } => Ok(direct_url(&url)?.into()),
            Self::Search { query, engine } => Ok(search_url(&query, engine)?.into()),
            Self::Blank => Ok("about:blank".into()),
        }
    }
}

#[tauri::command]
pub async fn browser_open(
    target: BrowserTarget,
    mode: BrowserMode,
    request_id: String,
) -> Result<(), String> {
    let request = RequestCancellation::begin(&request_id);
    let url = target.resolve_url()?;
    #[cfg(target_os = "linux")]
    {
        let cancellation = request.token.clone();
        tauri::async_runtime::spawn_blocking(move || firefox::open(mode, &url, &cancellation))
            .await
            .map_err(|_| "Não consegui concluir a abertura do Firefox.")?
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = (request, mode, url);
        Err("A navegação do J está disponível no Linux.".into())
    }
}

#[tauri::command]
pub async fn browser_open_application(
    application: DesktopApplication,
    request_id: String,
) -> Result<DesktopLaunch, String> {
    let request = RequestCancellation::begin(&request_id);
    #[cfg(target_os = "linux")]
    {
        let cancellation = request.token.clone();
        tauri::async_runtime::spawn_blocking(move || {
            linux::open_application(application, &cancellation)
        })
        .await
        .map_err(|_| "Não consegui concluir a abertura do aplicativo.")?
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = (request, application);
        Ok(DesktopLaunch::Unavailable)
    }
}

#[tauri::command]
pub async fn browser_find_youtube(
    query: String,
    media: Media,
    request_id: String,
) -> Result<Lookup, String> {
    let request = RequestCancellation::begin(&request_id);
    let cancellation = &request.token;
    lookup_with(&query, media, cancellation, |query| async move {
        web_search::search(&query, cancellation).await
    })
    .await
}

async fn lookup_with<F>(
    query: &str,
    media: Media,
    cancellation: &CancellationToken,
    fetch: impl FnOnce(String) -> F,
) -> Result<Lookup, String>
where
    F: std::future::Future<Output = Result<Vec<SearchResult>, String>>,
{
    let query = query_text(query)?;
    let response = tokio::select! {
        biased;
        _ = cancellation.cancelled() => return Err(CANCELLED.into()),
        response = fetch(format!("{query} site:youtube.com")) => response,
    };
    if cancellation.is_cancelled() {
        return Err(CANCELLED.into());
    }
    Ok(match response {
        Ok(results) => rank_youtube(query, media, results),
        Err(_) => Lookup::Unavailable,
    })
}

fn youtube_url(value: &str, media: Media) -> Option<Url> {
    let input = http_url(value).ok()?;
    if input.port().is_some() {
        return None;
    }
    let host = input.host_str()?;
    let site = matches!(host, YOUTUBE_HOST | "youtube.com" | "m.youtube.com");
    let parts: Vec<_> = input.path_segments()?.collect();
    let parts = parts.strip_suffix(&[""]).unwrap_or(&parts);
    let mut safe = Url::parse("https://www.youtube.com/").ok()?;
    match media {
        Media::Video => {
            let id = match (host, parts) {
                ("youtu.be", [id]) => Some((*id).into()),
                (_, ["shorts" | "live", id]) if site => Some((*id).into()),
                (_, ["watch"]) if site => {
                    let mut ids = input
                        .query_pairs()
                        .filter(|(key, _)| key == "v")
                        .map(|(_, id)| id);
                    let id = ids.next()?;
                    if ids.next().is_some() {
                        return None;
                    }
                    Some(id)
                }
                _ => None,
            }?;
            if id.len() != 11 || !valid_identifier(&id) {
                return None;
            }
            safe.set_path("/watch");
            safe.query_pairs_mut().append_pair("v", &id);
        }
        Media::Channel if site => {
            let path = match parts {
                ["channel", id]
                    if id.starts_with("UC") && id.len() == 24 && valid_identifier(id) =>
                {
                    input.path()
                }
                [name] if name.strip_prefix('@').is_some_and(valid_channel_name) => input.path(),
                ["c" | "user", name] if valid_channel_name(name) => input.path(),
                _ => return None,
            };
            safe.set_path(path.trim_end_matches('/'));
        }
        Media::Channel => return None,
    }
    Some(safe)
}

fn valid_identifier(value: &str) -> bool {
    !value.is_empty()
        && value
            .as_bytes()
            .iter()
            .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, b'_' | b'-'))
}

fn valid_channel_name(value: &str) -> bool {
    !matches!(value, "." | "..")
        && !value.is_empty()
        && value.len() <= 150
        && value
            .as_bytes()
            .iter()
            .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, b'_' | b'-' | b'.' | b'%'))
        && !value.to_ascii_lowercase().contains("%2f")
        && !value.to_ascii_lowercase().contains("%5c")
}

fn rank_youtube(query: &str, media: Media, results: Vec<SearchResult>) -> Lookup {
    let name = normalize(query);
    if name.is_empty() {
        return Lookup::Missing;
    }
    let mut ranked = Vec::new();
    for item in results {
        let Some(url) = youtube_url(&item.url, media) else {
            continue;
        };
        let title = item
            .title
            .strip_suffix(" - YouTube")
            .unwrap_or(&item.title)
            .trim();
        let label = normalize(title);
        let title_score = name_score(&name, &label);
        let handle_score = url
            .path()
            .strip_prefix("/@")
            .map_or(0, |handle| name_score(&name, &normalize(handle)));
        let score = title_score.max(handle_score);
        if score > 0 && !title.is_empty() {
            ranked.push((
                score,
                Candidate {
                    title: title.into(),
                    url: url.into(),
                },
            ));
        }
    }
    ranked.sort_by_key(|(score, _)| std::cmp::Reverse(*score));
    let mut seen = HashSet::new();
    ranked.retain(|(_, item)| seen.insert(item.url.clone()));
    match ranked.as_slice() {
        [] => Lookup::Missing,
        [(3, _)] => Lookup::Found {
            candidate: ranked.remove(0).1,
        },
        _ => Lookup::Choices {
            candidates: ranked.into_iter().take(5).map(|(_, item)| item).collect(),
        },
    }
}

fn name_score(query: &str, title: &str) -> u8 {
    if query == title {
        return 3;
    }
    let short: String = query.chars().filter(|ch| *ch != ' ').collect();
    let long: String = title.chars().filter(|ch| *ch != ' ').collect();
    if short == long {
        return 3;
    }
    if (query.contains(' ') || short.chars().count() >= 6)
        && format!(" {title} ").contains(&format!(" {query} "))
    {
        return 2;
    }
    let count = short.chars().count();
    let tolerance = if count >= 7 { 2 } else { 1 };
    if count >= 5 && edit_distance(&short, &long) <= tolerance {
        1
    } else {
        0
    }
}

fn edit_distance(left: &str, right: &str) -> usize {
    let right: Vec<_> = right.chars().collect();
    let mut row: Vec<_> = (0..=right.len()).collect();
    for (i, a) in left.chars().enumerate() {
        let mut diagonal = row[0];
        row[0] = i + 1;
        for (j, b) in right.iter().enumerate() {
            let previous = row[j + 1];
            row[j + 1] = (previous + 1)
                .min(row[j] + 1)
                .min(diagonal + usize::from(a != *b));
            diagonal = previous;
        }
    }
    row[right.len()]
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hit(title: &str, url: &str) -> SearchResult {
        SearchResult {
            title: title.into(),
            url: url.into(),
            content: String::new(),
        }
    }

    #[test]
    fn validates_urls_before_the_firefox_command() {
        assert!(http_url("https://www.mozilla.org").is_ok());
        assert!(http_url("http://127.0.0.1:8080").is_ok());
        for invalid in [
            "https:",
            "https:///example.test",
            "https://exa mple.test",
            "http://",
            "https://user:pass@example.test/",
            "https://@example.test/",
            "https://example.test/ && touch /tmp/elsewhere",
            "https://example.test\\@elsewhere.test",
            "https://example.test/\r\n--new-window",
            "--new-window",
            "javascript:alert(1)",
            "file:///home/user/a",
            "data:text/html,...",
            "about:blank",
            "ftp://example.test/",
        ] {
            assert_eq!(http_url(invalid), Err(INVALID_URL), "{invalid}");
        }
        assert_eq!(BrowserTarget::Blank.resolve_url().unwrap(), "about:blank");
        assert_eq!(
            direct_url("https://example.test/?%74oken=secret"),
            Err(INVALID_URL)
        );
        assert_eq!(
            direct_url("https://example.test/#access_token=secret"),
            Err(INVALID_URL)
        );
        assert!(direct_url("https://example.test/?q=educação").is_ok());
    }

    #[test]
    fn encodes_search_as_one_query_parameter_and_rejects_local_or_secret_inputs() {
        let term = "educação, ciência & C++?";
        let url = search_url(term, Engine::Web).unwrap();
        assert_eq!(url.host_str(), Some("duckduckgo.com"));
        assert_eq!(
            url.query_pairs().collect::<Vec<_>>(),
            vec![("q".into(), term.into())]
        );
        assert!(url.as_str().contains("educa%C3%A7%C3%A3o%2C"));
        let youtube = search_url("Alô Zoca", Engine::Youtube).unwrap();
        assert_eq!(
            youtube.as_str(),
            "https://www.youtube.com/results?search_query=Al%C3%B4+Zoca"
        );
        for private in [
            "conteúdo /home/user/a",
            "consulte ~/segredo",
            ".env",
            "anexo.pdf",
            "password: segredo",
            "cookie = sid",
            "c:\\temp\\item",
            "contato pessoa@example.test",
            "https://example.test/?token=chave",
            "texto\ncom dados",
        ] {
            assert_eq!(query_text(private), Err(INVALID_QUERY), "{private}");
        }
    }

    #[test]
    fn validates_result_host_type_and_removes_tracking_fields() {
        let video =
            youtube_url("https://youtu.be/dQw4w9WgXcQ?si=abc#fragment", Media::Video).unwrap();
        assert_eq!(
            video.as_str(),
            "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
        );
        let channel = youtube_url(
            "https://m.youtube.com/@Al%C3%B4Zoca?cookie=abc",
            Media::Channel,
        )
        .unwrap();
        assert_eq!(channel.as_str(), "https://www.youtube.com/@Al%C3%B4Zoca");
        for invalid in [
            "https://youtube.com.example.test/@Zoca",
            "https://youtube.com@host.test/@Zoca",
            "https://youtube.com:1234/@Zoca",
            "https://youtube.com/watch?v=dQw4w9WgXcQ",
            "https://youtube.com/@Zoca/videos",
            "https://youtube.com/@test%2Felsewhere",
        ] {
            assert!(youtube_url(invalid, Media::Channel).is_none(), "{invalid}");
        }
        assert!(youtube_url("https://youtu.be/dQw4w9WgXcQ", Media::Channel).is_none());
        assert!(
            youtube_url(
                "https://www.youtube.com/watch?v=v1234567891&v=2",
                Media::Video
            )
            .is_none()
        );
    }

    #[test]
    fn opens_only_an_unambiguous_match_and_keeps_near_matches_for_selection() {
        let perfect = || hit("ALÔ ZOCA - YouTube", "https://youtube.com/@alozoca");
        let near = || hit("Alô Zoca Oficial", "https://youtube.com/@alozocaoficial");
        let video = || hit("Alô Zoca", "https://youtu.be/dQw4w9WgXcQ");
        assert_eq!(
            rank_youtube("Alô Zoca", Media::Channel, vec![perfect(), video()]),
            Lookup::Found {
                candidate: Candidate {
                    title: "ALÔ ZOCA".into(),
                    url: "https://www.youtube.com/@alozoca".into()
                }
            }
        );
        assert!(
            matches!(rank_youtube("alô zoca", Media::Channel, vec![near(), perfect()]), Lookup::Choices { candidates } if candidates.len() == 2 && candidates[0].title == "ALÔ ZOCA")
        );
        assert!(
            matches!(rank_youtube("Alo Zokka", Media::Channel, vec![perfect()]), Lookup::Choices { candidates } if candidates.len() == 1)
        );
        assert_eq!(
            rank_youtube("Alô Zoca", Media::Video, vec![perfect(), near()]),
            Lookup::Missing
        );
        assert!(matches!(
            rank_youtube("Alô Zoca", Media::Video, vec![perfect(), video()]),
            Lookup::Found { .. }
        ));
    }

    #[tokio::test(flavor = "current_thread")]
    async fn lookup_keeps_unavailable_distinct_from_no_results_and_honors_cancellation() {
        let cancellation = CancellationToken::new();
        assert_eq!(
            lookup_with(
                "Alô Zoca",
                Media::Channel,
                &cancellation,
                |query| async move {
                    assert_eq!(query, "Alô Zoca site:youtube.com");
                    Err("offline".into())
                }
            )
            .await
            .unwrap(),
            Lookup::Unavailable
        );
        assert_eq!(
            lookup_with("Alô Zoca", Media::Channel, &cancellation, |_| async {
                Ok(Vec::new())
            })
            .await
            .unwrap(),
            Lookup::Missing
        );

        let other = cancellation.clone();
        let task = lookup_with("Alô Zoca", Media::Channel, &cancellation, |_| async move {
            other.cancel();
            std::future::pending().await
        });
        assert_eq!(task.await.unwrap_err(), CANCELLED);
        assert_eq!(
            lookup_with("Alô Zoca", Media::Channel, &cancellation, |_| async {
                panic!("cancelled request must not start a search");
            })
            .await
            .unwrap_err(),
            CANCELLED
        );
    }
}
