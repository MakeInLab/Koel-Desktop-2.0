use crate::{Result, Session};
use rodio::{Decoder, OutputStreamBuilder, Sink, Source};
use serde::Serialize;
use std::{
    io::{self, Read, Seek, SeekFrom},
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc::{self, Receiver, RecvTimeoutError, Sender},
        Arc, Condvar, Mutex,
    },
    thread,
    time::Duration,
};

const LIMIT: usize = 128 * 1024 * 1024;
#[derive(Default)]
struct Buffer {
    bytes: Vec<u8>,
    complete: bool,
    failed: bool,
}
#[derive(Default)]
struct Shared {
    buffer: Mutex<Buffer>,
    ready: Condvar,
    cancel: AtomicBool,
}
impl Shared {
    fn stopped(&self) -> bool {
        self.cancel.load(Ordering::Acquire)
    }
    fn stop(&self) {
        self.cancel.store(true, Ordering::Release);
        self.ready.notify_all()
    }
    fn receive(&self, mut input: impl Read, size: Option<u64>) {
        let mut block = [0; 32768];
        while !self.stopped() {
            let result = input.read(&mut block);
            let mut b = self.buffer.lock().unwrap();
            if self.stopped() {
                return;
            }
            match result {
                Ok(0) => {
                    b.complete = true;
                    b.failed = size.is_some_and(|s| s != b.bytes.len() as u64)
                }
                Ok(n) if b.bytes.len() + n <= LIMIT => b.bytes.extend_from_slice(&block[..n]),
                _ => b.failed = true,
            }
            self.ready.notify_all();
            if b.complete || b.failed {
                return;
            }
        }
    }
}
// A single compressed track in memory. Forward seeks wait for data, never for a new URL.
struct Stream {
    data: Arc<Shared>,
    pos: u64,
    size: Option<u64>,
}
impl Read for Stream {
    fn read(&mut self, out: &mut [u8]) -> io::Result<usize> {
        let mut b = self.data.buffer.lock().unwrap();
        while self.pos >= b.bytes.len() as u64 && !b.complete && !b.failed && !self.data.stopped() {
            b = self
                .data
                .ready
                .wait_timeout(b, Duration::from_millis(100))
                .unwrap()
                .0;
        }
        if self.data.stopped() || b.failed || self.pos >= b.bytes.len() as u64 {
            return Ok(0);
        }
        let n = out.len().min(b.bytes.len() - self.pos as usize);
        out[..n].copy_from_slice(&b.bytes[self.pos as usize..][..n]);
        self.pos += n as u64;
        Ok(n)
    }
}
impl Seek for Stream {
    fn seek(&mut self, from: SeekFrom) -> io::Result<u64> {
        let pos = match from {
            SeekFrom::Start(n) => Some(n),
            SeekFrom::End(n) => self.size.and_then(|s| s.checked_add_signed(n)),
            SeekFrom::Current(n) => self.pos.checked_add_signed(n),
        };
        self.pos = pos
            .filter(|&n| n <= self.size.unwrap_or(LIMIT as u64))
            .ok_or_else(|| io::Error::other("Position indisponible"))?;
        Ok(self.pos)
    }
}

#[derive(Default)]
struct History {
    last: u64,
    ranges: Vec<(u64, u64)>,
}
impl History {
    fn sample(&mut self, now: u64) -> f64 {
        if now > self.last {
            let (mut a, mut b) = (self.last, now);
            self.ranges.retain(|&(x, y)| {
                if y < a || x > b {
                    return true;
                }
                a = a.min(x);
                b = b.max(y);
                false
            });
            self.ranges.push((a, b));
        }
        self.last = now;
        self.ranges.iter().map(|(a, b)| b - a).sum::<u64>() as f64 / 1000.
    }
}

