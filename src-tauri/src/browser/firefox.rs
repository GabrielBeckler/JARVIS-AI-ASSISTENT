use std::{
    env, fs, io,
    os::unix::fs::{MetadataExt, PermissionsExt},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    thread,
    time::{Duration, Instant},
};

use tokio_util::sync::CancellationToken;

use super::BrowserMode;

const APP_ID: &str = "org.mozilla.firefox";
const AMBIGUOUS: &str = "Não consegui identificar com segurança a sessão do Firefox. Abra uma única instalação do Firefox na sua sessão gráfica e tente de novo.";
const UNAVAILABLE: &str = "Firefox indisponível. Confira se o Firefox nativo ou o Flatpak org.mozilla.firefox está instalado.";
const LAUNCH_FAILED: &str =
    "Não consegui iniciar o Firefox ou encaminhar o pedido à sessão aberta.";
const CANCELLED: &str = "Navegação cancelada.";

#[derive(Clone, Debug, PartialEq, Eq)]
enum Installation {
    Native(PathBuf),
    Flatpak {
        program: PathBuf,
        scope: &'static str,
    },
}

impl Installation {
    fn command(&self, mode: BrowserMode, url: &str) -> Command {
        let mut command = match self {
            Self::Native(program) => Command::new(program),
            Self::Flatpak { program, scope } => {
                let mut command = Command::new(program);
                command.args(["run", scope, APP_ID]);
                command
            }
        };
        command
            .arg(match mode {
                BrowserMode::Tab => "--new-tab",
                BrowserMode::Window => "--new-window",
            })
            .arg(url)
            .env_remove("MOZ_NO_REMOTE")
            .env_remove("MOZ_NEW_INSTANCE")
            .env_remove("MOZ_HEADLESS")
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        command
    }
}

fn program(name: &str) -> Option<PathBuf> {
    env::split_paths(&env::var_os("PATH")?)
        .filter(|path| path.is_absolute())
        .map(|path| path.join(name))
        .find(|path| {
            path.metadata()
                .is_ok_and(|info| info.is_file() && info.permissions().mode() & 0o111 != 0)
        })
}

fn firefox_name(name: &str) -> bool {
    matches!(
        name,
        "firefox" | "firefox-bin" | "firefox-esr" | "firefox-nightly"
    )
}

#[derive(Debug)]
enum Running {
    Native(PathBuf),
    Flatpak,
    Ambiguous,
}

fn choose(
    running: Vec<Running>,
    flatpak_count: usize,
    installed: Vec<Installation>,
) -> Result<Installation, &'static str> {
    match running.as_slice() {
        [Running::Native(path)] if flatpak_count == 0 => Ok(Installation::Native(path.clone())),
        [Running::Flatpak] if flatpak_count == 1 => {
            let mut flatpaks = installed
                .into_iter()
                .filter(|item| matches!(item, Installation::Flatpak { .. }));
            let selected = flatpaks.next().ok_or(AMBIGUOUS)?;
            if flatpaks.next().is_some() {
                Err(AMBIGUOUS)
            } else {
                Ok(selected)
            }
        }
        [] if flatpak_count == 0 => match installed.as_slice() {
            [] => Err(UNAVAILABLE),
            [one] => Ok(one.clone()),
            _ => Err(AMBIGUOUS),
        },
        _ => Err(AMBIGUOUS),
    }
}

fn processes() -> io::Result<Vec<Running>> {
    let uid = fs::metadata("/proc/self")?.uid();
    let mut result = Vec::new();
    for entry in fs::read_dir("/proc")?.flatten() {
        if !entry
            .file_name()
            .as_encoded_bytes()
            .iter()
            .all(u8::is_ascii_digit)
        {
            continue;
        }
        let path = entry.path();
        if fs::metadata(&path).map_or(true, |info| info.uid() != uid) {
            continue;
        }
        let Ok(name) = fs::read_to_string(path.join("comm")) else {
            continue;
        };
        if !firefox_name(name.trim()) {
            continue;
        }
        if let Some(instance) = running_installation(&path) {
            result.push(instance);
        }
    }
    Ok(result)
}

