use super::Credential;
use std::{ffi::OsString, process::Stdio, time::Duration};
use tokio::{io::AsyncWriteExt, process::Command, time::timeout};

const UNAVAILABLE: &str = "O chaveiro do sistema está indisponível. Instale o secret-tool (libsecret) e desbloqueie um chaveiro compatível com Secret Service.";
const ATTRIBUTES: [&str; 4] = ["application", "br.com.jarvis.ai", "service", "github-user"];

pub(super) struct Vault {
    program: OsString,
    #[cfg(test)]
    memory: Option<tokio::sync::Mutex<Option<Vec<u8>>>>,
}

impl Default for Vault {
    fn default() -> Self {
        Self {
            program: "secret-tool".into(),
            #[cfg(test)]
            memory: None,
        }
    }
}

impl Vault {
    #[cfg(test)]
    pub(super) fn in_memory() -> Self {
        Self {
            memory: Some(Default::default()),
            ..Default::default()
        }
    }

    async fn run(&self, args: &[&str], input: Option<Vec<u8>>) -> Result<Option<Vec<u8>>, String> {
        #[cfg(test)]
        if let Some(memory) = &self.memory {
            let mut memory = memory.lock().await;
            return match args[0] {
                "lookup" => Ok(memory.clone()),
                "store" => {
                    *memory = input;
                    Ok(Some(vec![]))
                }
                "clear" => {
                    *memory = None;
                    Ok(None)
                }
                _ => Err(UNAVAILABLE.into()),
            };
        }
        timeout(Duration::from_secs(20), async {
            let mut command = Command::new(&self.program);
            command
                .args(args)
                .args(ATTRIBUTES)
                .kill_on_drop(true)
                .stdin(if input.is_some() {
                    Stdio::piped()
                } else {
                    Stdio::null()
                })
                .stdout(Stdio::piped())
                .stderr(Stdio::piped());
            let mut child = command.spawn().map_err(|_| UNAVAILABLE)?;
            if let Some(bytes) = input {
                let mut pipe = child.stdin.take().ok_or(UNAVAILABLE)?;
                pipe.write_all(&bytes).await.map_err(|_| UNAVAILABLE)?;
            }
            let output = child.wait_with_output().await.map_err(|_| UNAVAILABLE)?;
            if output.status.success() {
                return Ok(Some(output.stdout));
            }
            if args[0] != "store" && output.status.code() == Some(1) && output.stderr.is_empty() {
                return Ok(None);
            }
            Err(UNAVAILABLE.into())
        })
        .await
        .map_err(|_| UNAVAILABLE)?
    }

    pub(super) async fn load(&self) -> Result<Option<Credential>, String> {
        let Some(bytes) = self.run(&["lookup"], None).await? else {
            return Ok(None);
        };
        serde_json::from_slice(&bytes).map(Some).map_err(|_| {
            "A credencial salva no chaveiro é inválida. Desconecte a conta ou conecte-a novamente.".into()
        })
    }

    pub(super) async fn save(&self, credential: &Credential) -> Result<(), String> {
        let bytes = serde_json::to_vec(credential)
            .map_err(|_| "Falha ao preparar o armazenamento seguro.")?;
        self.run(&["store", "--label=J · GitHub"], Some(bytes))
            .await?;
        Ok(())
    }

    pub(super) async fn clear(&self) -> Result<(), String> {
        self.run(&["clear"], None).await?;
        Ok(())
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;

    #[tokio::test]
    async fn passes_credentials_to_secret_service_program_only_through_stdin_and_reports_missing_keyring()
     {
        let temporary = tempfile::tempdir().unwrap();
        let program = temporary.path().join("credential-check");
        std::fs::write(&program, "#!/bin/sh\ncase \"$*\" in\n  *probe-from-stdin*) exit 11;;\nesac\ninput=$(/usr/bin/cat)\n[ \"$input\" = probe-from-stdin ]\n").unwrap();
        std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o700)).unwrap();
        let vault = Vault {
            program: program.into_os_string(),
            memory: None,
        };
        assert!(
            vault
                .run(&["store"], Some(b"probe-from-stdin".to_vec()))
                .await
                .is_ok()
        );
        let missing = Vault {
            program: temporary.path().join("ausente").into_os_string(),
            memory: None,
        };
        let error = missing
            .run(&["store"], Some(b"probe-from-stdin".to_vec()))
            .await
            .unwrap_err();
        assert!(error.contains("chaveiro"));
        assert!(!error.contains("probe-from-stdin"));
    }
}
