mod desktop;

use std::{
    fs,
    io::{self, Read},
    os::unix::fs::PermissionsExt,
    path::{Path, PathBuf},
    process::Command,
    sync::Mutex,
};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State};
use tokio_util::sync::CancellationToken;

use crate::{
    RequestCancellation,
    browser::{self, BrowserMode, linux},
    wake::write_file,
    web_search::normalize,
};

const CHANGED: &str = "O comando mudou ou foi excluído. Atualize a lista e tente novamente.";
const CANCELLED: &str = "Comando cancelado.";
const SHELL: &str = "Escolha um executável direto. Shells, interpretadores, scripts e ferramentas de elevação estão bloqueados.";
const BAD_PROGRAM: &str = "Informe o nome exato no PATH ou o caminho absoluto de um executável.";
const FLATPAK_ARGS: &str = "Para o Flatpak, use um argumento por linha: run, escopo opcional --user ou --system, e o ID do aplicativo.";

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Action {
    Application { application: String },
    Site { url: String, mode: BrowserMode },
    Program { program: String, args: Vec<String> },
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
pub struct CustomCommand {
    id: String,
    revision: u32,
    name: String,
    phrases: Vec<String>,
    enabled: bool,
    confirm: bool,
    action: Action,
}

#[derive(Default)]
pub struct CommandStore(Mutex<()>);

fn file(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|path| path.join("commands.json"))
        .map_err(|_| "Não consegui localizar a pasta de configurações.".into())
}

fn read(path: &Path) -> Result<Vec<CustomCommand>, String> {
    match fs::read(path) {
        Ok(bytes) => serde_json::from_slice(&bytes).map_err(|_| {
            "O arquivo de comandos está inválido. As configurações foram preservadas.".into()
        }),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(Vec::new()),
        Err(_) => Err("Não consegui carregar os comandos deste dispositivo.".into()),
    }
}

fn write(path: &Path, commands: &[CustomCommand]) -> Result<(), String> {
    let bytes = serde_json::to_vec_pretty(commands)
        .map_err(|_| "Não consegui preparar a configuração do comando.")?;
    write_file(path, &bytes).map_err(|_| {
        "Não consegui gravar os comandos. Confira as permissões da pasta de dados.".into()
    })
}

fn locked<T>(state: &CommandStore, work: impl FnOnce() -> Result<T, String>) -> Result<T, String> {
    let _guard = state
        .0
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    work()
}

#[tauri::command]
pub fn custom_commands_list(
    app: AppHandle,
    store: State<'_, CommandStore>,
) -> Result<Vec<CustomCommand>, String> {
    locked(&store, || read(&file(&app)?))
}

#[tauri::command]
pub async fn custom_commands_apps() -> Result<Vec<desktop::Application>, String> {
    tauri::async_runtime::spawn_blocking(desktop::applications)
        .await
        .map_err(|_| "Não consegui listar os aplicativos instalados.".into())
}

#[tauri::command]
pub fn custom_command_save(
    app: AppHandle,
    store: State<'_, CommandStore>,
    command: CustomCommand,
    reviewed: bool,
) -> Result<Vec<CustomCommand>, String> {
    locked(&store, || save(&file(&app)?, command, reviewed))
}

fn save(
    path: &Path,
    mut command: CustomCommand,
    reviewed: bool,
) -> Result<Vec<CustomCommand>, String> {
    validate(&mut command)?;
    if matches!(command.action, Action::Program { .. }) && !reviewed {
        return Err("Revise o programa e os argumentos antes de salvar.".into());
    }

    let mut list = read(path)?;
    if list
        .iter()
        .any(|other| other.id != command.id && normalize(&other.name) == normalize(&command.name))
    {
        return Err(
            "Já existe um comando com esse nome. Use um nome que diferencie as opções.".into(),
        );
    }
    match list.iter().position(|other| other.id == command.id) {
        Some(index) if list[index].revision == command.revision => {
            command.revision = command.revision.checked_add(1).ok_or(CHANGED)?;
            list[index] = command;
        }
        None if command.revision == 0 && list.len() < 100 => {
            command.revision = 1;
            list.push(command);
        }
        None if command.revision == 0 => return Err("Limite de 100 comandos atingido.".into()),
        _ => return Err(CHANGED.into()),
    }
    write(path, &list)?;
    Ok(list)
}

