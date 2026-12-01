use std::{
    env,
    os::unix::fs::PermissionsExt,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    thread,
    time::{Duration, Instant},
};

use tokio_util::sync::CancellationToken;

use super::{CANCELLED, DesktopApplication, DesktopLaunch};

pub(crate) const FLATPAK_SCOPES: [&str; 2] = ["--user", "--system"];

pub(crate) fn program(name: &str) -> Option<PathBuf> {
    env::split_paths(&env::var_os("PATH")?)
        .filter(|path| path.is_absolute())
        .map(|path| path.join(name))
        .find(|path| {
            path.metadata()
                .is_ok_and(|info| info.is_file() && info.permissions().mode() & 0o111 != 0)
        })
}

pub(crate) fn flatpak_installed(flatpak: &Path, scope: &str, app: &str) -> bool {
    Command::new(flatpak)
        .args(["info", scope, app])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .is_ok_and(|status| status.success())
}

pub(crate) fn launch(
    mut command: Command,
    cancellation: &CancellationToken,
    error: &'static str,
) -> Result<(), &'static str> {
    if cancellation.is_cancelled() {
        return Err(CANCELLED);
    }
    let mut child = command
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|cause| {
            if cause.kind() == std::io::ErrorKind::PermissionDenied {
                "Permissão negada ao tentar iniciar o programa."
            } else {
                error
            }
        })?;
    // A remote invocation normally exits quickly. A new desktop process can outlive J.
    let deadline = Instant::now() + Duration::from_millis(500);
    loop {
        match child.try_wait() {
            Ok(Some(status)) => return if status.success() { Ok(()) } else { Err(error) },
            Ok(None) if Instant::now() < deadline => thread::sleep(Duration::from_millis(25)),
            Ok(None) => {
                thread::spawn(move || {
                    let _ = child.wait();
                });
                return Ok(());
            }
            Err(_) => return Err(error),
        }
    }
}

pub(crate) fn application_command(
    application: DesktopApplication,
    find: impl Fn(&str) -> Option<PathBuf>,
) -> Option<Command> {
    let (executable, app_id) = match application {
        DesktopApplication::Spotify => ("spotify", "com.spotify.Client"),
        DesktopApplication::VsCode => ("code", "com.visualstudio.code"),
    };
    if let Some(native) = find(executable) {
        return Some(Command::new(native));
    }
    let flatpak = find("flatpak")?;
    let scope = FLATPAK_SCOPES
        .into_iter()
        .find(|scope| flatpak_installed(&flatpak, scope, app_id))?;
    let mut command = Command::new(flatpak);
    command.args(["run", scope, app_id]);
    Some(command)
}

pub(crate) fn open_application(
    application: DesktopApplication,
    cancellation: &CancellationToken,
) -> Result<DesktopLaunch, String> {
    if cancellation.is_cancelled() {
        return Err(CANCELLED.into());
    }
    let Some(command) = application_command(application, program) else {
        return Ok(DesktopLaunch::Unavailable);
    };
    launch(
        command,
        cancellation,
        match application {
            DesktopApplication::Spotify => "Não consegui iniciar o aplicativo Spotify.",
            DesktopApplication::VsCode => "Não consegui iniciar o Visual Studio Code.",
        },
    )?;
    Ok(DesktopLaunch::Launched)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn launches_only_the_known_spotify_executable_or_flatpak_id() {
        assert!(application_command(DesktopApplication::Spotify, |_| None).is_none());
        let native = application_command(DesktopApplication::Spotify, |name| {
            assert_eq!(name, "spotify");
            Some("/example/spotify".into())
        })
        .unwrap();
        assert_eq!(native.get_program(), "/example/spotify");
        assert_eq!(native.get_args().count(), 0);

        let folder = tempfile::tempdir().unwrap();
        let flatpak = folder.path().join("flatpak");
        fs::write(
            &flatpak,
            "#!/bin/sh\ntest \"$1\" = info && test \"$2\" = --system && test \"$3\" = com.spotify.Client\n",
        ).unwrap();
        fs::set_permissions(&flatpak, fs::Permissions::from_mode(0o700)).unwrap();
        let command = application_command(DesktopApplication::Spotify, |name| {
            (name == "flatpak").then(|| flatpak.clone())
        })
        .unwrap();
        assert_eq!(
            command.get_args().collect::<Vec<_>>(),
            ["run", "--system", "com.spotify.Client"]
        );
    }
}
