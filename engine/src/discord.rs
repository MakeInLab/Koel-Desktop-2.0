//! Optional Discord Desktop IPC. Only the worker touches the socket.
use crate::audio::Progress;
use discord_rich_presence::{
    activity::{Activity, ActivityType, Timestamps},
    DiscordIpc, DiscordIpcClient,
};
use serde::Deserialize;
use std::{
    sync::{
        mpsc::{self, RecvTimeoutError, SyncSender},
        Arc, Mutex,
    },
    thread,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

const APP_ID: &str = "1567174355656638625";
const RETRY: Duration = Duration::from_secs(15);
const REFRESH: Duration = Duration::from_secs(30);

#[derive(Deserialize)]
pub struct Metadata {
    title: String,
    artist: String,
    album: String,
    duration: f64,
}

fn label(value: &str, fallback: &str) -> String {
    let clean = value.split_whitespace().collect::<Vec<_>>().join(" ");
    let lower = clean.to_lowercase();
    if clean.is_empty()
        || ["://", "api_token=", "signature=", "bearer "]
            .iter()
            .any(|s| lower.contains(s))
    {
        return fallback.into();
    }
    let mut end = clean.len().min(120);
    while !clean.is_char_boundary(end) {
        end -= 1
    }
    clean[..end].to_owned()
}

#[derive(Clone, Debug, PartialEq)]
struct Track {
    id: u64,
    title: String,
    state: String,
    duration: f64,
    position: f64,
    playing: bool,
}
impl Track {
    fn new(id: u64, m: Metadata) -> Self {
        let artist = label(&m.artist, "Artiste inconnu");
        let album = label(&m.album, "Album inconnu");
        Self {
            id,
            title: label(&m.title, "Musique"),
            state: label(&format!("{artist} · {album}"), "Musique"),
            duration: m.duration,
            position: 0.,
            playing: false,
        }
    }
    fn activity(&self, now: i64) -> Activity<'_> {
        let mut a = Activity::new()
            .activity_type(ActivityType::Listening)
            .details(self.title.as_str())
            .state(self.state.as_str());
        if self.duration.is_finite()
            && self.duration > 0.
            && self.duration <= 86400.
            && self.position.is_finite()
        {
            let start = now - self.position.clamp(0., self.duration).floor() as i64;
            a = a.timestamps(
                Timestamps::new()
                    .start(start)
                    .end(start + self.duration.ceil() as i64),
            );
        }
        a
    }
    fn needs_update(&self, last: &Self, elapsed: Duration) -> bool {
        self.id != last.id
            || self.duration != last.duration
            || self.title != last.title
            || self.state != last.state
            || (self.position - last.position - elapsed.as_secs_f64()).abs() > 2.
            || elapsed >= REFRESH
    }
}

#[derive(Default)]
struct State {
    enabled: bool,
    track: Option<Track>,
    published: bool,
}
impl State {
    fn current(&self) -> Option<&Track> {
        self.track.as_ref().filter(|t| self.enabled && t.playing)
    }
    fn status(&self) -> &'static str {
        if !self.enabled {
            "disabled"
        } else if self.current().is_none() {
            "idle"
        } else if self.published {
            "active"
        } else {
            "waiting"
        }
    }
    fn progress(&mut self, p: &Progress) {
        if let Some(t) = self.track.as_mut().filter(|t| t.id == p.id) {
            t.playing = p.state == "playing";
            if !t.playing {
                self.published = false
            }
            if p.duration > 0. {
                t.duration = p.duration;
            }
            t.position = p.position;
        }
    }
}

#[derive(Clone)]
pub struct Presence {
    state: Arc<Mutex<State>>,
    wake: SyncSender<()>,
}
impl Presence {
    pub fn spawn() -> Self {
        let (wake, rx) = mpsc::sync_channel(1);
        let state = Arc::new(Mutex::new(State::default()));
        let shared = state.clone();
        thread::spawn(move || {
            let mut worker = Worker::default();
            loop {
                match rx.recv_timeout(Duration::from_secs(1)) {
                    Err(RecvTimeoutError::Disconnected) => break,
                    Err(RecvTimeoutError::Timeout) | Ok(()) => worker.tick(&shared, Instant::now()),
                }
            }
            worker.clear();
        });
        Self { state, wake }
    }
    pub fn configure(&self, enabled: Option<bool>) -> &'static str {
        let mut s = self.state.lock().unwrap();
        if let Some(value) = enabled {
            s.enabled = value;
            if !value {
                s.published = false
            }
            let _ = self.wake.try_send(());
        }
        s.status()
    }
    pub fn start(&self, id: u64, metadata: Option<Metadata>) {
        let mut s = self.state.lock().unwrap();
        s.track = metadata.map(|m| Track::new(id, m));
        s.published = false;
        let _ = self.wake.try_send(());
    }
    pub fn stop(&self) {
        self.start(0, None)
    }
    pub fn progress(&self, p: &Progress) {
        let mut s = self.state.lock().unwrap();
        let was_playing = s.current().is_some();
        s.progress(p);
        if was_playing != s.current().is_some() {
            let _ = self.wake.try_send(());
        }
    }
}

trait Client: Sized {
    fn connect() -> Option<Self>;
    fn publish(&mut self, track: &Track) -> bool;
    fn clear(&mut self);
}
impl Client for DiscordIpcClient {
    fn connect() -> Option<Self> {
        let mut ipc = DiscordIpcClient::new(APP_ID);
        DiscordIpc::connect(&mut ipc).ok()?;
        Some(ipc)
    }
    fn publish(&mut self, track: &Track) -> bool {
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs() as i64;
        if self.set_activity(track.activity(now)).is_err() {
            return false;
        }
        matches!(self.recv(), Ok((1, reply)) if reply["cmd"]=="SET_ACTIVITY" && reply["evt"]!="ERROR")
    }
    fn clear(&mut self) {
        let _ = self.clear_activity();
        let _ = self.close();
    }
}

