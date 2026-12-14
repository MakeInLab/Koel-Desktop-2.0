use koel_engine::{
    audio::Player,
    vault::{FileVault, Vault},
    Account,
};
use std::sync::{Arc, Mutex};

#[derive(Clone, Default)]
struct Memory(Arc<Mutex<Option<String>>>);
impl Vault for Memory {
    fn load(&self) -> koel_engine::Result<Option<String>> {
        Ok(self.0.lock().unwrap().clone())
    }
    fn save(&self, value: &str) -> koel_engine::Result<()> {
        *self.0.lock().unwrap() = Some(value.into());
        Ok(())
    }
    fn clear(&self) -> koel_engine::Result<()> {
        *self.0.lock().unwrap() = None;
        Ok(())
    }
}

use serde_json::json;
use std::{
    io::{BufRead, BufReader, Read, Write},
    net::TcpListener,
    sync::mpsc,
    thread,
    time::Duration,
};
const ID: &str = "f447b13d-2c47-4699-9794-219ef0fc90e4";
fn simulate(version: &'static str, audio: Option<Vec<u8>>) {
    let server = TcpListener::bind("127.0.0.1:0").unwrap();
    let address = format!("http://{}", server.local_addr().unwrap());
    let mut routes = vec![
        (
            "POST /api/me".to_string(),
            json!({"token":"secret123","audio-token":"limited"}),
        ),
        ("GET /api/me".into(), json!({"id":1,"email":"test@local"})),
        ("GET /api/data".into(), json!({"current_version":version})),
    ];
    if version.starts_with("10") {
        routes[0].0 = "POST /api/me/two-factor-challenge".into();
        routes.insert(
            0,
            (
                "POST /api/me".into(),
                json!({"two_factor":true,"login_token":"challenge"}),
            ),
        );
    }
    // A restart authenticates with the stored token, without a password or another OTP.
    routes.extend_from_within(routes.len() - 2..);
    if audio.is_some() {
        if version.starts_with("10") {
            routes.push((
                format!("GET /api/songs/{ID}/play-url"),
                json!({"url":"/play/signed"}),
            ));
            routes.push(("GET /play/signed".into(), json!(null)));
        } else {
            routes.push((format!("GET /play/{ID}?api_token=limited"), json!(null)));
        }
    }
    routes.push(("POST /api/interaction/play".into(), json!({})));
    let play = audio.is_some();
    let server = thread::spawn(move || {
        for (path, reply) in routes {
            let (mut socket, _) = server.accept().unwrap();
            let mut reader = BufReader::new(&socket);
            let mut header = String::new();
            while !header.ends_with("\r\n\r\n") {
                assert!(reader.read_line(&mut header).unwrap() > 0)
            }
            assert!(header.starts_with(&format!("{path} HTTP")));
            assert_eq!(
                header
                    .to_lowercase()
                    .contains("authorization: bearer secret123"),
                !path.starts_with("POST /api/me") && !path.starts_with("GET /play/")
            );
            if let Some(size) = header.to_lowercase().lines().find_map(|s| {
                s.strip_prefix("content-length: ")
                    .map(|s| s.parse::<usize>().unwrap())
            }) {
                let mut payload = vec![0; size];
                reader.read_exact(&mut payload).unwrap();
                if path.ends_with("two-factor-challenge") {
                    assert_eq!(
                        serde_json::from_slice::<serde_json::Value>(&payload).unwrap(),
                        json!({"code":"123456","login_token":"challenge"})
                    );
                }
                if path.ends_with("interaction/play") {
                    assert_eq!(
                        serde_json::from_slice::<serde_json::Value>(&payload).unwrap(),
                        json!({"song":ID})
                    )
                }
            }
            let body = if reply.is_null() {
                audio.as_ref().unwrap().clone()
            } else {
                reply.to_string().into_bytes()
            };
            write!(
                socket,
                "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                body.len()
            )
            .unwrap();
            socket.write_all(&body).unwrap();
        }
    });
    let vault = Memory::default();
    let folder = tempfile::tempdir().unwrap();
    let path = folder.path().join("koel-session.enc");
    let store = || FileVault::new(folder.path().into(), vault.clone());
    let mut account = Account::with_vault(store());
    let public = account
        .login(json!({"url":address,"email":"test@local","password":"example","remember":true}))
        .unwrap();
    assert!(!public.to_string().contains("secret123"));
    if version.starts_with("10") {
        assert_eq!(public["kind"], "two-factor");
        assert!(account.active().is_err());
        assert!(vault.load().unwrap().is_none());
        let connected = account.login(json!({"code":"123456"})).unwrap();
        assert_eq!(connected["kind"], "connected");
        assert!(!connected.to_string().contains("secret123"));
    }
    drop(account);
    let ciphertext = std::fs::read(&path).unwrap();
    for text in ["test@local", "secret123", "limited", "example", "127.0.0.1"] {
        assert!(!ciphertext
            .windows(text.len())
            .any(|part| part == text.as_bytes()));
    }
    let raw = store().load().unwrap().unwrap();
    assert!(raw.contains("test@local"));
    assert!(vault.load().unwrap().unwrap().starts_with("key-v2:"));
    assert!(raw.contains("secret123") && raw.contains("limited"));
    for secret in ["example", "challenge", "123456"] {
        assert!(!raw.contains(secret))
    }
    let mut account = Account::with_vault(store());
    let restored = account.restore().unwrap();
    assert_eq!(restored["remembered"], true);
    assert!(!restored.to_string().contains("secret123"));
    let session = account.active().unwrap();
    assert!(session.catalog("../me", "GET", None).is_err());
    if play {
        let mut p = Player::default();
        let (tx, rx) = mpsc::channel();
        p.start(1, session.clone(), ID.into(), 0.05, move |s| {
            tx.send(s).unwrap()
        });
        loop {
            let progress = rx.recv_timeout(Duration::from_secs(8)).unwrap();
            assert!(progress.error.is_none(), "{progress:?}");
            if progress.state == "ended" {
                eprintln!("{version} {progress:?}");
                assert!(progress.listened > 0.4);
                break;
            }
        }
    }
    session.report(ID).unwrap();
    server.join().unwrap();
    account.logout().1.unwrap();
    assert!(!path.exists());
    assert!(vault.load().unwrap().is_none());
    assert!(Account::with_vault(store()).restore().unwrap().is_null());
}
#[test]
fn report() {
    for v in ["9.15.0", "10.0.0"] {
        simulate(v, None)
    }
}
#[test]
#[ignore = "Requires a sound device and KOEL_AUDIO_FIXTURE"]
fn output() {
    let bytes = std::fs::read(std::env::var("KOEL_AUDIO_FIXTURE").unwrap()).unwrap();
    for v in ["9.15.0", "10.0.0"] {
        simulate(v, Some(bytes.clone()))
    }
}

