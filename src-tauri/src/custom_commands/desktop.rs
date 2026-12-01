use std::{
    collections::HashSet,
    env, fs,
    path::{Path, PathBuf},
    process::Command,
};

use serde::Serialize;
use tokio_util::sync::CancellationToken;

use crate::browser::{DesktopApplication, DesktopLaunch, linux};

use super::{SHELL, denied_program};

#[derive(Serialize)]
pub struct Application {
    id: String,
    name: String,
    available: bool,
}

const KNOWN: [(&str, &str, DesktopApplication); 2] = [
    ("spotify", "Spotify", DesktopApplication::Spotify),
    ("vs_code", "Visual Studio Code", DesktopApplication::VsCode),
];

pub(super) fn valid_id(id: &str) -> bool {
    KNOWN.iter().any(|(key, _, _)| *key == id)
        || id.len() <= 180
            && id.strip_suffix(".desktop").is_some_and(|name| {
                !name.is_empty()
                    && !name.starts_with(['.', '-'])
                    && !name.contains("..")
                    && name
                        .bytes()
                        .all(|byte| byte.is_ascii_alphanumeric() || b"._-".contains(&byte))
            })
}

fn data_directories() -> Vec<PathBuf> {
    let home = env::var_os("HOME").map(PathBuf::from);
    let user = env::var_os("XDG_DATA_HOME")
        .map(PathBuf::from)
        .filter(|path| path.is_absolute())
        .or_else(|| home.as_ref().map(|home| home.join(".local/share")));
    let mut dirs = user.into_iter().collect::<Vec<_>>();
    let system = env::var_os("XDG_DATA_DIRS").filter(|value| !value.is_empty());
    dirs.extend(env::split_paths(system.as_deref().unwrap_or_else(|| {
        std::ffi::OsStr::new("/usr/local/share:/usr/share")
    })));
    if let Some(home) = home {
        dirs.push(home.join(".local/share/flatpak/exports/share"));
    }
    dirs.push("/var/lib/flatpak/exports/share".into());
    dirs.retain(|path| path.is_absolute());
    dirs
}

fn visible_entry(path: &Path) -> Option<String> {
    if !path
        .metadata()
        .is_ok_and(|metadata| metadata.is_file() && metadata.len() <= 128 * 1024)
    {
        return None;
    }
    let content = fs::read_to_string(path).ok()?;
    let mut fields = content
        .lines()
        .skip_while(|line| line.trim() != "[Desktop Entry]")
        .skip(1)
        .take_while(|line| !line.trim_start().starts_with('['))
        .filter_map(|line| line.split_once('='));
    let mut keys = std::collections::HashMap::new();
    for (key, value) in &mut fields {
        keys.insert(key.trim(), value.trim());
    }
    if keys.get("Type") != Some(&"Application")
        || ["Hidden", "NoDisplay", "Terminal"]
            .iter()
            .any(|key| keys.get(key) == Some(&"true"))
    {
        return None;
    }
    if let Some(exec) = keys.get("Exec") {
        let token = exec
            .trim_start_matches('"')
            .split_whitespace()
            .next()?
            .trim_end_matches('"');
        let name = Path::new(token).file_name()?.to_str()?;
        if denied_program(name) {
            return None;
        }
    } else if keys.get("DBusActivatable") != Some(&"true") {
        return None;
    }
    if let Some(try_exec) = keys.get("TryExec") {
        let value = Path::new(try_exec);
        if value.is_absolute() {
            if !value.metadata().is_ok_and(|meta| {
                use std::os::unix::fs::PermissionsExt;
                meta.is_file() && meta.permissions().mode() & 0o111 != 0
            }) {
                return None;
            }
        } else if linux::program(try_exec).is_none() {
            return None;
        }
    }
    ["Name[pt_BR]", "Name[pt]", "Name"]
        .into_iter()
        .find_map(|key| keys.get(key).copied().filter(|value| !value.is_empty()))
        .map(|name| name.chars().take(120).collect())
}

