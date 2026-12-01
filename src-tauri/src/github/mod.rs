mod api;
#[cfg(test)]
mod tests;
mod vault;

use api::{Api, Calendar, DeviceCode, RepoRef, TokenReply, User};
pub(crate) use api::{RepositoryData, canonical_repo_url};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::time::{Duration, Instant};
use tauri::State;
use tokio::sync::Mutex;
use vault::Vault;

#[derive(Clone, Deserialize, Serialize)]
struct Credential {
    client_id: String,
    access_token: String,
    refresh_token: Option<String>,
    expires_at: Option<i64>,
    user: User,
    verified_at: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Connection {
    user: Option<User>,
    client_id: Option<String>,
    verified_at: Option<i64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceDisplay {
    user_code: String,
    verification_url: String,
    expires_at: i64,
    retry_after: u64,
}

#[derive(Serialize)]
#[serde(
    tag = "status",
    rename_all = "snake_case",
    rename_all_fields = "camelCase"
)]
pub enum PollResult {
    Pending { retry_after: u64 },
    Connected { connection: Connection },
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CalendarResult {
    login: String,
    year: i32,
    fetched_at: i64,
    #[serde(flatten)]
    calendar: Calendar,
}

struct Attempt {
    client_id: String,
    device_code: String,
    expires: Instant,
    next_poll: Instant,
    interval: u64,
}

impl Attempt {
    fn new(client_id: String, device: DeviceCode) -> (Self, DeviceDisplay) {
        let now = Instant::now();
        let interval = device.interval.max(1);
        let display = DeviceDisplay {
            user_code: device.user_code,
            verification_url: device.verification_uri,
            expires_at: Utc::now().timestamp_millis() + device.expires_in as i64 * 1000,
            retry_after: interval,
        };
        let attempt = Self {
            client_id,
            device_code: device.device_code,
            expires: now + Duration::from_secs(device.expires_in),
            next_poll: now + Duration::from_secs(interval),
            interval,
        };
        (attempt, display)
    }

    fn pending_or_error(&mut self, response: &TokenReply) -> Result<PollResult, String> {
        match response.error.as_deref() {
            Some("slow_down") => {
                self.interval = response.interval.unwrap_or(0).max(self.interval + 5);
            }
            Some("authorization_pending") => {}
            Some("expired_token" | "token_expired") => {
                return Err("O código do GitHub expirou. Inicie uma nova conexão.".into());
            }
            Some("access_denied") => {
                return Err("A autorização foi recusada no GitHub.".into());
            }
            _ => {
                return Err(
                    "O GitHub não autorizou a conta. Confira o Client ID e tente novamente.".into(),
                );
            }
        }
        self.next_poll = Instant::now() + Duration::from_secs(self.interval);
        Ok(PollResult::Pending {
            retry_after: self.interval,
        })
    }
}

#[derive(Default)]
struct Auth {
    loaded: bool,
    credential: Option<Credential>,
    attempt: Option<Attempt>,
}

impl Auth {
    fn connection(&self) -> Connection {
        Connection {
            user: self.credential.as_ref().map(|value| value.user.clone()),
            client_id: self
                .credential
                .as_ref()
                .map(|value| value.client_id.clone()),
            verified_at: self.credential.as_ref().map(|value| value.verified_at),
        }
    }
}

#[derive(Default)]
pub(crate) struct Github {
    api: Api,
    vault: Vault,
    auth: Mutex<Auth>,
}

fn validate_client_id(client_id: &str) -> Result<&str, String> {
    let client_id = client_id.trim();
    if !(8..=128).contains(&client_id.len())
        || !client_id
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'.')
    {
        return Err("Informe o Client ID do GitHub App, disponível nas configurações do aplicativo no GitHub.".into());
    }
    Ok(client_id)
}

fn token_fields(reply: TokenReply) -> Result<(String, Option<String>, Option<i64>), String> {
    if reply.error.is_some() {
        return Err(
            "A credencial do GitHub expirou ou foi revogada. Conecte a conta novamente.".into(),
        );
    }
    let access_token = reply
        .access_token
        .filter(|value| !value.is_empty())
        .ok_or("O GitHub não retornou uma credencial válida.")?;
    Ok((
        access_token,
        reply.refresh_token,
        reply
            .expires_in
            .map(|seconds| Utc::now().timestamp().saturating_add(seconds)),
    ))
}

impl Github {
    async fn load(&self, auth: &mut Auth) -> Result<(), String> {
        if !auth.loaded {
            auth.credential = self.vault.load().await?;
            auth.loaded = true;
        }
        Ok(())
    }

    async fn refresh_token(&self, credential: &mut Credential) -> Result<(), String> {
        if !credential
            .expires_at
            .is_some_and(|seconds| seconds <= Utc::now().timestamp() + 30)
        {
            return Ok(());
        }
        let refresh_token = credential
            .refresh_token
            .as_deref()
            .ok_or("A credencial do GitHub expirou. Conecte a conta novamente.")?;
        let reply = self
            .api
            .refresh(&credential.client_id, refresh_token)
            .await?;
        let (token, refresh_token, expires_at) = token_fields(reply)?;
        let rotated = Credential {
            client_id: credential.client_id.clone(),
            access_token: token,
            refresh_token,
            expires_at,
            user: credential.user.clone(),
            verified_at: credential.verified_at,
        };
        self.vault.save(&rotated).await?;
        *credential = rotated;
        Ok(())
    }

