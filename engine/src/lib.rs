pub mod audio;
pub mod discord;
pub mod vault;
use reqwest::{
    blocking::{Client, Response},
    redirect::Policy,
    Method, Url,
};
use serde_json::{json, Value};
use std::{
    io::Read,
    sync::{Arc, Mutex},
    time::Duration,
};
use vault::Vault;

pub type Result<T> = std::result::Result<T, String>;
fn secure(url: &Url) -> bool {
    url.username().is_empty()
        && url.password().is_none()
        && (url.scheme() == "https"
            || (url.scheme() == "http"
                && matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"))))
}
fn client() -> Result<Client> {
    Client::builder()
        .user_agent(concat!("KoelDesktop/", env!("CARGO_PKG_VERSION")))
        .redirect(Policy::none())
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(25))
        .build()
        .map_err(|_| "Initialisation réseau impossible".into())
}
fn fetch(r: reqwest::blocking::RequestBuilder) -> Result<Response> {
    let r = r
        .send()
        .map_err(|_| "Serveur inaccessible ou délai dépassé.")?;
    if !r.status().is_success() {
        return Err(format!("Koel HTTP {}", r.status().as_u16()));
    }
    Ok(r)
}
fn parse(r: Response) -> Result<Value> {
    const LIMIT: u64 = 12 * 1024 * 1024;
    let mut bytes = Vec::new();
    r.take(LIMIT + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| "Lecture réseau interrompue.")?;
    if bytes.len() as u64 > LIMIT {
        return Err("Réponse trop grande.".into());
    }
    if bytes.is_empty() {
        return Ok(Value::Null);
    }
    serde_json::from_slice(&bytes).map_err(|_| "Réponse JSON invalide.".into())
}
pub fn latest() -> Result<Value> {
    parse(fetch(client()?.get(
        "https://api.github.com/repos/MakeInLab/Koel-Desktop-2.0/releases/latest",
    ))?)
}
#[derive(serde::Serialize, serde::Deserialize)]
struct Saved {
    #[serde(default)]
    email: Option<String>,
    base: String,
    token: String,
    audio: Option<String>,
}

fn server_url(raw: &str) -> Result<String> {
    let url = Url::parse(raw.trim()).map_err(|_| "Adresse invalide.")?;
    if !secure(&url) || url.query().is_some() || url.fragment().is_some() {
        return Err("HTTPS obligatoire sauf sur localhost.".into());
    }
    Ok(url.as_str().trim_end_matches('/').to_owned())
}

pub struct Account {
    vault: Box<dyn Vault>,
    session: Option<Arc<Session>>,
    challenge: Option<(String, String, bool)>,
}
pub type Shared = Arc<Mutex<Account>>;
pub struct Session {
    client: Client,
    base: String,
    token: String,
    audio: Option<String>,
    version: String,
    public: Value,
}
impl Account {
    pub fn with_vault(vault: impl Vault + 'static) -> Self {
        Self {
            vault: Box::new(vault),
            session: None,
            challenge: None,
        }
    }

    pub fn active(&self) -> Result<Arc<Session>> {
        self.session.clone().ok_or("Session Koel absente.".into())
    }
    pub fn restore(&mut self) -> Result<Value> {
        if let Some(session) = &self.session {
            return Ok(session.public.clone());
        }
        let Some(raw) = self.vault.load()? else {
            return Ok(Value::Null);
        };
        let saved = serde_json::from_str::<Saved>(&raw).ok().filter(|v| {
            server_url(&v.base).as_deref() == Ok(v.base.as_str())
                && (8..=8192).contains(&v.token.len())
        });
        let Some(saved) = saved else {
            self.vault.clear()?;
            return Err("Session illisible. Reconnectez-vous.".into());
        };
        match Session::validated(client()?, saved) {
            Ok(mut s) => {
                s.public["remembered"] = json!(true);
                let profile = s.public.clone();
                self.session = Some(Arc::new(s));
                self.challenge = None;
                Ok(profile)
            }
            Err(e) if e == "Koel HTTP 401" => {
                self.vault.clear()?;
                Ok(Value::Null)
            }
            // An outage, timeout or server error must not discard a valid session.
            Err(e) => Err(e),
        }
    }
    pub fn logout(&mut self) -> (Option<Arc<Session>>, Result<()>) {
        self.challenge = None;
        (self.session.take(), self.vault.clear())
    }
    pub fn login(&mut self, input: Value) -> Result<Value> {
        let client = client()?;
        let (base, response, remember) = if let Some(code) = input["code"].as_str() {
            let (base, key, remember) = self.challenge.clone().ok_or("Demande expirée.")?;
            let response = parse(fetch(
                client
                    .post(format!("{base}/api/me/two-factor-challenge"))
                    .header("Accept", "application/json")
                    .json(&json!({"login_token":key,"code":code.trim()})),
            )?)?;
            (base, response, remember)
        } else {
            self.challenge = None;
            let base = server_url(input["url"].as_str().unwrap_or(""))?;
            let remember = input["remember"].as_bool().unwrap_or(false);
            let email = input["email"].as_str().ok_or("Email manquant.")?.to_owned();
            let response = parse(fetch(
                client
                    .post(format!("{base}/api/me"))
                    .header("Accept", "application/json")
                    .json(&json!({"email":email,"password":input["password"]})),
            )?)?;
            if response["two_factor"] == true {
                self.challenge = Some((
                    base,
                    response["login_token"]
                        .as_str()
                        .ok_or("Défi invalide.")?
                        .into(),
                    remember,
                ));
                return Ok(
                    json!({"kind":"two-factor","message":"Saisissez le code de vérification."}),
                );
            }
            (base, response, remember)
        };
        let token = response["token"]
            .as_str()
            .filter(|v| v.len() >= 8)
            .ok_or("Jeton absent.")?
            .into();
        let audio = response["audio-token"].as_str().map(String::from);
        let mut s = Session::validated(
            client,
            Saved {
                base,
                token,
                audio,
                email: None,
            },
        )?;
        let stored = if remember {
            let raw = serde_json::to_string(&Saved {
                email: s.public["email"].as_str().map(String::from),
                base: s.base.clone(),
                token: s.token.clone(),
                audio: s.audio.clone(),
            })
            .map_err(|_| "Session invalide.")?;
            let result = self.vault.save(&raw);
            if result.is_err() {
                let _ = self.vault.clear();
            }
            result
        } else {
            self.vault.clear()
        };
        s.public["remembered"] = json!(remember && stored.is_ok());
        if stored.is_err() {
            s.public["storageWarning"]=json!("Impossible de mettre à jour la session chiffrée. Vérifiez le dossier de l’application et le coffre système. Cette connexion est temporaire. Une ancienne session peut rester mémorisée.");
        }
        let result = json!({"kind":"connected","session":s.public});
        self.session = Some(Arc::new(s));
        self.challenge = None;
        Ok(result)
    }
}
impl Session {
    fn validated(client: Client, saved: Saved) -> Result<Self> {
        let Saved {
            base, token, audio, ..
        } = saved;
        let mut s = Session {
            client,
            base,
            token,
            audio,
            version: String::new(),
            public: Value::Null,
        };
        let user = s.request("me", Method::GET, None)?;
        if user["id"].is_null() || !user["email"].is_string() {
            return Err("Profil invalide.".into());
        }
        let data = s.request("data", Method::GET, None)?;
        s.version = data["current_version"]
            .as_str()
            .or(data["currentVersion"].as_str())
            .unwrap_or("")
            .to_string();
        let email = user["email"].as_str().unwrap();
        s.public = json!({"email":email,"url":s.base,"version":s.version,"user":{"name":user["name"].as_str().unwrap_or(email),"id":user["id"],"email":user["email"]}});
        Ok(s)
    }
}
fn valid_id(id: &str) -> bool {
    id.len() == 36 && id.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-')
}
impl Session {
    fn request(&self, path: &str, method: Method, body: Option<Value>) -> Result<Value> {
        let mut req = self
            .client
            .request(method, format!("{}/api/{path}", self.base))
            .bearer_auth(&self.token)
            .header("Accept", "application/json");
        if let Some(data) = body {
            req = req.json(&data)
        }
        parse(fetch(req)?)
    }
    pub fn revoke(&self) {
        let _ = self.request("me", Method::DELETE, None);
    }
    pub fn report(&self, id: &str) -> Result<()> {
        if !valid_id(id) {
            return Err("Morceau invalide.".into());
        }
        self.request("interaction/play", Method::POST, Some(json!({"song":id})))
            .map(|_| ())
    }
    pub fn catalog(&self, path: &str, verb: &str, body: Option<Value>) -> Result<Value> {
        let route = path.split('?').next().unwrap_or("");
        if path.len() > 18000
            || !route
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'/' | b'-' | b'_'))
        {
            return Err("Chemin invalide.".into());
        }
        let parts: Vec<_> = route.split('/').collect();
        let method = match (verb, parts.as_slice()) {
            (
                "GET",
                ["albums" | "artists" | "songs" | "playlists"]
                | ["search", "songs" | "artists" | "albums"]
                | ["albums" | "artists", _]
                | ["albums" | "artists" | "playlists", _, "songs"],
            ) => Method::GET,
            ("PUT", ["queue", "playback-status"]) if path == route => {
                let data = body.as_ref().ok_or("Position absente.")?;
                if !valid_id(data["song"].as_str().unwrap_or(""))
                    || data["position"].as_u64().is_none()
                {
                    return Err("Position ou morceau invalide.".into());
                }
                Method::PUT
            }
            ("POST", ["playlists"] | ["playlists", _, "songs"]) => Method::POST,
            ("DELETE", ["playlists", _, "songs"]) => Method::DELETE,
            _ => return Err("Opération non autorisée.".into()),
        };
        self.request(path, method, body)
    }
    fn stream(&self, id: &str) -> Result<Response> {
        if !valid_id(id) {
            return Err("Morceau invalide.".into());
        }
        let legacy = || -> Result<Url> {
            let mut url =
                Url::parse(&format!("{}/play/{id}", self.base)).map_err(|_| "URL invalide.")?;
            url.query_pairs_mut().append_pair(
                "api_token",
                self.audio.as_deref().ok_or("Jeton audio absent.")?,
            );
            Ok(url)
        };
        let url = if self.version.trim_start_matches('v').starts_with("9.") {
            legacy()?
        } else {
            match self.request(&format!("songs/{id}/play-url"), Method::GET, None) {
                Ok(data) => {
                    let link = data["url"]
                        .as_str()
                        .filter(|u| !u.trim().is_empty())
                        .ok_or("Lien audio absent.")?;
                    Url::parse(&format!("{}/", self.base))
                        .and_then(|u| u.join(link))
                        .map_err(|_| "Lien invalide.")?
                }
                Err(e) if e == "Koel HTTP 404" => legacy()?,
                Err(e) => return Err(e),
            }
        };
        if !secure(&url) {
            return Err("Flux non sécurisé.".into());
        }
        // Never forward the Bearer token to the audio host.
        fetch(self.client.get(url).timeout(Duration::from_secs(180)))
    }
}