#[tauri::command]
pub fn custom_command_delete(
    app: AppHandle,
    store: State<'_, CommandStore>,
    id: String,
    revision: u32,
) -> Result<Vec<CustomCommand>, String> {
    locked(&store, || delete(&file(&app)?, &id, revision))
}

fn delete(path: &Path, id: &str, revision: u32) -> Result<Vec<CustomCommand>, String> {
    let mut list = read(path)?;
    let index = list
        .iter()
        .position(|entry| entry.id == id && entry.revision == revision)
        .ok_or(CHANGED)?;
    list.remove(index);
    write(path, &list)?;
    Ok(list)
}

#[tauri::command]
pub async fn custom_command_run(
    app: AppHandle,
    store: State<'_, CommandStore>,
    id: String,
    revision: u32,
    request_id: String,
    confirmed: bool,
    test: bool,
) -> Result<String, String> {
    let request = RequestCancellation::begin(&request_id);
    let command = locked(&store, || {
        selected(&file(&app)?, &id, revision, confirmed, test)
    })?;
    let cancellation = request.token.clone();
    tauri::async_runtime::spawn_blocking(move || execute(command.action, &cancellation))
        .await
        .map_err(|_| "Não consegui concluir a ação do comando.")?
}

fn selected(
    path: &Path,
    id: &str,
    revision: u32,
    confirmed: bool,
    test: bool,
) -> Result<CustomCommand, String> {
    let command = read(path)?
        .into_iter()
        .find(|item| item.id == id && item.revision == revision)
        .ok_or(CHANGED)?;
    if !(command.enabled || test && confirmed) {
        return Err("Este comando está desativado.".into());
    }
    if command.confirm && !confirmed {
        return Err("Confirme a ação antes de abrir o destino.".into());
    }
    Ok(command)
}

fn validate(command: &mut CustomCommand) -> Result<(), String> {
    let valid_id = command.id.len() == 36
        && command
            .id
            .bytes()
            .all(|b| b.is_ascii_hexdigit() || b == b'-');
    if !valid_id {
        return Err("Identificador de comando inválido.".into());
    }
    command.name = command.name.trim().to_owned();
    if normalize(&command.name).is_empty()
        || command.name.chars().count() > 80
        || command.name.chars().any(char::is_control)
    {
        return Err("Informe um nome de até 80 caracteres.".into());
    }
    let mut phrases = Vec::new();
    for phrase in command.phrases.drain(..) {
        let phrase = phrase.trim();
        let key = normalize(phrase);
        let request = ["oi jota ", "ei jota ", "hey jota ", "jota ", "j "]
            .into_iter()
            .find_map(|prefix| key.strip_prefix(prefix))
            .unwrap_or(&key);
        let request = request.strip_prefix("por favor ").unwrap_or(request);
        if [
            "como ",
            "o que ",
            "voce consegue ",
            "voce pode ",
            "voce sabe ",
            "explique ",
            "nao ",
            "opcao ",
        ]
        .iter()
        .any(|prefix| request.starts_with(prefix))
            || matches!(
                request,
                "como"
                    | "nao"
                    | "sim"
                    | "confirmo"
                    | "execute"
                    | "pode abrir"
                    | "pode executar"
                    | "cancelar"
                    | "cancele"
                    | "desista"
                    | "opcao"
            )
        {
            return Err("Use frases de ação. Perguntas e respostas de confirmação ficam reservadas ao chat.".into());
        }
        if key.is_empty() || phrase.chars().count() > 160 || phrase.chars().any(char::is_control) {
            return Err("Use frases de ativação com texto e até 160 caracteres.".into());
        }
        if !phrases.iter().any(|(existing, _)| *existing == key) {
            phrases.push((key, phrase.to_owned()));
        }
    }
    if phrases.is_empty() || phrases.len() > 16 {
        return Err("Cadastre de 1 a 16 frases de ativação, uma por linha.".into());
    }
    command.phrases = phrases.into_iter().map(|(_, text)| text).collect();
    match &mut command.action {
        Action::Application { application } if desktop::valid_id(application) => {}
        Action::Application { .. } => return Err("Selecione um aplicativo da lista.".into()),
        Action::Site { url, .. } => {
            *url = browser::direct_url(url)?.into();
        }
        Action::Program { program, args } => {
            *program = program.trim().to_owned();
            validate_program(program, args)?;
            if let Some(path) = executable(program)? {
                check_executable(&path)?;
            }
        }
    }
    Ok(())
}