#[test]
fn retry_on_outage_and_forget_expired_session() {
    let vault = Memory::default();
    let server = TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}", server.local_addr().unwrap());
    vault
        .save(&json!({"base":base,"token":"test-token","audio":null}).to_string())
        .unwrap();
    let responder = thread::spawn(move || {
        for status in ["503 Unavailable", "401 Unauthorized"] {
            let (mut socket, _) = server.accept().unwrap();
            let mut reader = BufReader::new(&socket);
            let mut header = String::new();
            while !header.ends_with("\r\n\r\n") {
                assert!(reader.read_line(&mut header).unwrap() > 0)
            }
            write!(
                socket,
                "HTTP/1.1 {status}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
            )
            .unwrap();
        }
    });
    let mut account = Account::with_vault(vault.clone());
    assert!(account.restore().is_err());
    assert!(vault.load().unwrap().is_some());
    assert!(account.restore().unwrap().is_null());
    assert!(vault.load().unwrap().is_none());
    responder.join().unwrap();
}
#[test]
fn invalid_vault_record_is_removed() {
    let vault = Memory::default();
    vault.save("broken").unwrap();
    assert!(Account::with_vault(vault.clone()).restore().is_err());
    assert!(vault.load().unwrap().is_none());
}

#[test]
fn opting_out_removes_previous_session() {
    let vault = Memory::default();
    vault.save("old session").unwrap();
    let server = TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}", server.local_addr().unwrap());
    let responder = thread::spawn(move || {
        for reply in [
            json!({"token":"new-token"}),
            json!({"id":1,"email":"test@local"}),
            json!({"current_version":"10.0.0"}),
        ] {
            let (mut socket, _) = server.accept().unwrap();
            let mut reader = BufReader::new(&socket);
            let mut header = String::new();
            while !header.ends_with("\r\n\r\n") {
                assert!(reader.read_line(&mut header).unwrap() > 0)
            }
            if let Some(size) = header.to_lowercase().lines().find_map(|s| {
                s.strip_prefix("content-length: ")
                    .map(|s| s.parse::<usize>().unwrap())
            }) {
                reader.read_exact(&mut vec![0; size]).unwrap();
            }
            let body = reply.to_string();
            write!(
                socket,
                "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            )
            .unwrap();
        }
    });
    let mut account = Account::with_vault(vault.clone());
    let connected = account
        .login(json!({"url":base,"email":"test@local","password":"example","remember":false}))
        .unwrap();
    assert_eq!(connected["session"]["remembered"], false);
    assert!(account.active().is_ok());
    assert!(vault.load().unwrap().is_none());
    responder.join().unwrap();
}

