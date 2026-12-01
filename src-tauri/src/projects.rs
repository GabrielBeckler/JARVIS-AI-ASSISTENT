use crate::chat_store::{app_pool, ensure_schema, retry_sqlite_busy};
use crate::github::{RepositoryData, canonical_repo_url};
use crate::local_tools::{self, LocalAction, LocalToolResult, TargetKind};
use crate::project_git::{self, GitStatus};
use serde::{Deserialize, Serialize};
use sqlx::{Row, SqlitePool, sqlite::SqliteRow};
use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
};
use tauri::AppHandle;
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

pub(crate) const MIGRATION: &str = r#"
CREATE TABLE projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    path TEXT NOT NULL UNIQUE,
    description TEXT NOT NULL,
    category TEXT NOT NULL,
    technologies TEXT NOT NULL,
    repository_url TEXT,
    favorite INTEGER NOT NULL DEFAULT 0,
    archived INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE project_conversations (
    conversation_id TEXT PRIMARY KEY NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE
);
CREATE INDEX project_conversations_project ON project_conversations(project_id);
"#;

pub(crate) const GITHUB_MIGRATION: &str = r#"
ALTER TABLE project_conversations RENAME TO project_conversations_v5;
ALTER TABLE projects RENAME TO projects_v5;
CREATE TABLE projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    path TEXT UNIQUE,
    description TEXT NOT NULL,
    category TEXT NOT NULL,
    technologies TEXT NOT NULL,
    repository_url TEXT,
    favorite INTEGER NOT NULL DEFAULT 0,
    archived INTEGER NOT NULL DEFAULT 0,
    github_data TEXT,
    CHECK (path IS NOT NULL OR repository_url IS NOT NULL)
);
INSERT INTO projects (id, name, path, description, category, technologies, repository_url, favorite, archived)
    SELECT id, name, path, description, category, technologies, repository_url, favorite, archived FROM projects_v5;
INSERT INTO sqlite_sequence (name, seq)
    SELECT 'projects', seq FROM sqlite_sequence WHERE name = 'projects_v5'
        AND NOT EXISTS (SELECT 1 FROM sqlite_sequence WHERE name = 'projects');
UPDATE sqlite_sequence SET seq = MAX(seq, COALESCE((SELECT seq FROM sqlite_sequence WHERE name = 'projects_v5'), 0))
    WHERE name = 'projects';
CREATE TABLE project_conversations (
    conversation_id TEXT PRIMARY KEY NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE
);
INSERT INTO project_conversations SELECT conversation_id, project_id FROM project_conversations_v5;
DROP TABLE project_conversations_v5;
DROP TABLE projects_v5;
CREATE INDEX project_conversations_project ON project_conversations(project_id);
"#;

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectInput {
    name: String,
    path: Option<String>,
    description: String,
    category: String,
    technologies: Vec<String>,
    repository_url: Option<String>,
    #[serde(default)]
    github: Option<RepositoryData>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    id: i64,
    #[serde(flatten)]
    data: ProjectInput,
    favorite: bool,
    archived: bool,
}

