use crate::Result;
use keyring::{Entry, Error};

const UNAVAILABLE: &str = "Coffre système inaccessible. Déverrouillez le gestionnaire d’identifiants Windows ou le trousseau Secret Service sous Linux.";
pub trait Vault: Send {
    fn load(&self) -> Result<Option<String>>;
    fn save(&self, secret: &str) -> Result<()>;
    fn clear(&self) -> Result<()>;
}

pub struct SystemVault;
impl SystemVault {
    fn entry() -> Result<Entry> {
        Entry::new("fr.makeinlab.koeldesktop.native", "koel-session-v1")
            .map_err(|_| UNAVAILABLE.into())
    }
}
impl Vault for SystemVault {
    fn load(&self) -> Result<Option<String>> {
        match Self::entry()?.get_password() {
            Ok(raw) => Ok(Some(raw)),
            Err(Error::NoEntry) => Ok(None),
            Err(_) => Err(UNAVAILABLE.into()),
        }
    }
    fn save(&self, secret: &str) -> Result<()> {
        Self::entry()?
            .set_password(secret)
            .map_err(|_| UNAVAILABLE.into())
    }
    fn clear(&self) -> Result<()> {
        match Self::entry()?.delete_credential() {
            Ok(()) | Err(Error::NoEntry) => Ok(()),
            Err(_) => Err(UNAVAILABLE.into()),
        }
    }
}

use base64::{engine::general_purpose::STANDARD, Engine};
use ring::{
    aead::{self, Aad, LessSafeKey, Nonce, UnboundKey},
    rand::{SecureRandom, SystemRandom},
};
use std::{
    fs,
    io::{ErrorKind, Read, Write},
    path::PathBuf,
};
use zeroize::Zeroizing;

const MAGIC: &[u8] = b"KoelDesktop\x02";
const KEY_PREFIX: &str = "key-v2:";
const LIMIT: usize = 32768;
const INVALID: &str = "Session chiffrée illisible. Reconnectez-vous.";
const WRITE_ERROR: &str = "Impossible d’enregistrer le fichier de session.";

/// The platform credential contains only the key. A v1 JSON credential is
/// replaced only after the encrypted file has been committed successfully.
pub struct FileVault<V> {
    dir: PathBuf,
    keys: V,
}
impl<V: Vault> FileVault<V> {
    pub fn new(dir: PathBuf, keys: V) -> Self {
        Self { dir, keys }
    }
    fn path(&self) -> PathBuf {
        self.dir.join("koel-session.enc")
    }
    fn cipher(key: &[u8]) -> Result<LessSafeKey> {
        UnboundKey::new(&aead::AES_256_GCM, key)
            .map(LessSafeKey::new)
            .map_err(|_| INVALID.into())
    }
    fn decode_key(raw: &str) -> Result<Zeroizing<Vec<u8>>> {
        let key = STANDARD
            .decode(raw.strip_prefix(KEY_PREFIX).ok_or(INVALID)?)
            .map_err(|_| INVALID)?;
        if key.len() != 32 {
            return Err(INVALID.into());
        }
        Ok(Zeroizing::new(key))
    }
    fn write(&self, secret: &str, key: &[u8]) -> Result<()> {
        if secret.len() > LIMIT {
            return Err(WRITE_ERROR.into());
        }
        let mut nonce = [0u8; 12];
        SystemRandom::new()
            .fill(&mut nonce)
            .map_err(|_| WRITE_ERROR)?;
        let mut bytes = secret.as_bytes().to_vec();
        Self::cipher(key)?
            .seal_in_place_append_tag(
                Nonce::assume_unique_for_key(nonce),
                Aad::from(MAGIC),
                &mut bytes,
            )
            .map_err(|_| WRITE_ERROR)?;
        fs::create_dir_all(&self.dir).map_err(|_| WRITE_ERROR)?;
        let mut tmp = tempfile::NamedTempFile::new_in(&self.dir).map_err(|_| WRITE_ERROR)?;
        tmp.write_all(MAGIC)
            .and_then(|_| tmp.write_all(&nonce))
            .and_then(|_| tmp.write_all(&bytes))
            .and_then(|_| tmp.as_file().sync_all())
            .map_err(|_| WRITE_ERROR)?;
        tmp.persist(self.path()).map_err(|_| WRITE_ERROR)?;
        Ok(())
    }
    fn initialize(&self, secret: &str) -> Result<()> {
        let mut key = Zeroizing::new([0u8; 32]);
        SystemRandom::new()
            .fill(key.as_mut())
            .map_err(|_| WRITE_ERROR)?;
        self.write(secret, key.as_ref())?;
        let encoded = Zeroizing::new(format!(
            "{KEY_PREFIX}{}",
            STANDARD.encode(key.as_ref() as &[u8])
        ));
        if let Err(e) = self.keys.save(&encoded) {
            let _ = fs::remove_file(self.path());
            return Err(e);
        }
        Ok(())
    }
}
impl<V: Vault> Vault for FileVault<V> {
    fn load(&self) -> Result<Option<String>> {
        let Some(raw) = self.keys.load()? else {
            return if self.path().try_exists().map_err(|_| INVALID)? {
                Err(INVALID.into())
            } else {
                Ok(None)
            };
        };
        let raw = Zeroizing::new(raw);
        if raw.starts_with('{') {
            let previous: crate::Saved = serde_json::from_str(&raw).map_err(|_| INVALID)?;
            let session = serde_json::to_string(&previous).map_err(|_| INVALID)?;
            self.initialize(&session)?;
            return Ok(Some(session));
        }
        let key = Self::decode_key(&raw)?;
        let file = match fs::File::open(self.path()) {
            Ok(file) => file,
            Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None),
            Err(_) => return Err("Impossible de lire la session locale.".into()),
        };
        let max = LIMIT + MAGIC.len() + 12 + 16;
        let mut bytes = Vec::new();
        file.take((max + 1) as u64)
            .read_to_end(&mut bytes)
            .map_err(|_| INVALID)?;
        if bytes.len() > max || bytes.len() < MAGIC.len() + 12 + 16 || !bytes.starts_with(MAGIC) {
            return Err(INVALID.into());
        }
        let (header, body) = bytes.split_at_mut(MAGIC.len() + 12);
        let nonce =
            Nonce::try_assume_unique_for_key(&header[MAGIC.len()..]).map_err(|_| INVALID)?;
        let plain = Self::cipher(&key)?
            .open_in_place(nonce, Aad::from(MAGIC), body)
            .map_err(|_| INVALID)?;
        Ok(Some(
            std::str::from_utf8(plain).map_err(|_| INVALID)?.to_owned(),
        ))
    }
    fn save(&self, secret: &str) -> Result<()> {
        if let Some(raw) = self.keys.load()? {
            if let Ok(key) = Self::decode_key(&raw) {
                return self.write(secret, &key);
            }
        }
        self.initialize(secret)
    }
    fn clear(&self) -> Result<()> {
        let removed = match fs::remove_file(self.path()) {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(()),
            Err(_) => Err("Impossible de supprimer le fichier de session.".to_string()),
        };
        let cleared = self.keys.clear();
        removed.and(cleared)
    }
}