#[test]
fn encrypted_file_rejects_tampering_and_wrong_key() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("koel-session.enc");
    let keys = Memory::default();
    let store = FileVault::new(dir.path().into(), keys.clone());
    store.save("first session").unwrap();
    let first = std::fs::read(&path).unwrap();
    store.save("first session").unwrap();
    let mut bytes = std::fs::read(&path).unwrap();
    assert_ne!(first, bytes);
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(
            std::fs::metadata(&path).unwrap().permissions().mode() & 0o077,
            0
        );
    }
    let other = tempfile::tempdir().unwrap();
    let wrong = Memory::default();
    FileVault::new(other.path().into(), wrong.clone())
        .save("different session")
        .unwrap();
    assert!(FileVault::new(dir.path().into(), wrong).load().is_err());
    assert_eq!(store.load().unwrap().as_deref(), Some("first session"));
    *bytes.last_mut().unwrap() ^= 1;
    std::fs::write(&path, bytes).unwrap();
    assert!(store.load().is_err());
    std::fs::write(&path, b"truncated").unwrap();
    assert!(store.load().is_err());
    store.clear().unwrap();
    store.clear().unwrap();
    assert!(store.load().unwrap().is_none());
}

#[test]
fn upgrades_previous_rust_credential() {
    let dir = tempfile::tempdir().unwrap();
    let keys = Memory::default();
    let legacy = json!({"base":"https://koel.example","token":"old-token","audio":"audio-token"});
    keys.save(&legacy.to_string()).unwrap();
    let store = FileVault::new(dir.path().into(), keys.clone());
    for _ in 0..2 {
        let session = store.load().unwrap().unwrap();
        let data: serde_json::Value = serde_json::from_str(&session).unwrap();
        assert_eq!(data["token"], "old-token");
        assert_eq!(data["audio"], "audio-token");
    }
    assert!(keys.load().unwrap().unwrap().starts_with("key-v2:"));
    assert!(dir.path().join("koel-session.enc").is_file());
}

#[test]
fn failed_migration_preserves_previous_secret() {
    let dir = tempfile::tempdir().unwrap();
    let blocked = dir.path().join("blocked");
    std::fs::write(&blocked, b"file").unwrap();
    let keys = Memory::default();
    let legacy =
        json!({"base":"https://koel.example","token":"old-token","audio":null}).to_string();
    keys.save(&legacy).unwrap();
    assert!(FileVault::new(blocked, keys.clone()).load().is_err());
    assert_eq!(keys.load().unwrap().unwrap(), legacy);
}