#[derive(Serialize)]
pub struct ProjectCatalog {
    projects: Vec<Project>,
    links: HashMap<String, i64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderSuggestion {
    path: String,
    name: String,
    files: Vec<String>,
    technologies: Vec<String>,
    github_url: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderStatus {
    readme_name: Option<String>,
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ProjectAction {
    OpenCode,
    OpenFolder,
    ReadReadme,
}

fn database_error(error: impl std::fmt::Display) -> String {
    format!("Não foi possível acessar os projetos no SQLite: {error}")
}

fn project_from_row(row: SqliteRow) -> Result<Project, String> {
    Ok(Project {
        id: row.try_get("id").map_err(database_error)?,
        data: ProjectInput {
            name: row.try_get("name").map_err(database_error)?,
            path: row.try_get("path").map_err(database_error)?,
            description: row.try_get("description").map_err(database_error)?,
            category: row.try_get("category").map_err(database_error)?,
            technologies: serde_json::from_str(
                row.try_get("technologies").map_err(database_error)?,
            )
            .map_err(database_error)?,
            repository_url: row.try_get("repository_url").map_err(database_error)?,
            github: row
                .try_get::<Option<&str>, _>("github_data")
                .map_err(database_error)?
                .map(serde_json::from_str)
                .transpose()
                .map_err(database_error)?,
        },
        favorite: row.try_get("favorite").map_err(database_error)?,
        archived: row.try_get("archived").map_err(database_error)?,
    })
}

async fn load_catalog(pool: &SqlitePool) -> Result<ProjectCatalog, String> {
    let mut transaction = pool.begin().await.map_err(database_error)?;
    let projects = sqlx::query("SELECT * FROM projects ORDER BY name COLLATE NOCASE, id")
        .fetch_all(&mut *transaction)
        .await
        .map_err(database_error)?
        .into_iter()
        .map(project_from_row)
        .collect::<Result<Vec<_>, _>>()?;
    let links = sqlx::query_as::<_, (String, i64)>(
        "SELECT conversation_id, project_id FROM project_conversations",
    )
    .fetch_all(&mut *transaction)
    .await
    .map_err(database_error)?
    .into_iter()
    .collect();
    transaction.commit().await.map_err(database_error)?;
    Ok(ProjectCatalog { projects, links })
}

async fn find_project(pool: &SqlitePool, id: i64) -> Result<Project, String> {
    let row = sqlx::query("SELECT * FROM projects WHERE id = ?")
        .bind(id)
        .fetch_optional(pool)
        .await
        .map_err(database_error)?
        .ok_or("Este projeto não está mais cadastrado.")?;
    project_from_row(row)
}

fn access_error(path: &Path, error: std::io::Error) -> String {
    match error.kind() {
        std::io::ErrorKind::NotFound => format!(
            "Pasta indisponível: {}. Selecione um novo caminho.",
            path.display()
        ),
        std::io::ErrorKind::PermissionDenied => {
            format!("Acesso negado à pasta {}.", path.display())
        }
        _ => format!("Não foi possível acessar {}: {error}", path.display()),
    }
}

fn canonical_folder(path: &Path) -> Result<PathBuf, String> {
    if !path.is_absolute() {
        return Err("Selecione uma pasta com caminho absoluto.".into());
    }
    let root = fs::canonicalize(path).map_err(|error| access_error(path, error))?;
    if !fs::metadata(&root)
        .map_err(|error| access_error(&root, error))?
        .is_dir()
    {
        return Err(format!("O caminho já não é uma pasta: {}.", root.display()));
    }
    fs::read_dir(&root).map_err(|error| access_error(&root, error))?;
    Ok(root)
}

fn registered_root(path: &str) -> Result<PathBuf, String> {
    let root = canonical_folder(Path::new(path))?;
    if root != Path::new(path) {
        return Err(
            "O caminho cadastrado agora aponta para outra pasta. Selecione o caminho novamente."
                .into(),
        );
    }
    Ok(root)
}

fn path_text(path: &Path) -> Result<String, String> {
    path.to_str()
        .map(str::to_owned)
        .ok_or("O caminho da pasta contém caracteres incompatíveis com o J.".into())
}

fn root_readme(root: &Path) -> Result<Option<PathBuf>, String> {
    // Only inspect direct entries. Links and special files are excluded from README reads.
    let mut best = None;
    for entry in fs::read_dir(root).map_err(|error| access_error(root, error))? {
        let entry = entry.map_err(|error| access_error(root, error))?;
        let name = entry.file_name().to_string_lossy().to_ascii_lowercase();
        let priority = match name.as_str() {
            "readme.md" => 0,
            "readme" => 1,
            "readme.txt" => 2,
            _ => continue,
        };
        if entry
            .file_type()
            .map_err(|error| access_error(root, error))?
            .is_file()
        {
            let candidate = (priority, entry.path());
            if best.as_ref().is_none_or(|current| &candidate < current) {
                best = Some(candidate);
            }
        }
    }
    Ok(best.map(|(_, path)| path))
}

fn suggest_folder(path: &Path) -> Result<FolderSuggestion, String> {
    let name = path
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or_default()
        .to_owned();
    let root = canonical_folder(path)?;
    let mut files = Vec::new();
    let mut technologies = Vec::new();
    for name in ["package.json", "Cargo.toml"] {
        if fs::symlink_metadata(root.join(name)).is_ok_and(|metadata| metadata.is_file()) {
            files.push(name.into());
            if name == "Cargo.toml" {
                technologies.push("Rust".into());
            }
        }
    }
    if let Some(readme) = root_readme(&root)?.and_then(|path| {
        path.file_name()
            .map(|name| name.to_string_lossy().into_owned())
    }) {
        files.push(readme);
    }
    Ok(FolderSuggestion {
        path: path_text(&root)?,
        name,
        files,
        technologies,
        github_url: None,
    })
}

fn repository_url(value: Option<&str>) -> Result<Option<String>, String> {
    let Some(value) = value.map(str::trim).filter(|value| !value.is_empty()) else {
        return Ok(None);
    };
    if let Ok(url) = canonical_repo_url(value) {
        return Ok(Some(url));
    }
    let url = reqwest::Url::parse(value)
        .map_err(|_| "Informe um endereço de repositório HTTP ou HTTPS válido.")?;
    if !matches!(url.scheme(), "http" | "https")
        || !value.contains("://")
        || url.host().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return Err(
            "O endereço do repositório deve usar HTTP ou HTTPS e não pode conter credenciais."
                .into(),
        );
    }
    Ok(Some(url.into()))
}

async fn save_project(
    pool: &SqlitePool,
    id: Option<i64>,
    input: &ProjectInput,
) -> Result<Project, String> {
    let name = input.name.trim();
    if name.is_empty() {
        return Err("Informe o nome do projeto.".into());
    }
    let repository = repository_url(input.repository_url.as_deref())?;
    let repo = repository
        .as_deref()
        .and_then(|url| canonical_repo_url(url).ok());
    if input.path.is_none() && repo.is_none() {
        return Err(
            "Vincule uma pasta local ou informe um endereço válido de repositório do GitHub."
                .into(),
        );
    }
    let mut seen = std::collections::HashSet::new();
    let technologies = serde_json::to_string(
        &input
            .technologies
            .iter()
            .map(|value| value.trim())
            .filter(|value| !value.is_empty() && seen.insert(value.to_lowercase()))
            .collect::<Vec<_>>(),
    )
    .map_err(database_error)?;
    let previous = if let Some(id) = id {
        Some(find_project(pool, id).await?)
    } else {
        None
    };
    let path = match input.path.as_ref() {
        None => None,
        // Metadata remains editable while a drive is disconnected or a folder is missing.
        Some(path)
            if previous
                .as_ref()
                .is_some_and(|project| project.data.path.as_ref() == Some(path)) =>
        {
            Some(path.clone())
        }
        Some(path) => {
            let path = path.clone();
            Some(
                tauri::async_runtime::spawn_blocking(move || {
                    path_text(&canonical_folder(Path::new(&path))?)
                })
                .await
                .map_err(database_error)??,
            )
        }
    };
    let github_candidate = input
        .github
        .as_ref()
        .or_else(|| previous.as_ref()?.data.github.as_ref());
    let github = github_candidate
        .filter(|data| {
            repo.as_ref()
                .is_some_and(|repo| repo.eq_ignore_ascii_case(&data.url))
        })
        .map(serde_json::to_string)
        .transpose()
        .map_err(database_error)?;
    let query = if id.is_some() {
        sqlx::query(
            "UPDATE projects SET name=?1, path=?2, description=?3, category=?4, technologies=?5, repository_url=?6, github_data=?7 WHERE id=?8 RETURNING *",
        )
    } else {
        sqlx::query(
            "INSERT INTO projects (name, path, description, category, technologies, repository_url, github_data) VALUES (?1,?2,?3,?4,?5,?6,?7) RETURNING *",
        )
    };
    let query = query
        .bind(name)
        .bind(path)
        .bind(input.description.trim())
        .bind(input.category.trim())
        .bind(technologies)
        .bind(repository)
        .bind(github);
    let query = if let Some(id) = id {
        query.bind(id)
    } else {
        query
    };
    let row = query
        .fetch_optional(pool)
        .await
        .map_err(|error| {
            if error
                .as_database_error()
                .is_some_and(|error| error.is_unique_violation())
            {
                "Essa pasta já está cadastrada em Projetos.".into()
            } else {
                database_error(error)
            }
        })?
        .ok_or("Este projeto não está mais cadastrado.")?;
    project_from_row(row)
}

async fn update_flags(
    pool: &SqlitePool,
    id: i64,
    favorite: Option<bool>,
    archived: Option<bool>,
) -> Result<Project, String> {
    let row = sqlx::query("UPDATE projects SET favorite=COALESCE(?2, favorite), archived=COALESCE(?3, archived) WHERE id=?1 RETURNING *")
        .bind(id).bind(favorite).bind(archived).fetch_optional(pool).await.map_err(database_error)?
        .ok_or("Este projeto não está mais cadastrado.")?;
    project_from_row(row)
}

async fn remove_project(pool: &SqlitePool, id: i64) -> Result<(), String> {
    let result = sqlx::query("DELETE FROM projects WHERE id = ?")
        .bind(id)
        .execute(pool)
        .await
        .map_err(database_error)?;
    if result.rows_affected() == 0 {
        return Err("Este projeto não está mais cadastrado.".into());
    }
    Ok(())
}

async fn link_conversation(
    pool: &SqlitePool,
    conversation_id: &str,
    project_id: Option<i64>,
) -> Result<(), String> {
    if let Some(project_id) = project_id {
        sqlx::query("INSERT INTO project_conversations (conversation_id, project_id) VALUES (?1, ?2) ON CONFLICT(conversation_id) DO UPDATE SET project_id=excluded.project_id")
            .bind(conversation_id).bind(project_id).execute(pool).await.map_err(|error| {
                if error.as_database_error().is_some_and(|error| error.is_foreign_key_violation()) {
                    "Não foi possível vincular. A conversa precisa estar salva e o projeto ainda precisa estar cadastrado.".into()
                } else { database_error(error) }
            })?;
    } else {
        sqlx::query("DELETE FROM project_conversations WHERE conversation_id=?")
            .bind(conversation_id)
            .execute(pool)
            .await
            .map_err(database_error)?;
    }
    Ok(())
}

fn run_action(path: Option<&str>, action: ProjectAction) -> LocalToolResult {
    let action_name = match action {
        ProjectAction::OpenCode => "open_project",
        ProjectAction::OpenFolder => "open_item",
        ProjectAction::ReadReadme => "read_file",
    };
    let Some(path) = path else {
        return LocalToolResult::new(
            action_name,
            "not_found",
            "Sem pasta local vinculada. Vincule uma pasta nos detalhes do projeto.",
        );
    };
    let root = match registered_root(path) {
        Ok(root) => root,
        Err(error) => return LocalToolResult::new(action_name, "error", error),
    };
    match action {
        ProjectAction::OpenCode => local_tools::open_project_at(&root),
        ProjectAction::OpenFolder => {
            local_tools::open_known_item(LocalAction::OpenItem, &root, Some(TargetKind::Directory))
        }
        ProjectAction::ReadReadme => match root_readme(&root) {
            Ok(Some(readme)) => local_tools::read_file_at(&readme),
            Ok(None) => LocalToolResult::new(
                action_name,
                "not_found",
                "Não encontrei um README legível na raiz do projeto.",
            ),
            Err(error) => LocalToolResult::new(action_name, "error", error),
        },
    }
}

#[tauri::command]
pub async fn projects_load(app: AppHandle, database_url: String) -> Result<ProjectCatalog, String> {
    let pool = app_pool(app, database_url).await?;
    let runtime = tokio::runtime::Handle::current();
    tauri::async_runtime::spawn_blocking(move || {
        runtime.block_on(async {
            retry_sqlite_busy(|| ensure_schema(&pool)).await?;
            load_catalog(&pool).await
        })
    })
    .await
    .map_err(database_error)?
}

#[tauri::command]
pub async fn project_choose_folder(app: AppHandle) -> Result<Option<FolderSuggestion>, String> {
    let mut suggestion = tauri::async_runtime::spawn_blocking(move || {
        app.dialog()
            .file()
            .set_title("Selecionar pasta do projeto")
            .blocking_pick_folder()
            .map(|selected| {
                let path = selected
                    .into_path()
                    .map_err(|error| format!("Pasta selecionada inválida: {error}"))?;
                suggest_folder(&path)
            })
            .transpose()
    })
    .await
    .map_err(|error| format!("Falha ao selecionar pasta: {error}"))??;
    if let Some(folder) = &mut suggestion {
        folder.github_url = project_git::github_remote(Path::new(&folder.path)).await;
    }
    Ok(suggestion)
}

#[tauri::command]
pub async fn project_save(
    app: AppHandle,
    database_url: String,
    id: Option<i64>,
    input: ProjectInput,
) -> Result<Project, String> {
    let pool = app_pool(app, database_url).await?;
    retry_sqlite_busy(|| save_project(&pool, id, &input)).await
}

#[tauri::command]
pub async fn project_flags(
    app: AppHandle,
    database_url: String,
    id: i64,
    favorite: Option<bool>,
    archived: Option<bool>,
) -> Result<Project, String> {
    let pool = app_pool(app, database_url).await?;
    retry_sqlite_busy(|| update_flags(&pool, id, favorite, archived)).await
}

#[tauri::command]
pub async fn project_remove(app: AppHandle, database_url: String, id: i64) -> Result<(), String> {
    let pool = app_pool(app, database_url).await?;
    retry_sqlite_busy(|| remove_project(&pool, id)).await
}

#[tauri::command]
pub async fn project_link_conversation(
    app: AppHandle,
    database_url: String,
    conversation_id: String,
    project_id: Option<i64>,
) -> Result<(), String> {
    let pool = app_pool(app, database_url).await?;
    retry_sqlite_busy(|| link_conversation(&pool, &conversation_id, project_id)).await
}

#[tauri::command]
pub async fn project_folder_status(
    app: AppHandle,
    database_url: String,
    id: i64,
) -> Result<FolderStatus, String> {
    let project = find_project(&app_pool(app, database_url).await?, id).await?;
    let path = project.data.path.ok_or("Sem pasta local vinculada.")?;
    tauri::async_runtime::spawn_blocking(move || {
        let root = registered_root(&path)?;
        let readme_name = root_readme(&root)?.and_then(|path| {
            path.file_name()
                .map(|name| name.to_string_lossy().into_owned())
        });
        Ok(FolderStatus { readme_name })
    })
    .await
    .map_err(database_error)?
}

#[tauri::command]
pub async fn project_git_status(
    app: AppHandle,
    database_url: String,
    id: i64,
) -> Result<Option<GitStatus>, String> {
    let project = find_project(&app_pool(app, database_url).await?, id).await?;
    let Some(path) = project.data.path else {
        return Ok(None);
    };
    let root = tauri::async_runtime::spawn_blocking(move || registered_root(&path))
        .await
        .map_err(database_error)??;
    project_git::status(&root).await
}

#[tauri::command]
pub async fn project_action(
    app: AppHandle,
    database_url: String,
    id: i64,
    action: ProjectAction,
) -> Result<LocalToolResult, String> {
    let project = find_project(&app_pool(app, database_url).await?, id).await?;
    tauri::async_runtime::spawn_blocking(move || run_action(project.data.path.as_deref(), action))
        .await
        .map_err(database_error)
}

#[tauri::command]
pub async fn project_open_repository(
    app: AppHandle,
    database_url: String,
    id: i64,
) -> Result<(), String> {
    let project = find_project(&app_pool(app.clone(), database_url).await?, id).await?;
    let url = repository_url(project.data.repository_url.as_deref())?
        .ok_or("Este projeto não tem endereço de repositório.")?;
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|error| format!("Não foi possível abrir o repositório no navegador: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};

    fn input(path: &Path, name: &str) -> ProjectInput {
        ProjectInput {
            name: name.into(),
            path: Some(path.display().to_string()),
            description: "  Descrição  ".into(),
            category: "Ferramentas".into(),
            technologies: vec![" Rust ".into(), "rust".into(), "".into()],
            repository_url: Some("https://example.org/local/projeto".into()),
            github: None,
        }
    }

    async fn connect(path: &Path) -> SqlitePool {
        SqlitePoolOptions::new()
            .max_connections(1)
            .connect_with(
                SqliteConnectOptions::new()
                    .filename(path)
                    .create_if_missing(true),
            )
            .await
            .unwrap()
    }

    #[tokio::test]
    async fn migrates_existing_projects_and_links_then_saves_github_only_and_links_a_folder() {
        let temp = tempfile::tempdir().unwrap();
        let pool = connect(&temp.path().join("test.sqlite")).await;
        ensure_schema(&pool).await.unwrap();
        sqlx::raw_sql("DROP TABLE project_conversations; DROP TABLE projects; DELETE FROM schema_migrations WHERE version=6;")
            .execute(&pool).await.unwrap();
        sqlx::raw_sql(MIGRATION).execute(&pool).await.unwrap();
        sqlx::raw_sql("INSERT INTO conversations (id,title) VALUES ('previous','Conversa'); INSERT INTO messages (conversation_id,id,position,role,content) VALUES ('previous','text',0,'user','Histórico preservado'); INSERT INTO projects (id,name,path,description,category,technologies,favorite) VALUES (22,'Antigo','/pasta/original','Texto editado','Categoria','[\"Rust\"]',1); INSERT INTO project_conversations VALUES ('previous',22);")
            .execute(&pool).await.unwrap();
        ensure_schema(&pool).await.unwrap();
        let catalog = load_catalog(&pool).await.unwrap();
        assert_eq!(catalog.links["previous"], 22);
        assert_eq!(catalog.projects[0].data.description, "Texto editado");
        assert_eq!(
            catalog.projects[0].data.path.as_deref(),
            Some("/pasta/original")
        );
        assert!(catalog.projects[0].favorite);
        let history: String = sqlx::query_scalar("SELECT content FROM messages WHERE id='text'")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(history, "Histórico preservado");

        let mut input = input(temp.path(), "Nome escolhido");
        input.path = None;
        assert!(save_project(&pool, None, &input).await.is_err());
        input.repository_url = Some("git@github.com:example/projeto.git".into());
        input.github = Some(
            serde_json::from_value(serde_json::json!({
                "url":"https://github.com/example/projeto", "fullName":"example/projeto",
                "name":"projeto", "description":"descrito no GitHub", "language":"Rust",
                "languages":["Rust","JavaScript"], "topics":["teste"], "visibility":"private",
                "updatedAt":"2025-06-01T00:00:00Z", "fetchedAt": 1234
            }))
            .unwrap(),
        );
        let linked = save_project(&pool, None, &input).await.unwrap();
        assert!(linked.id > 22);
        assert!(linked.data.path.is_none());
        assert_eq!(linked.data.name, "Nome escolhido");
        assert_eq!(linked.data.description, "Descrição");
        assert_eq!(linked.data.category, "Ferramentas");
        assert_eq!(linked.data.github.unwrap().fetched_at, 1234);
        let result = serde_json::to_value(run_action(None, ProjectAction::OpenCode)).unwrap();
        assert_eq!(result["status"], "not_found");
        link_conversation(&pool, "previous", Some(linked.id))
            .await
            .unwrap();
        input.path = Some(temp.path().display().to_string());
        input.github = None;
        let linked = save_project(&pool, Some(linked.id), &input).await.unwrap();
        assert_eq!(linked.data.path.as_deref(), temp.path().to_str());
        assert_eq!(linked.data.github.unwrap().fetched_at, 1234);
        assert_eq!(
            load_catalog(&pool).await.unwrap().links["previous"],
            linked.id
        );
        input.repository_url = Some("https://github.com/example/outro".into());
        let changed = save_project(&pool, Some(linked.id), &input).await.unwrap();
        assert!(changed.data.github.is_none());
        remove_project(&pool, linked.id).await.unwrap();
        assert!(temp.path().exists());
    }

    #[tokio::test]
    async fn stores_projects_and_links_across_reopen_and_preserves_conversation_and_files() {
        let temp = tempfile::tempdir().unwrap();
        let database_file = temp.path().join("test.sqlite");
        let folder = temp.path().join("Pasta original");
        fs::create_dir(&folder).unwrap();
        fs::write(folder.join("README.md"), "Conteúdo intacto").unwrap();
        let pool = connect(&database_file).await;
        ensure_schema(&pool).await.unwrap();
        // Model an existing v4 database with conversations before the projects migration.
        sqlx::raw_sql("DROP TABLE project_conversations; DROP TABLE projects; DELETE FROM schema_migrations WHERE version >= 5; INSERT INTO conversations (id, title) VALUES ('chat-a', 'Histórico'), ('chat-b', 'Outra conversa'); INSERT INTO messages (conversation_id, id, position, role, content) VALUES ('chat-a', 'm1', 0, 'user', 'Mensagem anterior');")
            .execute(&pool).await.unwrap();
        ensure_schema(&pool).await.unwrap();

        let mut data = input(&folder, "  Projeto A  ");
        let first = save_project(&pool, None, &data).await.unwrap();
        assert_eq!(first.data.name, "Projeto A");
        assert_eq!(first.data.description, "Descrição");
        assert_eq!(first.data.technologies, ["Rust"]);
        assert!(
            save_project(&pool, None, &data)
                .await
                .unwrap_err()
                .contains("já está cadastrada")
        );
        let moving = temp.path().join("Novo caminho");
        fs::rename(&folder, &moving).unwrap();
        assert!(
            registered_root(first.data.path.as_deref().unwrap())
                .unwrap_err()
                .contains("Pasta indisponível")
        );
        data.name = "Projeto atualizado".into();
        let unchanged = save_project(&pool, Some(first.id), &data).await.unwrap();
        assert_eq!(unchanged.data.path, first.data.path);
        data.path = Some(moving.display().to_string());
        save_project(&pool, Some(first.id), &data).await.unwrap();
        let flags = update_flags(&pool, first.id, Some(true), Some(true))
            .await
            .unwrap();
        assert!(flags.favorite && flags.archived);
        assert!(
            link_conversation(&pool, "chat-inexistente", Some(first.id))
                .await
                .is_err()
        );
        link_conversation(&pool, "chat-a", Some(first.id))
            .await
            .unwrap();
        pool.close().await;

        let pool = connect(&database_file).await;
        let catalog = load_catalog(&pool).await.unwrap();
        assert_eq!(catalog.projects[0].data.name, "Projeto atualizado");
        assert!(catalog.projects[0].favorite && catalog.projects[0].archived);
        assert_eq!(catalog.links, HashMap::from([("chat-a".into(), first.id)]));
        assert_eq!(
            registered_root(catalog.projects[0].data.path.as_deref().unwrap()).unwrap(),
            moving
        );

        link_conversation(&pool, "chat-a", None).await.unwrap();
        assert!(load_catalog(&pool).await.unwrap().links.is_empty());
        link_conversation(&pool, "chat-a", Some(first.id))
            .await
            .unwrap();
        link_conversation(&pool, "chat-b", Some(first.id))
            .await
            .unwrap();
        sqlx::query("DELETE FROM conversations WHERE id='chat-b'")
            .execute(&pool)
            .await
            .unwrap();
        assert_eq!(load_catalog(&pool).await.unwrap().links.len(), 1);
        remove_project(&pool, first.id).await.unwrap();
        let empty = load_catalog(&pool).await.unwrap();
        assert!(empty.projects.is_empty() && empty.links.is_empty());
        let history: String = sqlx::query_scalar("SELECT content FROM messages WHERE id='m1'")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(history, "Mensagem anterior");
        assert_eq!(
            fs::read_to_string(moving.join("README.md")).unwrap(),
            "Conteúdo intacto"
        );
    }

    #[test]
    fn inspects_and_reads_root_only_and_validates_locations_and_urls() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().join("Projeto real ");
        let nested = root.join("subpasta");
        fs::create_dir_all(&nested).unwrap();
        fs::write(nested.join("README.md"), "Documento fora da raiz").unwrap();
        fs::write(nested.join("package.json"), "{}").unwrap();
        fs::write(root.join("Cargo.toml"), "").unwrap();
        let suggestions = suggest_folder(&root).unwrap();
        assert_eq!(suggestions.name, "Projeto real ");
        assert_eq!(suggestions.technologies, ["Rust"]);
        assert_eq!(suggestions.files, ["Cargo.toml"]);
        assert!(root_readme(&root).unwrap().is_none());
        let missing = serde_json::to_value(run_action(
            Some(&suggestions.path),
            ProjectAction::ReadReadme,
        ))
        .unwrap();
        assert_eq!(missing["status"], "not_found");

        fs::write(root.join("ReadMe.MD"), "Documento da raiz").unwrap();
        let result = serde_json::to_value(run_action(
            Some(&suggestions.path),
            ProjectAction::ReadReadme,
        ))
        .unwrap();
        assert_eq!(result["status"], "success");
        assert_eq!(result["content"], "Documento da raiz");
        assert!(canonical_folder(&root.join("Cargo.toml")).is_err());
        assert!(canonical_folder(Path::new("relativa")).is_err());
        assert!(repository_url(Some("file:///tmp/a")).is_err());
        assert!(repository_url(Some("https://usuario:senha@example.org")).is_err());
        assert!(repository_url(Some("https://")).is_err());
        assert!(repository_url(Some("https://example.org/equipe/app")).is_ok());
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn rejects_directory_alias_duplicates_and_does_not_read_symlinks() {
        use std::os::unix::fs::symlink;

        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().join("original");
        fs::create_dir(&root).unwrap();
        let alias = temp.path().join("atalho");
        symlink(&root, &alias).unwrap();
        let outside = temp.path().join("texto-externo.md");
        fs::write(&outside, "Não deve ser lido").unwrap();
        symlink(&outside, root.join("README.md")).unwrap();
        assert!(root_readme(&root).unwrap().is_none());
        let pool = connect(&temp.path().join("test.sqlite")).await;
        ensure_schema(&pool).await.unwrap();
        save_project(&pool, None, &input(&root, "Original"))
            .await
            .unwrap();
        assert!(
            save_project(&pool, None, &input(&alias, "Atalho"))
                .await
                .unwrap_err()
                .contains("já está cadastrada")
        );

        let relocated = temp.path().join("pasta-substituta");
        fs::rename(&root, &relocated).unwrap();
        symlink(&relocated, &root).unwrap();
        assert!(registered_root(&root.display().to_string()).is_err());
    }
}