fn running_installation(path: &Path) -> Option<Running> {
    let args = match fs::read(path.join("cmdline")) {
        Ok(args) if args.is_empty() => return None,
        Ok(args) => args,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return None,
        Err(_) => return Some(Running::Ambiguous),
    };
    let args: Vec<_> = args.split(|byte| *byte == 0).skip(1).collect();
    if args.contains(&b"-contentproc".as_slice()) {
        return None;
    }
    if args.iter().any(|argument| {
        let flag = argument
            .split(|byte| *byte == b'=')
            .next()
            .unwrap_or_default();
        matches!(
            flag.strip_prefix(b"--").or_else(|| flag.strip_prefix(b"-")),
            Some(b"P" | b"profile" | b"no-remote" | b"new-instance" | b"headless")
        )
    }) {
        return Some(Running::Ambiguous);
    }
    let Ok(executable) = fs::read_link(path.join("exe")) else {
        return Some(Running::Ambiguous);
    };
    let flatpak = executable.starts_with("/app");
    if !same_graphical_session(path, flatpak) {
        return Some(Running::Ambiguous);
    }
    if flatpak {
        return Some(
            if fs::read_to_string(path.join("root/.flatpak-info"))
                .is_ok_and(|info| info.lines().any(|line| line == "name=org.mozilla.firefox"))
            {
                Running::Flatpak
            } else {
                Running::Ambiguous
            },
        );
    }
    Some(
        if executable.is_absolute()
            && executable.is_file()
            && executable
                .file_name()
                .and_then(|name| name.to_str())
                .is_some_and(firefox_name)
        {
            Running::Native(executable)
        } else {
            Running::Ambiguous
        },
    )
}

fn same_graphical_session(path: &Path, flatpak: bool) -> bool {
    // Compare selected session variables without retaining or reporting the process environment.
    let Ok(values) = fs::read(path.join("environ")) else {
        return false;
    };
    let entries: Vec<_> = values.split(|byte| *byte == 0).collect();
    if entries.iter().any(|entry| {
        [
            b"MOZ_NO_REMOTE=".as_slice(),
            b"MOZ_NEW_INSTANCE=",
            b"MOZ_HEADLESS=",
        ]
        .iter()
        .any(|key| {
            entry
                .strip_prefix(*key)
                .is_some_and(|value| !value.is_empty() && value != b"0")
        })
    }) {
        return false;
    }
    let remote = |name: &str| {
        let prefix = format!("{name}=");
        entries
            .iter()
            .find_map(|entry| entry.strip_prefix(prefix.as_bytes()))
    };
    if !flatpak
        && [
            "HOME",
            "XDG_CONFIG_HOME",
            "XDG_DATA_HOME",
            "XDG_RUNTIME_DIR",
            "DBUS_SESSION_BUS_ADDRESS",
        ]
        .iter()
        .any(|name| {
            env::var_os(name)
                .as_deref()
                .map(std::ffi::OsStr::as_encoded_bytes)
                != remote(name)
        })
    {
        return false;
    }
    for name in ["WAYLAND_DISPLAY", "DISPLAY"] {
        if let (Some(local), Some(remote)) = (env::var_os(name), remote(name)) {
            return !remote.is_empty() && local.as_encoded_bytes() == remote;
        }
    }
    false
}

fn discover() -> Result<Installation, &'static str> {
    let running = processes().map_err(|_| AMBIGUOUS)?;
    let mut installed: Vec<_> = program("firefox")
        .map(Installation::Native)
        .into_iter()
        .collect();
    let mut flatpak_count = 0;
    if let Some(flatpak) = program("flatpak") {
        let sessions = Command::new(&flatpak)
            .args(["ps", "--columns=application"])
            .env("LC_ALL", "C")
            .stderr(Stdio::null())
            .output()
            .map_err(|_| AMBIGUOUS)?;
        if !sessions.status.success() {
            return Err(AMBIGUOUS);
        }
        flatpak_count = String::from_utf8_lossy(&sessions.stdout)
            .lines()
            .filter(|line| line.trim() == APP_ID)
            .count();
        for scope in ["--user", "--system"] {
            if Command::new(&flatpak)
                .args(["info", scope, APP_ID])
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status()
                .is_ok_and(|status| status.success())
            {
                installed.push(Installation::Flatpak {
                    program: flatpak.clone(),
                    scope,
                });
            }
        }
    }
    choose(running, flatpak_count, installed)
}

fn launch(
    installation: &Installation,
    mode: BrowserMode,
    url: &str,
    cancellation: &CancellationToken,
) -> Result<(), &'static str> {
    if cancellation.is_cancelled() {
        return Err(CANCELLED);
    }
    let mut child = installation
        .command(mode, url)
        .spawn()
        .map_err(|_| LAUNCH_FAILED)?;
    // A remote invocation normally exits quickly. A new browser can outlive J.
    let deadline = Instant::now() + Duration::from_millis(500);
    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                return if status.success() {
                    Ok(())
                } else {
                    Err(LAUNCH_FAILED)
                };
            }
            Ok(None) if Instant::now() < deadline => thread::sleep(Duration::from_millis(25)),
            Ok(None) => {
                thread::spawn(move || {
                    let _ = child.wait();
                });
                return Ok(());
            }
            Err(_) => return Err(LAUNCH_FAILED),
        }
    }
}