fn denied_program(name: &str) -> bool {
    let name = name.to_ascii_lowercase();
    ["python", "perl", "ruby", "php", "lua", "node", "powershell"]
        .iter()
        .any(|prefix| name.starts_with(prefix))
        || matches!(
            name.as_str(),
            "sh" | "bash"
                | "dash"
                | "zsh"
                | "ksh"
                | "mksh"
                | "fish"
                | "csh"
                | "tcsh"
                | "ash"
                | "wish"
                | "tclsh"
                | "nu"
                | "xonsh"
                | "sudo"
                | "doas"
                | "su"
                | "runuser"
                | "pkexec"
                | "env"
                | "busybox"
                | "toybox"
                | "xargs"
                | "find"
                | "make"
                | "systemd-run"
                | "flatpak-spawn"
                | "bwrap"
                | "unshare"
                | "nsenter"
                | "konsole"
                | "xterm"
                | "gnome-terminal"
                | "bashbug"
                | "java"
                | "deno"
                | "bun"
                | "awk"
                | "gawk"
                | "mawk"
                | "sed"
                | "expect"
                | "gdb"
                | "timeout"
                | "watch"
                | "setsid"
                | "stdbuf"
                | "nohup"
                | "nice"
                | "ionice"
                | "script"
                | "ssh"
        )
}

fn validate_program(value: &str, args: &[String]) -> Result<(), &'static str> {
    let path = Path::new(value);
    let name = path
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or(BAD_PROGRAM)?;
    if value.len() > 1024
        || value.chars().any(char::is_control)
        || value.starts_with('-')
        || (!path.is_absolute()
            && !value
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b)))
        || value.ends_with('/')
    {
        return Err(BAD_PROGRAM);
    }
    if denied_program(name) {
        return Err(SHELL);
    }
    if args.len() > 32
        || args
            .iter()
            .any(|arg| arg.len() > 2048 || arg.chars().any(char::is_control))
    {
        return Err("Use até 32 argumentos separados, sem caracteres de controle.");
    }
    if name == "flatpak" {
        flatpak_target(args)?;
    }
    Ok(())
}

fn flatpak_target(args: &[String]) -> Result<(Option<&str>, &str), &'static str> {
    let values = args.iter().map(String::as_str).collect::<Vec<_>>();
    let (scope, id) = match values.as_slice() {
        ["run", id] => (None, *id),
        ["run", scope @ ("--user" | "--system"), id] => (Some(*scope), *id),
        _ => return Err(FLATPAK_ARGS),
    };
    let parts = id.split('.').collect::<Vec<_>>();
    if id.len() > 255
        || parts.len() < 3
        || parts.iter().any(|part| {
            part.is_empty()
                || part.starts_with(['-', '_'])
                || !part
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
        })
    {
        return Err(FLATPAK_ARGS);
    }
    Ok((scope, id))
}

fn executable(value: &str) -> Result<Option<PathBuf>, &'static str> {
    let path = Path::new(value);
    let path = if path.is_absolute() {
        match path.metadata() {
            Ok(_) => path.to_path_buf(),
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
            Err(_) => return Err("Permissão negada ou caminho indisponível."),
        }
    } else {
        let Some(program) = linux::program(value) else {
            return Ok(None);
        };
        program
    };
    path.canonicalize()
        .map(Some)
        .map_err(|_| "Não consegui resolver o caminho do programa.")
}

