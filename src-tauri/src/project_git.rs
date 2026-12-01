use crate::github::canonical_repo_url;
use serde::Serialize;
use std::{path::Path, process::Stdio, time::Duration};
use tokio::{process::Command, time::timeout};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct GitStatus {
    branch: Option<String>,
    last_commit: Option<String>,
    changes: Option<Changes>,
    remote: Option<String>,
}

#[derive(Serialize)]
struct Changes {
    tracked: usize,
    untracked: usize,
}

enum GitFailure {
    Missing,
    Unavailable,
}

async fn git(root: &Path, args: &[&str]) -> Result<Option<String>, GitFailure> {
    git_from("git", root, args).await
}

async fn git_from(
    program: impl AsRef<std::ffi::OsStr>,
    root: &Path,
    args: &[&str],
) -> Result<Option<String>, GitFailure> {
    let mut command = Command::new(program);
    command
        .arg("-C")
        .arg(root)
        .args([
            "--no-optional-locks",
            "--no-pager",
            "-c",
            "core.fsmonitor=false",
            "-c",
            "core.untrackedCache=false",
        ])
        .args(args)
        .env("GIT_CONFIG_NOSYSTEM", "1")
        .env("GIT_CONFIG_GLOBAL", "/dev/null")
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .kill_on_drop(true);
    // Honor the selected worktree even when the desktop was launched from a customized shell.
    for (name, _) in std::env::vars_os() {
        if name.to_string_lossy().starts_with("GIT_")
            && name != "GIT_CONFIG_NOSYSTEM"
            && name != "GIT_CONFIG_GLOBAL"
        {
            command.env_remove(name);
        }
    }
    let output = timeout(Duration::from_secs(5), command.output())
        .await
        .map_err(|_| GitFailure::Unavailable)?
        .map_err(|error| {
            if error.kind() == std::io::ErrorKind::NotFound {
                GitFailure::Missing
            } else {
                GitFailure::Unavailable
            }
        })?;
    Ok(output
        .status
        .success()
        .then(|| String::from_utf8_lossy(&output.stdout).into_owned()))
}

async fn repository(root: &Path) -> Result<bool, GitFailure> {
    // A worktree/submodule can have a .git file, but a parent repository is unrelated.
    if !root.join(".git").exists() {
        return Ok(false);
    }
    Ok(git(root, &["rev-parse", "--show-prefix"])
        .await?
        .is_some_and(|prefix| prefix.trim().is_empty()))
}

fn clean_remote(value: &str) -> Option<String> {
    let value = value.trim();
    if let Ok(url) = canonical_repo_url(value) {
        return Some(url);
    }
    if let Ok(mut url) = reqwest::Url::parse(value) {
        if !matches!(url.scheme(), "http" | "https" | "ssh" | "git") || url.host_str().is_none() {
            return None;
        }
        let _ = url.set_password(None);
        if url.scheme() != "ssh" || url.username() != "git" {
            let _ = url.set_username("");
        }
        url.set_query(None);
        url.set_fragment(None);
        return Some(url.to_string());
    }
    // Restrict SCP-like output to a hostname and path, without printing arbitrary remote helpers.
    let (host, path) = value.split_once(':')?;
    let host = host.rsplit('@').next()?;
    if host.is_empty()
        || path.is_empty()
        || !host
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b".-".contains(&b))
        || !path
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"-_/.".contains(&b))
    {
        return None;
    }
    Some(format!("{host}:{path}"))
}

async fn remotes(root: &Path) -> Vec<(String, String)> {
    let output = git(
        root,
        &[
            "config",
            "--local",
            "--no-includes",
            "--get-regexp",
            "^remote\\..*\\.url$",
        ],
    )
    .await
    .ok()
    .flatten()
    .unwrap_or_default();
    output
        .lines()
        .filter_map(|line| {
            let (key, raw) = line.split_once(' ')?;
            let remote = clean_remote(raw)?;
            Some((key.to_owned(), remote))
        })
        .collect()
}

pub(crate) async fn github_remote(root: &Path) -> Option<String> {
    if !repository(root).await.ok()? {
        return None;
    }
    let urls = remotes(root).await;
    if let Some((_, url)) = urls
        .iter()
        .find(|(key, url)| key == "remote.origin.url" && canonical_repo_url(url).is_ok())
    {
        return Some(url.clone());
    }
    let mut github = urls
        .iter()
        .filter_map(|(_, url)| canonical_repo_url(url).ok())
        .collect::<Vec<_>>();
    github.sort_unstable();
    github.dedup();
    if github.len() == 1 {
        github.pop()
    } else {
        None
    }
}

