use super::*;
use serde_json::{Value, json};
use std::{
    io::{BufRead, BufReader, Read, Write},
    net::TcpListener,
    thread,
};

struct Reply {
    target: &'static str,
    authenticated: bool,
    status: u16,
    headers: &'static str,
    body: Value,
    request_contains: &'static str,
}

fn endpoint(target: &'static str, authenticated: bool, status: u16, body: Value) -> Reply {
    Reply {
        target,
        authenticated,
        status,
        headers: "",
        body,
        request_contains: "",
    }
}

fn server(replies: Vec<Reply>) -> (Api, thread::JoinHandle<()>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let origin = format!("http://{}", listener.local_addr().unwrap());
    let thread = thread::spawn(move || {
        for reply in replies {
            let (mut stream, _) = listener.accept().unwrap();
            stream
                .set_read_timeout(Some(Duration::from_secs(3)))
                .unwrap();
            let mut request = BufReader::new(&mut stream);
            let mut line = String::new();
            request.read_line(&mut line).unwrap();
            assert_eq!(line.split_whitespace().nth(1), Some(reply.target));
            let mut has_authorization = false;
            let mut length = 0;
            loop {
                line.clear();
                request.read_line(&mut line).unwrap();
                let line = line.trim();
                if line.is_empty() {
                    break;
                }
                let lower = line.to_ascii_lowercase();
                if lower.starts_with("authorization: bearer ") {
                    has_authorization = true;
                }
                if let Some(size) = lower.strip_prefix("content-length:") {
                    length = size.trim().parse().unwrap();
                }
            }
            assert_eq!(has_authorization, reply.authenticated);
            let mut body = vec![0; length];
            request.read_exact(&mut body).unwrap();
            assert!(String::from_utf8_lossy(&body).contains(reply.request_contains));
            let body = reply.body.to_string();
            write!(stream, "HTTP/1.1 {} Test\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n{}\r\n{}",
                reply.status, body.len(), reply.headers, body).unwrap();
        }
    });
    (Api::with_test_origin(origin), thread)
}

#[test]
fn validates_github_https_and_ssh_and_rejects_different_origins_and_ambiguous_paths() {
    for url in [
        "https://github.com/owner/repo.git",
        "https://github.com/owner/repo/",
        "git@github.com:owner/repo.git",
        "ssh://git@github.com/owner/repo.git",
    ] {
        assert_eq!(
            canonical_repo_url(url).unwrap(),
            "https://github.com/owner/repo"
        );
    }
    for url in [
        "https://github.example/owner/repo",
        "https://user:password@github.com/owner/repo",
        "https://github.com:80/owner/repo",
        "https://github.com/owner/repo/issues",
        "https://github.com/bad/../owner/repo",
        "https://github.com/bad/%2e%2e/owner/repo",
        "https:github.com/owner/repo",
        "https://github.com/owner/repo?secret=example",
        "https://github.com/owner/%2Fetc",
        "git@another-host:owner/repo",
    ] {
        assert!(canonical_repo_url(url).is_err());
    }
}

#[tokio::test]
async fn github_device_flow_rotates_credentials_and_disconnects_the_test_vault() {
    let access = "fixture".repeat(3);
    let refresh = "renew".repeat(3);
    let (api, mock) = server(vec![
        Reply {
            request_contains: "scope=offline_access",
            ..endpoint(
                "/login/device/code",
                false,
                200,
                json!({
                    "device_code":"internal-fixture", "user_code":"TEST-ONLY", "verification_uri":"https://github.com/login/device",
                    "expires_in":600,"interval":2
                }),
            )
        },
        endpoint(
            "/login/oauth/access_token",
            false,
            200,
            json!({"error":"authorization_pending"}),
        ),
        endpoint(
            "/login/oauth/access_token",
            false,
            200,
            json!({"error":"slow_down","interval":7}),
        ),
        endpoint(
            "/login/oauth/access_token",
            false,
            200,
            json!({
                "access_token":access, "refresh_token":refresh, "expires_in":28800
            }),
        ),
        endpoint(
            "/user",
            true,
            200,
            json!({"login":"conta-teste","created_at":"2017-01-01T00:00:00Z"}),
        ),
        Reply {
            request_contains: "grant_type=refresh_token",
            ..endpoint(
                "/login/oauth/access_token",
                false,
                200,
                json!({"access_token":"rotated-fixture","refresh_token":"rotated-refresh","expires_in":28800}),
            )
        },
    ]);
    let github = Github {
        api,
        vault: Vault::in_memory(),
        auth: Mutex::default(),
    };
    assert!(github.start("inválido").await.is_err());
    let displayed = serde_json::to_value(github.start("Iv1.example").await.unwrap()).unwrap();
    assert_eq!(displayed["userCode"], "TEST-ONLY");
    assert!(!displayed.to_string().contains("internal-fixture"));
    assert!(matches!(
        github.poll().await.unwrap(),
        PollResult::Pending { .. }
    ));
    for expected in [2, 7] {
        github.auth.lock().await.attempt.as_mut().unwrap().next_poll = Instant::now();
        assert!(
            matches!(github.poll().await.unwrap(), PollResult::Pending { retry_after } if retry_after == expected)
        );
    }
    github.auth.lock().await.attempt.as_mut().unwrap().next_poll = Instant::now();
    let result = serde_json::to_value(github.poll().await.unwrap()).unwrap();
    assert_eq!(result["connection"]["user"]["login"], "conta-teste");
    assert!(!result.to_string().contains(&access));
    assert!(!result.to_string().contains(&refresh));
    let stored = github.vault.load().await.unwrap().unwrap();
    assert!(stored.access_token == access);
    github
        .auth
        .lock()
        .await
        .credential
        .as_mut()
        .unwrap()
        .expires_at = Some(0);
    assert!(github.token(false).await.unwrap().as_deref() == Some("rotated-fixture"));
    assert!(github.disconnect().await.unwrap().user.is_none());
    assert!(github.vault.load().await.unwrap().is_none());
    mock.join().unwrap();
}