fn check_executable(path: &Path) -> Result<(), &'static str> {
    let info = path
        .metadata()
        .map_err(|_| "Não consegui acessar o programa.")?;
    let mode = info.permissions().mode();
    if !info.is_file() || mode & 0o111 == 0 {
        return Err("O destino não possui permissão de execução.");
    }
    let name = path
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or(BAD_PROGRAM)?;
    if denied_program(name) || mode & 0o6000 != 0 {
        return Err(SHELL);
    }
    let mut header = [0; 4];
    fs::File::open(path)
        .and_then(|mut file| file.read_exact(&mut header))
        .map_err(|_| "Não consegui ler o executável.")?;
    if header != *b"\x7fELF" {
        return Err(SHELL);
    }
    Ok(())
}

fn advanced_command(value: &str, args: &[String]) -> Result<Command, &'static str> {
    validate_program(value, args)?;
    let path = executable(value)?
        .ok_or("Programa ausente. Confira o nome no PATH ou o caminho configurado.")?;
    check_executable(&path)?;
    if Path::new(value).file_name() == Some(std::ffi::OsStr::new("flatpak"))
        || path.file_name() == Some(std::ffi::OsStr::new("flatpak"))
    {
        let (scope, id) = flatpak_target(args)?;
        if !linux::FLATPAK_SCOPES.iter().any(|candidate| {
            scope.is_none_or(|scope| scope == *candidate)
                && linux::flatpak_installed(&path, candidate, id)
        }) {
            return Err("O aplicativo Flatpak configurado não está instalado no escopo indicado.");
        }
    }
    let mut command = Command::new(path);
    command.args(args);
    Ok(command)
}

