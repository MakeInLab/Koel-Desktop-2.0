#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
use koel_engine::{
    audio::{Command, Player},
    discord::{Metadata, Presence},
    vault::{FileVault, SystemVault},
    Account, Result, Shared,
};
use serde_json::{json, Value};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, State};

#[tauri::command]
async fn api(
    account: State<'_, Shared>,
    player: State<'_, Mutex<Player>>,
    presence: State<'_, Presence>,
    op: String,
    args: Value,
) -> Result<Value> {
    let account = account.inner().clone();
    if op == "discord" {
        return Ok(json!(presence.configure(args["enabled"].as_bool())));
    }
    if op == "logout" {
        presence.stop();
        player.lock().unwrap().stop()
    }
    tauri::async_runtime::spawn_blocking(move || dispatch(account, &op, args))
        .await
        .map_err(|_| "Service indisponible.")?
}
fn dispatch(account: Shared, op: &str, args: Value) -> Result<Value> {
    match op {
        "login" => account.lock().unwrap().login(args),
        "restore" => account.lock().unwrap().restore(),
        "logout" => {
            let (old, cleared) = account.lock().unwrap().logout();
            if let Some(session) = old {
                session.revoke()
            }
            cleared.map_err(|_|"Déconnexion locale effectuée. Impossible de supprimer entièrement la session chiffrée. Une ancienne session peut subsister.")?;
            Ok(Value::Null)
        }
        "catalog" => {
            let session = account.lock().unwrap().active()?;
            session.catalog(
                args["path"].as_str().unwrap_or(""),
                args["method"].as_str().unwrap_or(""),
                args.get("body").cloned(),
            )
        }
        "report" => {
            let session = account.lock().unwrap().active()?;
            session.report(args["song"].as_str().unwrap_or(""))?;
            Ok(Value::Null)
        }
        "update" => {
            let release = koel_engine::latest()?;
            let version = release["tag_name"]
                .as_str()
                .unwrap_or("")
                .trim_start_matches('v');
            let latest = semver::Version::parse(version).map_err(|_| "Version invalide.")?;
            if !latest.pre.is_empty() || release["draft"] != false || release["prerelease"] != false
            {
                return Err("Version instable.".into());
            }
            let installed = semver::Version::parse(env!("CARGO_PKG_VERSION")).unwrap();
            Ok(
                json!({"latestVersion":version,"status":if installed<latest{"available"}else if installed>latest{"ahead"}else{"up-to-date"}}),
            )
        }
        "release" => open::that("https://github.com/MakeInLab/Koel-Desktop-2.0/releases/latest")
            .map(|_| Value::Null)
            .map_err(|_| "Navigateur indisponible.".into()),
        _ => Err("Commande inconnue.".into()),
    }
}
#[tauri::command]
fn playback(
    app: AppHandle,
    account: State<Shared>,
    player: State<Mutex<Player>>,
    id: u64,
    action: String,
    song: Option<String>,
    metadata: Option<Metadata>,
    value: Option<f64>,
) -> Result<()> {
    let presence = app.state::<Presence>().inner().clone();
    let mut p = player.lock().unwrap();
    let v = value.unwrap_or_default();
    match action.as_str() {
        "start" => {
            let session = account
                .try_lock()
                .map_err(|_| "Connexion en cours.")?
                .active()?;
            let song = song.ok_or("Morceau absent.")?;
            presence.start(id, metadata);
            p.start(id, session, song, v as f32, move |progress| {
                presence.progress(&progress);
                let _ = app.emit("progress", progress);
            });
        }
        "stop" => {
            presence.stop();
            p.stop()
        }
        "pause" => p.control(id, Command::Pause),
        "resume" => p.control(id, Command::Resume),
        "seek" => p.control(id, Command::Seek(v)),
        "volume" => p.control(id, Command::Volume(v as f32)),
        _ => return Err("Commande inconnue.".into()),
    }
    Ok(())
}
fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let vault = FileVault::new(app.path().app_local_data_dir()?, SystemVault);
            app.manage(Shared::new(Mutex::new(Account::with_vault(vault))));
            Ok(())
        })
        .manage(Presence::spawn())
        .manage(Mutex::new(Player::default()))
        .invoke_handler(tauri::generate_handler![api, playback])
        .run(tauri::generate_context!())
        .expect("Démarrage impossible");
}