pub fn open(mode: BrowserMode, url: &str, cancellation: &CancellationToken) -> Result<(), String> {
    if cancellation.is_cancelled() {
        return Err(CANCELLED.into());
    }
    let installation = discover()?;
    launch(&installation, mode, url, cancellation).map_err(str::to_owned)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn refuses_a_different_profile_environment() {
        let dir = tempfile::tempdir().unwrap();
        let mut environment = [
            "HOME",
            "XDG_CONFIG_HOME",
            "XDG_RUNTIME_DIR",
            "DBUS_SESSION_BUS_ADDRESS",
            "WAYLAND_DISPLAY",
            "DISPLAY",
        ]
        .into_iter()
        .filter_map(|key| env::var_os(key).map(|value| (key, value)))
        .flat_map(|(key, value)| {
            let mut entry = key.as_bytes().to_vec();
            entry.push(b'=');
            entry.extend_from_slice(value.as_encoded_bytes());
            entry.push(0);
            entry
        })
        .collect::<Vec<_>>();
        let other_profile = dir.path().join("other-profile");
        environment.extend_from_slice(b"XDG_DATA_HOME=");
        environment.extend_from_slice(other_profile.as_os_str().as_encoded_bytes());
        environment.push(0);
        fs::write(dir.path().join("environ"), environment).unwrap();
        assert!(!same_graphical_session(dir.path(), false));
    }

    #[test]
    fn prefers_running_installation_and_refuses_ambiguous_sessions() {
        let native = Installation::Native("/usr/bin/firefox".into());
        let flatpak = Installation::Flatpak {
            program: "/usr/bin/flatpak".into(),
            scope: "--user",
        };
        assert_eq!(choose(vec![], 0, vec![]), Err(UNAVAILABLE));
        assert_eq!(choose(vec![], 0, vec![native.clone()]), Ok(native.clone()));
        assert_eq!(
            choose(vec![], 0, vec![flatpak.clone()]),
            Ok(flatpak.clone())
        );
        assert_eq!(
            choose(vec![], 0, vec![native.clone(), flatpak.clone()]),
            Err(AMBIGUOUS)
        );
        assert_eq!(
            choose(
                vec![Running::Native("/usr/lib/firefox/firefox".into())],
                0,
                vec![native.clone(), flatpak.clone()]
            ),
            Ok(Installation::Native("/usr/lib/firefox/firefox".into()))
        );
        assert_eq!(
            choose(
                vec![Running::Flatpak],
                1,
                vec![native.clone(), flatpak.clone()]
            ),
            Ok(flatpak.clone())
        );
        assert_eq!(
            choose(vec![Running::Ambiguous], 0, vec![native.clone()]),
            Err(AMBIGUOUS)
        );
        assert_eq!(
            choose(
                vec![Running::Native("/x/firefox".into()), Running::Flatpak],
                1,
                vec![native, flatpak]
            ),
            Err(AMBIGUOUS)
        );
    }

    #[test]
    fn firefox_and_flatpak_use_separate_fixed_arguments() {
        let target = "https://example.test/?q=%24%28touch+file%29";
        let native = Installation::Native("/usr/bin/firefox".into());
        let command = native.command(BrowserMode::Tab, target);
        assert_eq!(
            command.get_args().collect::<Vec<_>>(),
            ["--new-tab", target]
        );
        let flatpak = Installation::Flatpak {
            program: "/usr/bin/flatpak".into(),
            scope: "--system",
        };
        let command = flatpak.command(BrowserMode::Window, target);
        assert_eq!(
            command.get_args().collect::<Vec<_>>(),
            ["run", "--system", APP_ID, "--new-window", target]
        );
    }

    #[test]
    fn launches_and_detects_failures_and_cancellation_with_fake_executables() {
        let dir = tempfile::tempdir().unwrap();
        let executable = dir.path().join("firefox");
        let record = executable.with_extension("args");
        fs::write(
            &executable,
            "#!/bin/sh\nprintf '%s\\n' \"$@\" > \"$0.args\"\n",
        )
        .unwrap();
        fs::set_permissions(&executable, fs::Permissions::from_mode(0o700)).unwrap();
        let installation = Installation::Native(executable.clone());
        let cancellation = CancellationToken::new();
        let target = "https://example.test/?q=a&x=%24%28date%29";
        assert_eq!(
            launch(&installation, BrowserMode::Window, target, &cancellation),
            Ok(())
        );
        assert_eq!(
            fs::read_to_string(&record).unwrap(),
            format!("--new-window\n{target}\n")
        );
        fs::write(&executable, "#!/bin/sh\nexit 3\n").unwrap();
        assert_eq!(
            launch(&installation, BrowserMode::Tab, target, &cancellation),
            Err(LAUNCH_FAILED)
        );
        fs::remove_file(&executable).unwrap();
        assert_eq!(
            launch(&installation, BrowserMode::Tab, target, &cancellation),
            Err(LAUNCH_FAILED)
        );
        cancellation.cancel();
        assert_eq!(
            launch(&installation, BrowserMode::Tab, target, &cancellation),
            Err(CANCELLED)
        );
    }
}
