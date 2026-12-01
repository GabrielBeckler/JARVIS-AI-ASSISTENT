use chrono::{DateTime, Datelike, TimeZone, Utc};
use reqwest::{Client, Response, Url, header, redirect};
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use std::time::Duration;

const REPO_URL_ERROR: &str = "Informe um repositório em github.com no formato https://github.com/dono/repositorio ou um remoto SSH do GitHub.";

#[derive(Clone, Debug, PartialEq, Eq)]
pub(super) struct RepoRef {
    pub(super) owner: String,
    pub(super) repo: String,
}

impl RepoRef {
    pub(super) fn parse(value: &str) -> Result<Self, String> {
        let value = value.trim();
        if value
            .bytes()
            .any(|byte| byte.is_ascii_control() || b"%\\ ".contains(&byte))
        {
            return Err(REPO_URL_ERROR.into());
        }
        let path = if let Some(path) = value.strip_prefix("git@github.com:") {
            path.to_owned()
        } else {
            if !value.contains("://") {
                return Err(REPO_URL_ERROR.into());
            }
            let url = Url::parse(value).map_err(|_| REPO_URL_ERROR)?;
            if url.host_str() != Some("github.com")
                || url.port().is_some()
                || url.query().is_some()
                || url.fragment().is_some()
                || url.password().is_some()
                || !match url.scheme() {
                    "https" | "http" => url.username().is_empty(),
                    "ssh" => url.username() == "git",
                    _ => false,
                }
                // Reject URLs normalized from extra path segments, including dot segments.
                || value.split('/').any(|segment| matches!(segment, "." | ".."))
            {
                return Err(REPO_URL_ERROR.into());
            }
            url.path().strip_prefix('/').unwrap_or_default().to_owned()
        };
        let path = path.strip_suffix('/').unwrap_or(&path);
        let (owner, repo) = path.split_once('/').ok_or(REPO_URL_ERROR)?;
        let repo = repo.strip_suffix(".git").unwrap_or(repo);
        if owner.is_empty()
            || owner.len() > 39
            || !owner
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'-')
            || repo.is_empty()
            || repo.len() > 100
            || matches!(repo, "." | "..")
            || !repo
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b))
        {
            return Err(REPO_URL_ERROR.into());
        }
        Ok(Self {
            owner: owner.into(),
            repo: repo.into(),
        })
    }

    pub(super) fn url(&self) -> String {
        format!("https://github.com/{}/{}", self.owner, self.repo)
    }

    fn api_path(&self) -> String {
        format!("/repos/{}/{}", self.owner, self.repo)
    }
}