    async fn token(&self, allow_public: bool) -> Result<Option<String>, String> {
        let mut auth = self.auth.lock().await;
        if let Err(error) = self.load(&mut auth).await {
            return if allow_public { Ok(None) } else { Err(error) };
        }
        if let Some(credential) = &mut auth.credential {
            self.refresh_token(credential).await?;
            Ok(Some(credential.access_token.clone()))
        } else {
            Ok(None)
        }
    }

    async fn start(&self, client_id: &str) -> Result<DeviceDisplay, String> {
        let mut auth = self.auth.lock().await;
        let client_id = validate_client_id(client_id)?;
        // An invalid saved item can be removed from settings before starting again.
        self.load(&mut auth).await?;
        let device = self.api.device_code(client_id).await?;
        let (attempt, display) = Attempt::new(client_id.to_owned(), device);
        auth.attempt = Some(attempt);
        Ok(display)
    }

    async fn poll(&self) -> Result<PollResult, String> {
        let mut auth = self.auth.lock().await;
        let attempt = auth
            .attempt
            .as_mut()
            .ok_or("Inicie a conexão com o GitHub para obter um código.")?;
        let now = Instant::now();
        if now >= attempt.expires {
            auth.attempt = None;
            return Err("O código do GitHub expirou. Inicie uma nova conexão.".into());
        }
        if attempt.next_poll > now {
            let wait = attempt
                .next_poll
                .duration_since(now)
                .as_millis()
                .div_ceil(1000) as u64;
            return Ok(PollResult::Pending { retry_after: wait });
        }
        attempt.next_poll = now + Duration::from_secs(attempt.interval);
        let reply = self
            .api
            .exchange(&attempt.client_id, &attempt.device_code)
            .await?;
        if reply.error.is_some() {
            let result = attempt.pending_or_error(&reply);
            if result.is_err() {
                auth.attempt = None;
            }
            return result;
        }
        let attempt = auth.attempt.take().expect("device attempt already checked");
        let (access_token, refresh_token, expires_at) = token_fields(reply)?;
        let user = self.api.user(&access_token).await?;
        let credential = Credential {
            client_id: attempt.client_id,
            access_token,
            refresh_token,
            expires_at,
            user,
            verified_at: Utc::now().timestamp_millis(),
        };
        self.vault.save(&credential).await?;
        auth.credential = Some(credential);
        Ok(PollResult::Connected {
            connection: auth.connection(),
        })
    }

    async fn disconnect(&self) -> Result<Connection, String> {
        let mut auth = self.auth.lock().await;
        self.vault.clear().await?;
        *auth = Auth {
            loaded: true,
            ..Default::default()
        };
        Ok(auth.connection())
    }
}

#[tauri::command]
pub async fn github_connection(
    github: State<'_, Github>,
    verify: bool,
) -> Result<Connection, String> {
    let mut auth = github.auth.lock().await;
    github.load(&mut auth).await?;
    if verify && let Some(credential) = &mut auth.credential {
        github.refresh_token(credential).await?;
        let verified = Credential {
            user: github.api.user(&credential.access_token).await?,
            verified_at: Utc::now().timestamp_millis(),
            ..credential.clone()
        };
        github.vault.save(&verified).await?;
        *credential = verified;
    }
    Ok(auth.connection())
}

#[tauri::command]
pub async fn github_connect(
    github: State<'_, Github>,
    client_id: String,
) -> Result<DeviceDisplay, String> {
    github.start(&client_id).await
}

#[tauri::command]
pub async fn github_poll(github: State<'_, Github>) -> Result<PollResult, String> {
    github.poll().await
}

#[tauri::command]
pub async fn github_cancel(github: State<'_, Github>) -> Result<(), String> {
    github.auth.lock().await.attempt = None;
    Ok(())
}

#[tauri::command]
pub async fn github_disconnect(github: State<'_, Github>) -> Result<Connection, String> {
    github.disconnect().await
}

#[tauri::command]
pub async fn github_repository(
    github: State<'_, Github>,
    url: String,
) -> Result<RepositoryData, String> {
    let repo = RepoRef::parse(&url)?;
    let token = github.token(true).await?;
    github.api.repository(repo, token.as_deref()).await
}

#[tauri::command]
pub async fn github_calendar(
    github: State<'_, Github>,
    year: i32,
) -> Result<CalendarResult, String> {
    let token = github
        .token(false)
        .await?
        .ok_or("Conecte uma conta GitHub para ver o calendário.")?;
    let (login, calendar) = github.api.calendar(&token, year).await?;
    Ok(CalendarResult {
        login,
        year,
        fetched_at: Utc::now().timestamp_millis(),
        calendar,
    })
}