pub(crate) async fn status(root: &Path) -> Result<Option<GitStatus>, String> {
    match repository(root).await {
        Ok(false) => return Ok(None),
        Err(GitFailure::Missing) => return Err("O Git está indisponível no PATH.".into()),
        Err(GitFailure::Unavailable) => {
            return Err("Não foi possível consultar o repositório Git.".into());
        }
        Ok(true) => {}
    }
    let branch = git(root, &["symbolic-ref", "--short", "-q", "HEAD"])
        .await
        .ok()
        .flatten()
        .map(|branch| branch.trim_end().to_owned())
        .or_else(|| Some("HEAD destacado".into()));
    let last_commit = git(
        root,
        &["log", "-1", "--no-show-signature", "--format=%h · %s"],
    )
    .await
    .ok()
    .flatten()
    .map(|commit| commit.trim_end().to_owned());
    // Status can invoke a repository's custom clean filters. Skip this operation when configured.
    let changes = if matches!(
        git(root, &["config", "--get-regexp", "^filter\\."]).await,
        Ok(None)
    ) {
        git(
            root,
            &[
                "status",
                "--porcelain=v1",
                "-z",
                "--no-renames",
                "--untracked-files=normal",
                "--ignore-submodules=all",
            ],
        )
        .await
        .ok()
        .flatten()
        .map(|result| {
            let changes = result
                .split('\0')
                .filter(|entry| !entry.is_empty())
                .collect::<Vec<_>>();
            let untracked = changes
                .iter()
                .filter(|entry| entry.starts_with("?? "))
                .count();
            Changes {
                tracked: changes.len() - untracked,
                untracked,
            }
        })
    } else {
        None
    };
    let urls = remotes(root).await;
    let remote = urls
        .iter()
        .find(|(key, _)| key == "remote.origin.url")
        .or_else(|| urls.first())
        .map(|(_, url)| url.clone());
    Ok(Some(GitStatus {
        branch,
        last_commit,
        changes,
        remote,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn reads_real_worktree_and_remote_without_changing_files_or_index() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path();
        assert!(status(root).await.unwrap().is_none());
        let setup = |args: &[&str]| {
            let output = std::process::Command::new("git")
                .arg("-C")
                .arg(root)
                .args(args)
                .output()
                .unwrap();
            assert!(output.status.success());
        };
        setup(&["init", "-b", "trabalho"]);
        let tracked = root.join("README.md");
        std::fs::write(&tracked, "primeiro").unwrap();
        setup(&["add", "--", "README.md"]);
        setup(&[
            "-c",
            "user.name=Teste",
            "-c",
            "user.email=teste@example.invalid",
            "-c",
            "commit.gpgsign=false",
            "commit",
            "-m",
            "Amostra",
        ]);
        setup(&[
            "remote",
            "add",
            "origin",
            "git@github.com:sample/projeto.git",
        ]);
        std::fs::write(&tracked, "alterado").unwrap();
        std::fs::write(root.join("novo.txt"), "novo").unwrap();

        let index = root.join(".git/index");
        let before = std::fs::read(&index).unwrap();
        let metadata = std::fs::metadata(&index).unwrap().modified().unwrap();
        assert_eq!(
            github_remote(root).await.as_deref(),
            Some("https://github.com/sample/projeto")
        );
        let details = status(root).await.unwrap().unwrap();
        assert_eq!(details.branch.as_deref(), Some("trabalho"));
        assert!(details.last_commit.unwrap().ends_with("Amostra"));
        assert_eq!(details.changes.as_ref().unwrap().tracked, 1);
        assert_eq!(details.changes.unwrap().untracked, 1);
        assert_eq!(
            details.remote.as_deref(),
            Some("https://github.com/sample/projeto")
        );
        assert_eq!(std::fs::read(&index).unwrap(), before);
        assert_eq!(
            std::fs::metadata(&index).unwrap().modified().unwrap(),
            metadata
        );
        assert_eq!(std::fs::read_to_string(tracked).unwrap(), "alterado");
    }

    #[test]
    fn cleans_remotes_before_returning_them_to_the_ui() {
        assert_eq!(
            clean_remote("https://login:placeholder@git.example/project?query=123#note").as_deref(),
            Some("https://git.example/project")
        );
        assert!(clean_remote("ext::ignored").is_none());
    }

    #[tokio::test]
    async fn reports_missing_git_without_invoking_other_commands() {
        let temp = tempfile::tempdir().unwrap();
        let result = git_from(temp.path().join("git-ausente"), temp.path(), &["status"]).await;
        assert!(matches!(result, Err(GitFailure::Missing)));
    }
}