#[tokio::test]
async fn imports_only_accessible_repository_metadata_and_reports_http_offline_and_limit_states() {
    let repo = RepoRef::parse("https://github.com/owner/repo").unwrap();
    let (api, mock) = server(vec![
        endpoint(
            "/repos/owner/repo",
            false,
            404,
            json!({"message":"not found"}),
        ),
        endpoint(
            "/repos/owner/repo",
            true,
            200,
            json!({
                "html_url":"https://github.com/owner/repo", "name":"repo", "description":"Descrição da API",
                "language":"Rust","topics":["projetos"],"private":true,"visibility":"private",
                "updated_at":"2025-01-01T00:00:00Z"
            }),
        ),
        endpoint(
            "/repos/owner/repo/languages",
            true,
            200,
            json!({"JavaScript": 4, "Rust": 10}),
        ),
        endpoint(
            "/user",
            true,
            401,
            json!({"message":"credential redacted by J"}),
        ),
        Reply {
            headers: "Retry-After: 12\r\n",
            ..endpoint("/repos/owner/repo", false, 403, json!({}))
        },
        endpoint("/repos/owner/repo", false, 503, json!({})),
    ]);
    assert!(
        api.repository(repo.clone(), None)
            .await
            .unwrap_err()
            .contains("privado")
    );
    let returned =
        serde_json::to_value(api.repository(repo.clone(), Some("fixture")).await.unwrap()).unwrap();
    assert_eq!(returned["languages"], json!(["Rust", "JavaScript"]));
    assert_eq!(returned["visibility"], "private");
    assert_eq!(returned["topics"], json!(["projetos"]));
    let invalid = api.user("fixture").await.err().unwrap();
    assert!(invalid.contains("inválida"));
    assert!(!invalid.contains("credential redacted"));
    assert!(
        api.repository(repo.clone(), None)
            .await
            .unwrap_err()
            .contains("12 s")
    );
    assert!(
        api.repository(repo.clone(), None)
            .await
            .unwrap_err()
            .contains("indisponível")
    );
    mock.join().unwrap();
    assert!(
        api.repository(repo, None)
            .await
            .unwrap_err()
            .contains("internet")
    );
}

#[tokio::test]
async fn preserves_only_github_calendar_days_levels_and_totals_by_year() {
    let (api, mock) = server(vec![
        Reply {
            request_contains: "2024-01-01",
            ..endpoint(
                "/graphql",
                true,
                200,
                json!({
                    "data":{"viewer":{"login":"user-test","contributionsCollection":{"contributionCalendar":{
                        "totalContributions":8,"weeks":[{"contributionDays":[
                            {"date":"2024-01-01","weekday":1,"contributionLevel":"NONE","contributionCount":0},
                            {"date":"2024-01-04","weekday":4,"contributionLevel":"THIRD_QUARTILE","contributionCount":8}
                        ]},{"contributionDays":[]}]
                    }}}}
                }),
            )
        },
        Reply {
            request_contains: "2025-12-31",
            ..endpoint(
                "/graphql",
                true,
                200,
                json!({
                    "data":{"viewer":{"login":"user-test","contributionsCollection":{"contributionCalendar":{
                      "totalContributions":0,"weeks":[]
                    }}}}
                }),
            )
        },
        Reply {
            headers: "x-ratelimit-remaining: 0\r\n",
            ..endpoint(
                "/graphql",
                true,
                200,
                json!({"errors":[{"type":"RATE_LIMITED","message":"sensitive echoed part"}]}),
            )
        },
    ]);
    let (login, graph) = api.calendar("fixture", 2024).await.unwrap();
    assert_eq!(login, "user-test");
    let graph = serde_json::to_value(graph).unwrap();
    assert_eq!(graph["totalContributions"], 8);
    let days = graph["weeks"][0]["contributionDays"].as_array().unwrap();
    assert_eq!(days.len(), 2);
    assert_eq!(days[0]["contributionCount"], 0);
    assert_eq!(days[1]["date"], "2024-01-04");
    assert_eq!(days[1]["contributionLevel"], "THIRD_QUARTILE");
    assert!(
        api.calendar("fixture", 2025)
            .await
            .unwrap()
            .1
            .weeks
            .is_empty()
    );
    let error = api.calendar("fixture", 2025).await.err().unwrap();
    assert!(error.contains("Limite"));
    assert!(!error.contains("sensitive echoed part"));
    mock.join().unwrap();
}

#[tokio::test]
#[ignore = "requer acesso público a api.github.com"]
async fn reads_a_public_repository_from_the_real_github_rest_api() {
    let parsed = RepoRef::parse("https://github.com/octocat/Hello-World").unwrap();
    let repository = Api::default().repository(parsed, None).await.unwrap();
    assert_eq!(repository.full_name.to_lowercase(), "octocat/hello-world");
    assert!(repository.fetched_at > 0);
}