pub(crate) fn canonical_repo_url(value: &str) -> Result<String, String> {
    RepoRef::parse(value).map(|repo| repo.url())
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct RepositoryData {
    pub(crate) url: String,
    pub(crate) full_name: String,
    name: String,
    description: Option<String>,
    language: Option<String>,
    languages: Vec<String>,
    topics: Vec<String>,
    visibility: String,
    updated_at: Option<String>,
    pub(crate) fetched_at: i64,
}

#[derive(Deserialize)]
struct GithubRepository {
    html_url: String,
    name: String,
    description: Option<String>,
    language: Option<String>,
    #[serde(default)]
    topics: Vec<String>,
    visibility: Option<String>,
    private: bool,
    updated_at: Option<String>,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct User {
    pub(super) login: String,
    pub(super) created_year: i32,
}

#[derive(Deserialize)]
struct GithubUser {
    login: String,
    created_at: DateTime<Utc>,
}

#[derive(Deserialize)]
pub(super) struct DeviceCode {
    pub(super) device_code: String,
    pub(super) user_code: String,
    pub(super) verification_uri: String,
    pub(super) expires_in: u64,
    #[serde(default = "default_interval")]
    pub(super) interval: u64,
}

fn default_interval() -> u64 {
    5
}

#[derive(Deserialize)]
pub(super) struct TokenReply {
    pub(super) access_token: Option<String>,
    pub(super) refresh_token: Option<String>,
    pub(super) expires_in: Option<i64>,
    pub(super) error: Option<String>,
    pub(super) interval: Option<u64>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Calendar {
    pub(super) total_contributions: u32,
    pub(super) weeks: Vec<Week>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Week {
    contribution_days: Vec<Day>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Day {
    date: chrono::NaiveDate,
    weekday: u8,
    contribution_count: u32,
    contribution_level: ContributionLevel,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
enum ContributionLevel {
    None,
    FirstQuartile,
    SecondQuartile,
    ThirdQuartile,
    FourthQuartile,
}

#[derive(Deserialize)]
struct CalendarReply {
    data: Option<ViewerData>,
    #[serde(default)]
    errors: Vec<GraphError>,
}

#[derive(Deserialize)]
struct GraphError {
    #[serde(rename = "type")]
    kind: Option<String>,
    message: Option<String>,
}

#[derive(Deserialize)]
struct ViewerData {
    viewer: Viewer,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Viewer {
    login: String,
    contributions_collection: Collection,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Collection {
    contribution_calendar: Calendar,
}

pub(super) struct Api {
    http: Client,
    api: String,
    auth: String,
}

impl Default for Api {
    fn default() -> Self {
        let http = Client::builder()
            .timeout(Duration::from_secs(15))
            .user_agent("J-desktop")
            .redirect(redirect::Policy::custom(|attempt| {
                let url = attempt.url();
                if attempt.previous().len() <= 3
                    && url.scheme() == "https"
                    && url.host_str() == Some("api.github.com")
                    && url.port().is_none()
                    && url.username().is_empty()
                    && url.password().is_none()
                    && attempt
                        .previous()
                        .iter()
                        .all(|url| url.host_str() == Some("api.github.com"))
                {
                    attempt.follow()
                } else {
                    attempt.stop()
                }
            }))
            .build()
            .expect("GitHub client configuration");
        Self {
            http,
            api: "https://api.github.com".into(),
            auth: "https://github.com".into(),
        }
    }
}

fn network_error(error: reqwest::Error) -> String {
    if error.is_timeout() {
        "O GitHub demorou a responder. Tente novamente.".into()
    } else {
        "Não foi possível acessar o GitHub. Verifique a conexão com a internet.".into()
    }
}

async fn json<T: DeserializeOwned>(mut response: Response) -> Result<T, String> {
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(network_error)? {
        if bytes.len() + chunk.len() > 2 * 1024 * 1024 {
            return Err("O GitHub retornou uma resposta maior do que o esperado.".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    serde_json::from_slice(&bytes).map_err(|_| "O GitHub retornou uma resposta inesperada.".into())
}

fn rate_hint(response: &Response) -> (bool, String) {
    let value = |name| response.headers().get(name).and_then(|v| v.to_str().ok());
    let remaining = value("x-ratelimit-remaining") == Some("0");
    let retry_at = value("retry-after")
        .and_then(|value| value.parse::<i64>().ok())
        .or_else(|| {
            value("x-ratelimit-reset")
                .and_then(|value| value.parse::<i64>().ok())
                .filter(|_| remaining)
                .map(|time| time - Utc::now().timestamp())
        });
    let message = match retry_at {
        Some(seconds) if seconds > 0 => {
            format!("Limite da API do GitHub atingido. Tente novamente em {seconds} s.")
        }
        _ => "Limite da API do GitHub atingido. Aguarde antes de tentar novamente.".into(),
    };
    (remaining || value("retry-after").is_some(), message)
}

async fn checked(response: Response) -> Result<Response, String> {
    let status = response.status().as_u16();
    if response.status().is_success() {
        return Ok(response);
    }
    let (limited, limit_message) = rate_hint(&response);
    if status == 429 || (status == 403 && limited) {
        return Err(limit_message);
    }
    let message = match status {
        401 => "Credencial do GitHub inválida ou expirada. Conecte a conta novamente.",
        403 => {
            let body: serde_json::Value = json(response).await.unwrap_or_default();
            if body
                .get("message")
                .and_then(|v| v.as_str())
                .is_some_and(|s| s.to_ascii_lowercase().contains("rate limit"))
            {
                return Err(limit_message);
            }
            "O GitHub recusou o acesso. Confira as permissões da instalação e da conta."
        }
        404 => {
            "Repositório inexistente ou inacessível. Para um repositório privado, conecte uma conta autorizada e instale o GitHub App nele."
        }
        500..=599 => "O serviço do GitHub está indisponível. Tente novamente mais tarde.",
        _ => return Err(format!("O GitHub recusou a solicitação (HTTP {status}).")),
    };
    Err(message.into())
}

impl Api {
    #[cfg(test)]
    pub(super) fn with_test_origin(origin: String) -> Self {
        Self {
            api: origin.clone(),
            auth: origin,
            ..Default::default()
        }
    }

    fn api_request(
        &self,
        method: reqwest::Method,
        path: &str,
        token: Option<&str>,
    ) -> reqwest::RequestBuilder {
        let request = self
            .http
            .request(method, format!("{}{path}", self.api))
            .header(header::ACCEPT, "application/vnd.github+json")
            .header("X-GitHub-Api-Version", "2026-03-10");
        match token {
            Some(token) => request.bearer_auth(token),
            None => request,
        }
    }

    async fn auth_post<T: DeserializeOwned>(
        &self,
        path: &str,
        args: &[(&str, &str)],
    ) -> Result<T, String> {
        let response = self
            .http
            .post(format!("{}{path}", self.auth))
            .header(header::ACCEPT, "application/json")
            .form(args)
            .send()
            .await
            .map_err(network_error)?;
        json(checked(response).await?).await
    }

    pub(super) async fn device_code(&self, client_id: &str) -> Result<DeviceCode, String> {
        let response: serde_json::Value = self
            .auth_post(
                "/login/device/code",
                &[("client_id", client_id), ("scope", "offline_access")],
            )
            .await?;
        if response.get("error").is_some() {
            return Err("Não foi possível iniciar a conexão. Confira o Client ID e se o GitHub App permite Device Flow.".into());
        }
        let device: DeviceCode = serde_json::from_value(response)
            .map_err(|_| "O GitHub retornou um código de autorização inválido.")?;
        if device.verification_uri != "https://github.com/login/device"
            || device.expires_in == 0
            || device.expires_in > 3600
            || device.interval > device.expires_in
            || device.device_code.is_empty()
            || device.user_code.is_empty()
        {
            return Err("O GitHub retornou um código de autorização inválido.".into());
        }
        Ok(device)
    }

    pub(super) async fn exchange(
        &self,
        client_id: &str,
        device_code: &str,
    ) -> Result<TokenReply, String> {
        self.auth_post(
            "/login/oauth/access_token",
            &[
                ("client_id", client_id),
                ("device_code", device_code),
                ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"),
            ],
        )
        .await
    }

    pub(super) async fn refresh(
        &self,
        client_id: &str,
        refresh_token: &str,
    ) -> Result<TokenReply, String> {
        self.auth_post(
            "/login/oauth/access_token",
            &[
                ("client_id", client_id),
                ("refresh_token", refresh_token),
                ("grant_type", "refresh_token"),
            ],
        )
        .await
    }

    pub(super) async fn user(&self, token: &str) -> Result<User, String> {
        let response = self
            .api_request(reqwest::Method::GET, "/user", Some(token))
            .send()
            .await
            .map_err(network_error)?;
        let user: GithubUser = json(checked(response).await?).await?;
        Ok(User {
            login: user.login,
            created_year: user.created_at.year(),
        })
    }

    pub(super) async fn repository(
        &self,
        repo: RepoRef,
        token: Option<&str>,
    ) -> Result<RepositoryData, String> {
        let response = self
            .api_request(reqwest::Method::GET, &repo.api_path(), token)
            .send()
            .await
            .map_err(network_error)?;
        let data: GithubRepository = json(checked(response).await?).await?;
        let canonical = RepoRef::parse(&data.html_url)?;
        let response = self
            .api_request(
                reqwest::Method::GET,
                &format!("{}/languages", canonical.api_path()),
                token,
            )
            .send()
            .await
            .map_err(network_error)?;
        let languages: std::collections::HashMap<String, u64> =
            json(checked(response).await?).await?;
        let mut languages: Vec<_> = languages.into_iter().collect();
        languages.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
        Ok(RepositoryData {
            url: canonical.url(),
            full_name: format!("{}/{}", canonical.owner, canonical.repo),
            name: data.name,
            description: data.description,
            language: data.language,
            languages: languages.into_iter().map(|(name, _)| name).collect(),
            topics: data.topics,
            visibility: data.visibility.unwrap_or_else(|| {
                if data.private {
                    "private".into()
                } else {
                    "public".into()
                }
            }),
            updated_at: data.updated_at,
            fetched_at: Utc::now().timestamp_millis(),
        })
    }

    pub(super) async fn calendar(
        &self,
        token: &str,
        year: i32,
    ) -> Result<(String, Calendar), String> {
        let now = Utc::now();
        if !(2008..=now.year()).contains(&year) {
            return Err("Selecione um ano válido para o calendário.".into());
        }
        let from = Utc
            .with_ymd_and_hms(year, 1, 1, 0, 0, 0)
            .single()
            .ok_or("Ano inválido.")?;
        let last_day = Utc
            .with_ymd_and_hms(year, 12, 31, 23, 59, 59)
            .single()
            .ok_or("Ano inválido.")?;
        let to = now.min(last_day);
        let response = self.api_request(reqwest::Method::POST, "/graphql", Some(token))
            .json(&serde_json::json!({
                "query": "query JContributions($from: DateTime!, $to: DateTime!) { viewer { login contributionsCollection(from: $from, to: $to) { contributionCalendar { totalContributions weeks { contributionDays { date weekday contributionCount contributionLevel } } } } } }",
                "variables": { "from": from.to_rfc3339(), "to": to.to_rfc3339() },
            })).send().await.map_err(network_error)?;
        let response = checked(response).await?;
        let (limited, limit_message) = rate_hint(&response);
        let data: CalendarReply = json(response).await?;
        if !data.errors.is_empty() {
            if limited
                || data.errors.iter().any(|e| {
                    e.kind.as_deref() == Some("RATE_LIMITED")
                        || e.message
                            .as_deref()
                            .is_some_and(|s| s.to_ascii_lowercase().contains("rate limit"))
                })
            {
                return Err(limit_message);
            }
            return Err("O GitHub não disponibilizou o calendário. Confira a conexão e a autorização da conta.".into());
        }
        let viewer = data
            .data
            .ok_or("O GitHub não retornou dados do calendário.")?
            .viewer;
        Ok((
            viewer.login,
            viewer.contributions_collection.contribution_calendar,
        ))
    }
}