fn installed_entries(dirs: &[PathBuf]) -> Vec<(Application, PathBuf)> {
    let mut seen = HashSet::new();
    let mut apps = Vec::new();
    for root in dirs {
        let Ok(entries) = fs::read_dir(root.join("applications")) else {
            continue;
        };
        for entry in entries.flatten() {
            let Some(id) = entry
                .file_name()
                .into_string()
                .ok()
                .filter(|id| id.ends_with(".desktop") && valid_id(id))
            else {
                continue;
            };
            if !seen.insert(id.clone()) {
                continue;
            }
            if let Some(name) = visible_entry(&entry.path()) {
                apps.push((
                    Application {
                        id,
                        name,
                        available: true,
                    },
                    entry.path(),
                ));
            }
        }
    }
    apps
}

pub(super) fn applications() -> Vec<Application> {
    let gio = linux::program("gio").is_some();
    let mut apps = KNOWN
        .iter()
        .map(|(id, name, app)| Application {
            id: (*id).into(),
            name: (*name).into(),
            available: linux::application_command(*app, linux::program).is_some(),
        })
        .collect::<Vec<_>>();
    let mut installed = installed_entries(&data_directories());
    installed.sort_by_key(|(app, _)| app.name.to_lowercase());
    apps.extend(
        installed
            .into_iter()
            .map(|(mut app, _)| {
                app.available = gio;
                app
            })
            .filter(|app| {
                !matches!(
                    app.id.as_str(),
                    "spotify.desktop"
                        | "com.spotify.Client.desktop"
                        | "code.desktop"
                        | "com.visualstudio.code.desktop"
                )
            }),
    );
    apps
}

pub(super) fn open(id: &str, cancellation: &CancellationToken) -> Result<String, String> {
    if !valid_id(id) {
        return Err("Identificador de aplicativo inválido.".into());
    }
    if let Some((_, name, app)) = KNOWN.iter().find(|(key, _, _)| *key == id) {
        return match linux::open_application(*app, cancellation)? {
            DesktopLaunch::Launched => Ok(format!("Solicitei a abertura de {name}.")),
            DesktopLaunch::Unavailable => {
                Err(format!("Não encontrei {name} instalado neste dispositivo."))
            }
        };
    }
    let mut desktop = None;
    for root in data_directories() {
        let candidate = root.join("applications").join(id);
        match candidate.symlink_metadata() {
            Ok(_) => {
                desktop = Some(candidate);
                break;
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => continue,
            Err(_) => return Err("Permissão negada ao acessar a entrada do aplicativo.".into()),
        }
    }
    let desktop = desktop
        .ok_or("O aplicativo selecionado está ausente. Atualize a lista em Configurações.")?;
    let name = visible_entry(&desktop).ok_or(SHELL)?;
    let gio =
        linux::program("gio").ok_or("Não encontrei o lançador gráfico gio neste dispositivo.")?;
    let mut command = Command::new(gio);
    command.arg("launch").arg(desktop);
    linux::launch(
        command,
        cancellation,
        "O lançador gráfico recusou a abertura do aplicativo.",
    )?;
    Ok(format!("Solicitei a abertura de {name}."))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lists_only_safe_visible_desktop_ids_and_prefers_user_overrides() {
        let directory = tempfile::tempdir().unwrap();
        let user = directory.path().join("user");
        let system = directory.path().join("system");
        for root in [&user, &system] {
            fs::create_dir_all(root.join("applications")).unwrap();
        }
        let save = |root: &Path, name: &str, content: &str| {
            fs::write(root.join("applications").join(name), content).unwrap();
        };
        let app = "[Desktop Entry]\nType=Application\nName=Picture Viewer\nName[pt_BR]=Fotos\nExec=viewer %U\n";
        save(&system, "example.desktop", app);
        save(&system, "masked.desktop", app);
        save(&user, "masked.desktop", "[Desktop Entry]\nHidden=true\n");
        save(
            &user,
            "shell.desktop",
            "[Desktop Entry]\nType=Application\nName=Shell\nExec=/bin/bash -c echo\n",
        );
        save(
            &user,
            "terminal.desktop",
            "[Desktop Entry]\nType=Application\nName=Shell\nExec=viewer\nTerminal=true\n",
        );
        let installed = installed_entries(&[user, system]);
        assert_eq!(installed.len(), 1);
        assert_eq!(installed[0].0.id, "example.desktop");
        assert_eq!(installed[0].0.name, "Fotos");
        assert!(!valid_id("../example.desktop"));
    }
}