struct Worker<C = DiscordIpcClient> {
    client: Option<C>,
    sent: Option<(Track, Instant)>,
    retry: Option<Instant>,
}
impl Default for Worker<DiscordIpcClient> {
    fn default() -> Self {
        Self {
            client: None,
            sent: None,
            retry: None,
        }
    }
}
impl<C: Client> Worker<C> {
    fn clear(&mut self) {
        if let Some(mut c) = self.client.take() {
            c.clear()
        }
        self.sent = None;
        self.retry = None;
    }
    fn tick(&mut self, state: &Mutex<State>, now: Instant) {
        let current = state.lock().unwrap().current().cloned();
        let Some(track) = current else {
            self.clear();
            return;
        };
        if self.retry.is_some_and(|until| now < until) {
            return;
        }
        if let Some((last, at)) = &self.sent {
            if !track.needs_update(last, now.duration_since(*at)) {
                return;
            }
        }
        if self.client.is_none() {
            self.client = C::connect()
        }
        // A handshake can take time. Check consent and the latest song again.
        let current = state.lock().unwrap().current().cloned();
        let Some(track) = current else {
            self.clear();
            return;
        };
        let published = self.client.as_mut().is_some_and(|c| c.publish(&track));
        {
            let mut s = state.lock().unwrap();
            s.published = published && s.current().is_some_and(|t| t.id == track.id);
        }
        if published {
            self.sent = Some((track, now));
            self.retry = None;
        } else {
            self.clear();
            self.retry = Some(now + RETRY);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::cell::RefCell;

    fn track() -> Track {
        let mut t = Track::new(
            1,
            Metadata {
                title: "Lumière".into(),
                artist: "Alba".into(),
                album: "Hiver".into(),
                duration: 180.,
            },
        );
        t.playing = true;
        t.position = 45.;
        t
    }

    #[test]
    fn listening_activity_only_contains_music_and_time() {
        let payload = serde_json::to_value(track().activity(1000)).unwrap();
        assert_eq!(
            payload,
            json!({
                "type":2, "details":"Lumière", "state":"Alba · Hiver",
                "timestamps":{"start":955,"end":1135}
            })
        );
        let mut t = track();
        t.duration = 0.;
        assert!(serde_json::to_value(t.activity(1000))
            .unwrap()
            .get("timestamps")
            .is_none());
        assert_eq!(
            label("https://server/play?signature=secret", "Musique"),
            "Musique"
        );
        assert!(label(&"🎵".repeat(100), "").len() <= 120);
    }

    thread_local! {
        static EVENTS: RefCell<Vec<&'static str>> = const { RefCell::new(Vec::new()) };
    }
    fn event(name: &'static str) {
        EVENTS.with(|log| log.borrow_mut().push(name))
    }
    fn events() -> Vec<&'static str> {
        EVENTS.with(|log| log.take())
    }
    struct Fake;
    impl Client for Fake {
        fn connect() -> Option<Self> {
            event("connect");
            Some(Self)
        }
        fn publish(&mut self, track: &Track) -> bool {
            event("publish");
            track.title != "unavailable"
        }
        fn clear(&mut self) {
            event("clear")
        }
    }
    fn worker() -> Worker<Fake> {
        Worker {
            client: None,
            sent: None,
            retry: None,
        }
    }
    #[test]
    fn consent_pause_seek_resume_and_disconnect() {
        let mut w = worker();
        let data = Mutex::new(State {
            track: Some(track()),
            ..State::default()
        });
        let now = Instant::now();
        w.tick(&data, now);
        assert!(events().is_empty());
        data.lock().unwrap().enabled = true;
        w.tick(&data, now);
        assert_eq!(events(), ["connect", "publish"]);
        assert_eq!(data.lock().unwrap().status(), "active");
        let progress = |id, state, position| {
            data.lock().unwrap().progress(&Progress {
                id,
                state,
                position,
                duration: 180.,
                listened: 0.,
                error: None,
            })
        };
        progress(1, "playing", 46.);
        progress(2, "ended", 180.);
        w.tick(&data, now + Duration::from_secs(1));
        assert!(events().is_empty());
        progress(1, "playing", 90.);
        w.tick(&data, now + Duration::from_secs(2));
        assert_eq!(events(), ["publish"]);
        progress(1, "paused", 91.);
        w.tick(&data, now + Duration::from_secs(3));
        assert_eq!(events(), ["clear"]);
        progress(1, "playing", 92.);
        w.tick(&data, now + Duration::from_secs(4));
        assert_eq!(events(), ["connect", "publish"]);
        data.lock().unwrap().enabled = false;
        w.tick(&data, now + Duration::from_secs(5));
        assert_eq!(events(), ["clear"]);
    }
    #[test]
    fn retries_latest_track_after_discord_error() {
        let mut w = worker();
        let mut song = track();
        song.title = "unavailable".into();
        let data = Mutex::new(State {
            track: Some(song),
            enabled: true,
            published: false,
        });
        let now = Instant::now();
        w.tick(&data, now);
        assert_eq!(events(), ["connect", "publish", "clear"]);
        assert_eq!(data.lock().unwrap().status(), "waiting");
        data.lock().unwrap().track = Some(track());
        w.tick(&data, now + Duration::from_secs(14));
        assert!(events().is_empty());
        w.tick(&data, now + RETRY);
        assert_eq!(events(), ["connect", "publish"]);
        assert_eq!(data.lock().unwrap().status(), "active");
        data.lock().unwrap().track = None;
        w.tick(&data, now + RETRY);
        assert_eq!(events(), ["clear"]);
    }
}