fn execute(action: Action, cancellation: &CancellationToken) -> Result<String, String> {
    if cancellation.is_cancelled() {
        return Err(CANCELLED.into());
    }
    match action {
        Action::Application { application } => desktop::open(&application, cancellation),
        Action::Site { url, mode } => {
            let url = browser::direct_url(&url)?;
            browser::firefox::open(mode, url.as_str(), cancellation)?;
            let place = match mode {
                BrowserMode::Tab => "em uma nova aba",
                BrowserMode::Window => "em uma nova janela",
            };
            Ok(format!("Solicitei ao Firefox a abertura do site {place}."))
        }
        Action::Program { program, args } => {
            let command = advanced_command(&program, &args)?;
            linux::launch(
                command,
                cancellation,
                "Não consegui iniciar o programa configurado.",
            )?;
            Ok("Solicitei a inicialização do programa configurado.".into())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn command() -> CustomCommand {
        CustomCommand {
            id: "58bdbcf5-31f2-4330-9ef2-3d5cc4338ced".into(),
            revision: 0,
            name: "Abrir Spotify".into(),
            phrases: vec!["Abre o Spotify".into(), "Abra o aplicativo Spotify".into()],
            enabled: true,
            confirm: true,
            action: Action::Application {
                application: "spotify".into(),
            },
        }
    }

    #[test]
    fn saves_edits_disables_restores_and_deletes_with_revision_checks() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("profile/commands.json");
        let created = save(&path, command(), false).unwrap().remove(0);
        assert_eq!(created.revision, 1);
        assert_eq!(read(&path).unwrap(), vec![created.clone()]);
        assert!(
            selected(&path, &created.id, 1, false, false)
                .unwrap_err()
                .contains("Confirme")
        );
        assert_eq!(
            selected(&path, &created.id, 1, true, false).unwrap(),
            created
        );

        let mut changed = created.clone();
        changed.enabled = false;
        changed.phrases[0] = "Liga a música".into();
        changed.action = Action::Site {
            url: "https://open.spotify.com/".into(),
            mode: BrowserMode::Window,
        };
        let edited = save(&path, changed, false).unwrap().remove(0);
        assert_eq!(edited.revision, 2);
        assert_eq!(read(&path).unwrap(), vec![edited.clone()]);
        assert_eq!(
            selected(&path, &edited.id, 1, true, false).unwrap_err(),
            CHANGED
        );
        assert!(
            selected(&path, &edited.id, 2, true, false)
                .unwrap_err()
                .contains("desativado")
        );
        assert_eq!(selected(&path, &edited.id, 2, true, true).unwrap(), edited);
        assert_eq!(delete(&path, &edited.id, 1).unwrap_err(), CHANGED);
        assert!(delete(&path, &edited.id, 2).unwrap().is_empty());
        assert!(read(&path).unwrap().is_empty());
    }

    #[test]
    fn refuses_invalid_settings_without_replacing_existing_data() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("commands.json");
        let created = save(&path, command(), false).unwrap().remove(0);
        for url in [
            "javascript:alert(1)",
            "file:///etc/hosts",
            "https:///example.org",
            "https://example.org/ ; echo lixo",
        ] {
            let mut edited = created.clone();
            edited.action = Action::Site {
                url: url.into(),
                mode: BrowserMode::Tab,
            };
            assert!(save(&path, edited, false).is_err());
        }
        let mut edited = created.clone();
        edited.phrases = vec!["Sim".into()];
        assert!(save(&path, edited, false).is_err());
        assert_eq!(read(&path).unwrap(), vec![created]);
        fs::write(&path, b"invalid").unwrap();
        assert!(save(&path, command(), false).is_err());
        assert_eq!(fs::read(&path).unwrap(), b"invalid");
    }

    #[test]
    fn requires_advanced_review_and_checks_programs_without_running_shell() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("commands.json");
        let mut example = command();
        example.action = Action::Program {
            program: "flatpak".into(),
            args: vec!["run".into(), "com.spotify.Client".into()],
        };
        assert!(
            save(&path, example.clone(), false)
                .unwrap_err()
                .contains("Revise")
        );
        assert!(save(&path, example, true).is_ok());
        assert!(
            validate_program(
                "flatpak",
                &[
                    "run".into(),
                    "--command=sh".into(),
                    "com.spotify.Client".into()
                ]
            )
            .is_err()
        );
        for program in [
            "bash",
            "/usr/bin/sudo",
            "python3",
            "flatpak;touch-mark",
            "flatpak run",
        ] {
            assert!(validate_program(program, &[]).is_err(), "{program}");
        }

        let file = dir.path().join("script");
        fs::write(&file, b"#!/bin/sh\nexit 0\n").unwrap();
        fs::set_permissions(&file, fs::Permissions::from_mode(0o700)).unwrap();
        assert_eq!(
            advanced_command(file.to_str().unwrap(), &[]).unwrap_err(),
            SHELL
        );
        assert!(
            advanced_command(dir.path().join("missing").to_str().unwrap(), &[])
                .unwrap_err()
                .contains("ausente")
        );
    }

    #[test]
    fn preserves_arguments_and_observes_cancellation_and_exit_failure() {
        let program = linux::program("printf").expect("Fedora has the coreutils printf executable");
        let args = ["%s".into(), "literal ; $(exit 1) com espaços".into()];
        let mut command = advanced_command(program.to_str().unwrap(), &args).unwrap();
        assert_eq!(
            command.get_args().collect::<Vec<_>>(),
            args.iter().map(std::ffi::OsStr::new).collect::<Vec<_>>()
        );
        let output = command.output().unwrap();
        assert!(output.status.success());
        assert_eq!(String::from_utf8(output.stdout).unwrap(), args[1]);

        let cancellation = CancellationToken::new();
        assert!(
            execute(
                Action::Program {
                    program: "false".into(),
                    args: vec![]
                },
                &cancellation
            )
            .is_err()
        );
        cancellation.cancel();
        assert_eq!(
            execute(
                Action::Program {
                    program: "printf".into(),
                    args: vec![]
                },
                &cancellation
            )
            .unwrap_err(),
            CANCELLED
        );
    }
}