#[derive(Clone, Serialize, Debug)]
pub struct Progress {
    pub id: u64,
    pub position: f64,
    pub duration: f64,
    pub listened: f64,
    pub state: &'static str,
    pub error: Option<String>,
}
pub enum Command {
    Pause,
    Resume,
    Seek(f64),
    Volume(f32),
}
struct Track {
    id: u64,
    data: Arc<Shared>,
    tx: Sender<Command>,
}
impl Drop for Track {
    fn drop(&mut self) {
        self.data.stop()
    }
}
#[derive(Default)]
pub struct Player {
    current: Option<Track>,
}
impl Player {
    pub fn stop(&mut self) {
        self.current = None
    }
    pub fn control(&mut self, id: u64, command: Command) {
        if let Some(t) = &self.current {
            if t.id == id {
                let _ = t.tx.send(command);
            }
        }
    }
    pub fn start(
        &mut self,
        id: u64,
        session: Arc<Session>,
        song: String,
        volume: f32,
        emit: impl Fn(Progress) + Send + 'static,
    ) {
        self.stop();
        let (tx, rx) = mpsc::channel();
        let data = Arc::new(Shared::default());
        self.current = Some(Track {
            id,
            data: data.clone(),
            tx,
        });
        thread::spawn(move || {
            let mut status = Progress {
                id,
                position: 0.,
                duration: 0.,
                listened: 0.,
                state: "loading",
                error: None,
            };
            let result = session.stream(&song).and_then(|r| {
                let size = r.content_length();
                run(r, size, &data, rx, volume, &mut status, &emit)
            });
            if !data.stopped() {
                if let Err(e) = result {
                    status.state = "error";
                    status.error = Some(e);
                    emit(status)
                }
            }
            data.stop();
            // Release the compressed track even if it is the last in the queue.
            data.buffer.lock().unwrap().bytes = Vec::new();
        });
    }
}
fn run(
    input: impl Read + Send + 'static,
    size: Option<u64>,
    data: &Arc<Shared>,
    rx: Receiver<Command>,
    volume: f32,
    status: &mut Progress,
    emit: impl Fn(Progress),
) -> Result<()> {
    if data.stopped() {
        return Ok(());
    }
    if size.is_some_and(|n| n > LIMIT as u64) {
        return Err("Ce morceau dépasse 128 Mio.".into());
    }
    let writer = data.clone();
    thread::spawn(move || writer.receive(input, size));
    let mut builder = Decoder::builder().with_data(Stream {
        data: data.clone(),
        pos: 0,
        size,
    });
    if let Some(n) = size {
        builder = builder.with_byte_len(n)
    }
    let decoder = builder
        .build()
        .map_err(|_| "Format non pris en charge ou flux illisible.")?;
    if data.stopped() {
        return Ok(());
    }
    status.duration = decoder
        .total_duration()
        .map(|t| t.as_secs_f64())
        .unwrap_or_default();
    let mut output = OutputStreamBuilder::open_default_stream()
        .map_err(|_| "Aucune sortie audio disponible.")?;
    output.log_on_drop(false);
    let sink = Sink::connect_new(output.mixer());
    sink.set_volume(volume.clamp(0., 1.));
    sink.append(decoder);
    let mut history = History::default();
    while !data.stopped() {
        if data.buffer.lock().unwrap().failed {
            return Err("Téléchargement interrompu ou limite de 128 Mio atteinte.".into());
        }
        status.position = sink.get_pos().as_secs_f64();
        status.listened = history.sample((status.position * 1000.) as u64);
        status.state = if sink.empty() {
            "ended"
        } else if sink.is_paused() {
            "paused"
        } else {
            "playing"
        };
        emit(status.clone());
        if status.state == "ended" {
            break;
        }
        match rx.recv_timeout(Duration::from_millis(150)) {
            Ok(Command::Volume(v)) => sink.set_volume(v.clamp(0., 1.)),
            Ok(Command::Pause) => sink.pause(),
            Ok(Command::Resume) => sink.play(),
            Ok(Command::Seek(t)) if t.is_finite() && (0.0..=86400.).contains(&t) => {
                history.sample(sink.get_pos().as_millis() as u64);
                if sink.try_seek(Duration::from_secs_f64(t)).is_ok() {
                    history.last = (t * 1000.) as u64
                }
            }
            Ok(_) | Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => break,
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn intervals() {
        let mut h = History::default();
        assert_eq!(h.sample(5000), 5.);
        h.last = 80000;
        assert_eq!(h.sample(99000), 24.);
        h.last = 0;
        assert_eq!(h.sample(6000), 25.);
        assert_eq!(h.sample(6000), 25.);
    }
    #[test]
    fn truncated() {
        let data = Shared::default();
        data.receive(&b"abc"[..], Some(4));
        assert!(data.buffer.lock().unwrap().failed);
    }
    #[test]
    fn progressive() {
        let shared = Arc::new(Shared::default());
        let mut s = Stream {
            data: shared.clone(),
            pos: 0,
            size: Some(6),
        };
        s.seek(SeekFrom::End(-2)).unwrap();
        thread::spawn(move || shared.receive(&b"abcdef"[..], Some(6)));
        let mut v = Vec::new();
        s.read_to_end(&mut v).unwrap();
        assert_eq!(v, b"ef");
    }
}
