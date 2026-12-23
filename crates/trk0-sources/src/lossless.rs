//! Lossless source: six public providers behind a racing resolver.
//!
//! Port of `reference/echo-lossless` (GPL-3.0): qobuzdl, lastbabe, monochrome,
//! the Deezler remote add-on, eljohnzc and instable. No TrK0 server: searches
//! run in parallel on-device, the first usable result wins, and per-provider
//! circuit breakers stop hammering dead backends.
//!
//! Stream URLs come back unsigned for local use; public track IDs are signed
//! with a random per-install HMAC key so a caller cannot mint arbitrary
//! upstream IDs.

use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{SystemTime, UNIX_EPOCH};

use base64::engine::general_purpose::URL_SAFE_NO_PAD as BASE64URL;
use base64::Engine as _;
use hmac::{Hmac, Mac};
use sha2::{Digest, Sha256};

use crate::http::SourceHttp;
use crate::{score_candidate, ResolvedSource, SourceError};

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

/// Requested quality tier.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LosslessQuality {
    Lossless,
    High,
    Low,
}

impl LosslessQuality {
    fn as_str(self) -> &'static str {
        match self {
            Self::Lossless => "LOSSLESS",
            Self::High => "HIGH",
            Self::Low => "LOW",
        }
    }

    /// Qobuz-DL quality id: 27 is FLAC, 5 is the MP3 rendition.
    fn qobuz_id(self) -> &'static str {
        match self {
            Self::Lossless => "27",
            Self::High | Self::Low => "5",
        }
    }
}

/// One provider search hit.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LosslessTrack {
    pub id: String,
    pub title: String,
    pub artist: Option<String>,
    pub album: Option<String>,
    pub duration_ms: Option<i64>,
    pub artwork: Option<String>,
    pub format: Option<String>,
}

/// How a stream is delivered.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StreamManifest {
    None,
    Hls,
    Dash,
}

/// A resolved provider stream, before validation.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LosslessStream {
    pub url: String,
    pub format: Option<String>,
    pub quality: Option<String>,
    pub manifest: StreamManifest,
    pub encrypted: bool,
    pub bitrate_kbps: Option<u32>,
}

/// A validated stream returned by [`LosslessResolver::resolve_best`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ResolvedLossless {
    pub url: String,
    pub provider: String,
    pub format: Option<String>,
    pub quality: Option<String>,
    pub bitrate_kbps: Option<u32>,
    pub manifest: StreamManifest,
    /// True when the host throttles connections and playback needs the on-device relay.
    pub via_loopback_relay: bool,
}

/// Live state of one provider, for the Sources settings panel.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ProviderHealth {
    pub name: String,
    pub available: bool,
    pub failures: u32,
    pub last_error: Option<String>,
}

impl From<&ResolvedLossless> for ResolvedSource {
    fn from(value: &ResolvedLossless) -> Self {
        ResolvedSource {
            url: value.url.clone(),
            provider: format!("lossless:{}", value.provider),
            codec: value.format.clone().unwrap_or_else(|| "flac".to_string()),
            bitrate_kbps: value.bitrate_kbps,
            via_loopback_relay: value.via_loopback_relay,
            genre: None,
        }
    }
}

// ---------------------------------------------------------------------------
// Provider trait
// ---------------------------------------------------------------------------

/// One lossless backend.
pub trait LosslessProvider: Send + Sync {
    fn name(&self) -> &'static str;
    fn search(&self, query: &str, quality: LosslessQuality) -> Result<Vec<LosslessTrack>, SourceError>;
    fn resolve(&self, track: &LosslessTrack, quality: LosslessQuality) -> Result<LosslessStream, SourceError>;
}

// ---------------------------------------------------------------------------
// Circuit breaker
// ---------------------------------------------------------------------------

/// Milliseconds since the UNIX epoch; injectable for tests.
type Clock = Arc<dyn Fn() -> u64 + Send + Sync>;

fn system_clock() -> Clock {
    Arc::new(|| {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0)
    })
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

#[derive(Debug, Default)]
struct BreakerState {
    failures: u32,
    open_until: u64,
    trial: bool,
    last_error: Option<String>,
}

/// Consecutive-failure circuit breaker.
///
/// After `threshold` consecutive failures the provider is skipped until
/// `now + min(cooldown * 2^n, max_cooldown)`. Once the cooldown elapses exactly
/// one trial request is let through. `NotFound` is a normal answer and never
/// counts as a failure. Resolve calls bypass the breaker entirely.
pub struct Breaker {
    threshold: u32,
    cooldown_ms: u64,
    max_cooldown_ms: u64,
    state: Mutex<BreakerState>,
    clock: Clock,
}

impl Breaker {
    pub fn new(threshold: u32, cooldown_ms: u64, max_cooldown_ms: u64, clock: Clock) -> Self {
        Self {
            threshold: threshold.max(1),
            cooldown_ms: cooldown_ms.max(1),
            max_cooldown_ms: max_cooldown_ms.max(cooldown_ms),
            state: Mutex::new(BreakerState::default()),
            clock,
        }
    }

    fn now(&self) -> u64 {
        (self.clock)()
    }

    /// True while the provider is skipped.
    pub fn is_open(&self) -> bool {
        self.now() < lock(&self.state).open_until
    }

    pub fn failures(&self) -> u32 {
        lock(&self.state).failures
    }

    pub fn last_error(&self) -> Option<String> {
        lock(&self.state).last_error.clone()
    }

    /// Reserves a request slot. Returns `None` while open (or while a trial is
    /// already in flight) and `Some(is_trial)` when the caller may proceed.
    fn allow(&self) -> Option<bool> {
        let now = self.now();
        let mut state = lock(&self.state);
        if now < state.open_until || state.trial {
            return None;
        }
        let is_trial = state.failures >= self.threshold;
        if is_trial {
            state.trial = true;
        }
        Some(is_trial)
    }

    fn finish(&self, is_trial: bool, outcome: &Result<(), String>) {
        let now = self.now();
        let mut state = lock(&self.state);
        if is_trial {
            state.trial = false;
        }
        match outcome {
            Ok(()) => {
                state.failures = 0;
                state.open_until = 0;
                state.last_error = None;
            }
            Err(message) => {
                state.last_error = Some(message.clone());
                state.failures = state.failures.saturating_add(1);
                if state.failures >= self.threshold {
                    let steps = state.failures - self.threshold;
                    let shift = steps.min(32);
                    let backoff = self
                        .cooldown_ms
                        .saturating_mul(1u64 << shift)
                        .min(self.max_cooldown_ms);
                    state.open_until = now.saturating_add(backoff);
                }
            }
        }
    }

    /// Records a `NotFound` answer without counting it as a failure.
    fn finish_not_found(&self, is_trial: bool) {
        if is_trial {
            lock(&self.state).trial = false;
        }
    }
}

/// Breaker-wrapped provider. Searches are guarded; resolves bypass the breaker.
struct GuardedProvider {
    inner: Arc<dyn LosslessProvider>,
    breaker: Arc<Breaker>,
}

impl LosslessProvider for GuardedProvider {
    fn name(&self) -> &'static str {
        self.inner.name()
    }

    fn search(&self, query: &str, quality: LosslessQuality) -> Result<Vec<LosslessTrack>, SourceError> {
        let Some(is_trial) = self.breaker.allow() else {
            return Err(SourceError::Unavailable(format!(
                "{} is cooling down",
                self.inner.name()
            )));
        };
        let result = self.inner.search(query, quality);
        let outcome = match &result {
            Ok(_) => Ok(()),
            Err(SourceError::NotFound) => {
                self.breaker.finish_not_found(is_trial);
                return Err(SourceError::NotFound);
            }
            Err(SourceError::Unavailable(message)) | Err(SourceError::InvalidResponse(message)) => {
                Err(message.clone())
            }
        };
        self.breaker.finish(is_trial, &outcome);
        result
    }

    fn resolve(&self, track: &LosslessTrack, quality: LosslessQuality) -> Result<LosslessStream, SourceError> {
        self.inner.resolve(track, quality)
    }
}

// ---------------------------------------------------------------------------
// Public ID signing
// ---------------------------------------------------------------------------

const ID_TAG_LEN: usize = 32;

fn hmac_tag(key: &[u8; 32], payload: &[u8]) -> [u8; ID_TAG_LEN] {
    let mut mac = <Hmac<Sha256> as Mac>::new_from_slice(key).expect("HMAC accepts any key length");
    mac.update(payload);
    let tag = mac.finalize().into_bytes();
    let mut out = [0u8; ID_TAG_LEN];
    out.copy_from_slice(&tag);
    out
}

fn encode_public_id(key: &[u8; 32], provider: &str, upstream_id: &str) -> String {
    let payload = format!("{provider}\n{upstream_id}");
    let tag = hmac_tag(key, payload.as_bytes());
    format!(
        "{}.{}",
        BASE64URL.encode(payload.as_bytes()),
        BASE64URL.encode(tag)
    )
}

fn decode_public_id(key: &[u8; 32], public_id: &str) -> Option<(String, String)> {
    let (body, tag) = public_id.rsplit_once('.')?;
    let payload = BASE64URL.decode(body).ok()?;
    let tag = BASE64URL.decode(tag).ok()?;
    if tag.len() != ID_TAG_LEN {
        return None;
    }
    let mut mac = <Hmac<Sha256> as Mac>::new_from_slice(key).ok()?;
    mac.update(&payload);
    mac.verify_slice(&tag).ok()?;
    let text = String::from_utf8(payload).ok()?;
    let (provider, upstream_id) = text.split_once('\n')?;
    if provider.is_empty() || upstream_id.is_empty() {
        return None;
    }
    Some((provider.to_string(), upstream_id.to_string()))
}

// ---------------------------------------------------------------------------
// Random per-install key
// ---------------------------------------------------------------------------

fn random_key() -> [u8; 32] {
    use std::io::Read as _;
    let mut key = [0u8; 32];
    // /dev/urandom never reaches EOF, so read exactly 32 bytes.
    if let Ok(mut device) = std::fs::File::open("/dev/urandom") {
        if device.read_exact(&mut key).is_ok() {
            return key;
        }
    }
    // Fallback: mix the clock and process id through SHA-256.
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let mut hasher = Sha256::new();
    hasher.update(nanos.to_le_bytes());
    hasher.update(std::process::id().to_le_bytes());
    hasher.update(format!("{:?}", std::thread::current().id()).as_bytes());
    key.copy_from_slice(&hasher.finalize());
    key
}

// ---------------------------------------------------------------------------
// Shared HTTP plumbing for providers
// ---------------------------------------------------------------------------

const DEFAULT_ATTEMPTS: usize = 2;

fn is_record(value: &serde_json::Value) -> bool {
    value.is_object()
}

fn as_str(value: &serde_json::Value, key: &str) -> Option<String> {
    value
        .get(key)
        .and_then(serde_json::Value::as_str)
        .map(str::to_string)
}

fn as_i64(value: &serde_json::Value, key: &str) -> Option<i64> {
    value.get(key).and_then(serde_json::Value::as_i64)
}

fn string_list(value: Option<&serde_json::Value>) -> Option<String> {
    let array = value?.as_array()?;
    let names: Vec<&str> = array
        .iter()
        .filter_map(serde_json::Value::as_str)
        .map(str::trim)
        .filter(|name| !name.is_empty())
        .collect();
    if names.is_empty() {
        None
    } else {
        Some(names.join(", "))
    }
}

fn manifest_from(value: &serde_json::Value) -> StreamManifest {
    match value.get("manifest").and_then(serde_json::Value::as_str) {
        Some("hls") => StreamManifest::Hls,
        Some("dash") => StreamManifest::Dash,
        _ => StreamManifest::None,
    }
}

// ---------------------------------------------------------------------------
// qobuzdl
// ---------------------------------------------------------------------------

struct QobuzDl {
    http: SourceHttp,
    base: &'static str,
}

const QOBUZDL_BASE: &str = "https://qobuz-dll.foreyou.workers.dev";

impl QobuzDl {
    fn new(http: SourceHttp) -> Self {
        Self { http, base: QOBUZDL_BASE }
    }
}

impl LosslessProvider for QobuzDl {
    fn name(&self) -> &'static str {
        "qobuzdl"
    }

    fn search(&self, query: &str, _quality: LosslessQuality) -> Result<Vec<LosslessTrack>, SourceError> {
        let body = self.http.get_json(
            &format!("{}/api/get-music", self.base),
            &[("q", query.to_string()), ("offset", "0".to_string())],
            &[],
            DEFAULT_ATTEMPTS,
        )?;
        let tracks = parse_qobuzdl(&body);
        if tracks.is_empty() {
            return Err(SourceError::NotFound);
        }
        Ok(tracks)
    }

    fn resolve(&self, track: &LosslessTrack, quality: LosslessQuality) -> Result<LosslessStream, SourceError> {
        let body = self.http.get_json(
            &format!("{}/api/download-music", self.base),
            &[
                ("track_id", track.id.clone()),
                ("quality", quality.qobuz_id().to_string()),
            ],
            &[],
            DEFAULT_ATTEMPTS,
        )?;
        let url = body
            .get("data")
            .and_then(|data| data.get("url"))
            .and_then(serde_json::Value::as_str)
            .ok_or_else(|| SourceError::NotFound)?;
        Ok(LosslessStream {
            url: url.to_string(),
            format: Some(if quality == LosslessQuality::Lossless { "flac" } else { "mp3" }.to_string()),
            quality: Some(quality.as_str().to_string()),
            manifest: StreamManifest::None,
            encrypted: false,
            bitrate_kbps: None,
        })
    }
}

fn parse_qobuzdl(body: &serde_json::Value) -> Vec<LosslessTrack> {
    body.get("data")
        .and_then(|data| data.get("tracks"))
        .and_then(|tracks| tracks.get("items"))
        .and_then(serde_json::Value::as_array)
        .map(|items| items.iter().filter_map(parse_qobuz_like).collect())
        .unwrap_or_default()
}

/// Shared shape for qobuzdl and instable items.
fn parse_qobuz_like(raw: &serde_json::Value) -> Option<LosslessTrack> {
    if !is_record(raw) {
        return None;
    }
    let id = raw
        .get("id")
        .and_then(|id| id.as_str().map(str::to_string).or_else(|| id.as_i64().map(|n| n.to_string())))?;
    let title = as_str(raw, "title")?;
    if title.trim().is_empty() {
        return None;
    }
    let album = raw.get("album").filter(|value| is_record(value));
    let performer = raw.get("performer").filter(|value| is_record(value));
    let artwork = album
        .and_then(|album| album.get("image"))
        .and_then(|image| as_str(image, "large"));
    let lossless = as_i64(raw, "maximum_bit_depth").is_some();
    Some(LosslessTrack {
        id,
        title: title.trim().to_string(),
        artist: performer.and_then(|value| as_str(value, "name")),
        album: album.and_then(|value| as_str(value, "title")),
        duration_ms: as_i64(raw, "duration").map(|seconds| seconds * 1000),
        artwork,
        format: lossless.then(|| "flac".to_string()),
    })
}

// ---------------------------------------------------------------------------
// monochrome
// ---------------------------------------------------------------------------

struct Monochrome {
    http: SourceHttp,
    base: &'static str,
}

const MONOCHROME_BASE: &str = "https://tracks.monochrome.st";

impl Monochrome {
    fn new(http: SourceHttp) -> Self {
        Self { http, base: MONOCHROME_BASE }
    }
}

impl LosslessProvider for Monochrome {
    fn name(&self) -> &'static str {
        "monochrome"
    }

    fn search(&self, query: &str, _quality: LosslessQuality) -> Result<Vec<LosslessTrack>, SourceError> {
        let body = self.http.get_json(
            &format!("{}/search/tracks", self.base),
            &[("q", query.to_string()), ("limit", "10".to_string())],
            &[],
            DEFAULT_ATTEMPTS,
        )?;
        let tracks = parse_monochrome(&body);
        if tracks.is_empty() {
            return Err(SourceError::NotFound);
        }
        Ok(tracks)
    }

    fn resolve(&self, track: &LosslessTrack, _quality: LosslessQuality) -> Result<LosslessStream, SourceError> {
        if track.id.is_empty()
            || !track
                .id
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
        {
            return Err(SourceError::NotFound);
        }
        Ok(LosslessStream {
            url: format!("{}/track/{}", self.base, track.id),
            format: Some("flac".to_string()),
            quality: Some("LOSSLESS".to_string()),
            manifest: StreamManifest::None,
            encrypted: false,
            bitrate_kbps: None,
        })
    }
}

fn parse_monochrome(body: &serde_json::Value) -> Vec<LosslessTrack> {
    let Some(items) = body.get("tracks").and_then(serde_json::Value::as_array) else {
        return Vec::new();
    };
    items
        .iter()
        .filter_map(|raw| {
            let id = raw
                .get("id")
                .or_else(|| raw.get("trackId"))
                .and_then(|id| id.as_str().map(str::to_string).or_else(|| id.as_i64().map(|n| n.to_string())))?;
            if id.trim().is_empty() {
                return None;
            }
            let title = as_str(raw, "title")?;
            if title.trim().is_empty() {
                return None;
            }
            Some(LosslessTrack {
                id,
                title: title.trim().to_string(),
                artist: string_list(raw.get("artistNames")),
                album: as_str(raw, "album"),
                // Monochrome reports milliseconds.
                duration_ms: as_i64(raw, "duration"),
                artwork: as_str(raw, "artwork"),
                format: Some("flac".to_string()),
            })
        })
        .collect()
}

// ---------------------------------------------------------------------------
// instable
// ---------------------------------------------------------------------------

struct Instable {
    http: SourceHttp,
    base: &'static str,
}

const INSTABLE_BASE: &str = "https://instable.arcod.xyz";

impl Instable {
    fn new(http: SourceHttp) -> Self {
        Self { http, base: INSTABLE_BASE }
    }
}

impl LosslessProvider for Instable {
    fn name(&self) -> &'static str {
        "instable"
    }

    fn search(&self, query: &str, _quality: LosslessQuality) -> Result<Vec<LosslessTrack>, SourceError> {
        let body = self.http.get_json(
            &format!("{}/api/search", self.base),
            &[("q", query.to_string())],
            &[],
            DEFAULT_ATTEMPTS,
        )?;
        let tracks = parse_instable(&body);
        if tracks.is_empty() {
            return Err(SourceError::NotFound);
        }
        Ok(tracks)
    }

    fn resolve(&self, track: &LosslessTrack, quality: LosslessQuality) -> Result<LosslessStream, SourceError> {
        let body = self.http.get_json(
            &format!("{}/api/player/stream/{}", self.base, encode_segment(&track.id)),
            &[("quality", quality.qobuz_id().to_string())],
            &[],
            DEFAULT_ATTEMPTS,
        )?;
        let url = as_str(&body, "url").ok_or(SourceError::NotFound)?;
        Ok(LosslessStream {
            url,
            format: as_str(&body, "mimeType").map(|mime| {
                mime.rsplit('/').next().unwrap_or("flac").to_string()
            }),
            quality: Some(quality.as_str().to_string()),
            manifest: StreamManifest::None,
            encrypted: false,
            bitrate_kbps: None,
        })
    }
}

fn parse_instable(body: &serde_json::Value) -> Vec<LosslessTrack> {
    body.get("data")
        .and_then(|data| data.get("tracks"))
        .and_then(|tracks| tracks.get("items"))
        .and_then(serde_json::Value::as_array)
        .map(|items| items.iter().filter_map(parse_qobuz_like).collect())
        .unwrap_or_default()
}

/// Percent-encodes one path segment (ids are opaque upstream strings).
fn encode_segment(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for byte in value.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.' | b'~') {
            out.push(byte as char);
        } else {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
    out
}

// ---------------------------------------------------------------------------
// Remote add-on protocol (deezer + eljohnzc)
// ---------------------------------------------------------------------------

struct RemoteAddon {
    http: SourceHttp,
    name: &'static str,
    base: &'static str,
}

const DEEZER_BASE: &str = "https://dzr.tabs-vs-spaces.wtf";
const ELJOHNZC_BASE: &str = "https://eljohnzc-addon.de.deplexo.com/4433c7caff7fd070309e";

impl RemoteAddon {
    fn deezer(http: SourceHttp) -> Self {
        Self { http, name: "deezer", base: DEEZER_BASE }
    }

    fn eljohnzc(http: SourceHttp) -> Self {
        Self { http, name: "eljohnzc", base: ELJOHNZC_BASE }
    }

    fn url(&self, path: &str) -> String {
        format!("{}/{}", self.base.trim_end_matches('/'), path.trim_start_matches('/'))
    }
}

impl LosslessProvider for RemoteAddon {
    fn name(&self) -> &'static str {
        self.name
    }

    fn search(&self, query: &str, quality: LosslessQuality) -> Result<Vec<LosslessTrack>, SourceError> {
        let body = self.http.get_json(
            &self.url("search"),
            &[
                ("q", query.to_string()),
                ("quality", quality.as_str().to_string()),
                ("atmos", "false".to_string()),
            ],
            &[],
            DEFAULT_ATTEMPTS,
        )?;
        let tracks = parse_remote_addon(&body);
        if tracks.is_empty() {
            return Err(SourceError::NotFound);
        }
        Ok(tracks)
    }

    fn resolve(&self, track: &LosslessTrack, quality: LosslessQuality) -> Result<LosslessStream, SourceError> {
        if track.id.is_empty() {
            return Err(SourceError::NotFound);
        }
        let body = self.http.get_json(
            &self.url(&format!("stream/{}", encode_segment(&track.id))),
            &[
                ("quality", quality.as_str().to_string()),
                ("atmos", "false".to_string()),
            ],
            &[],
            DEFAULT_ATTEMPTS,
        )?;
        let url = as_str(&body, "url").ok_or(SourceError::NotFound)?;
        Ok(LosslessStream {
            url,
            format: as_str(&body, "format"),
            quality: as_str(&body, "quality").or(Some(quality.as_str().to_string())),
            manifest: manifest_from(&body),
            encrypted: body.get("encrypted").and_then(serde_json::Value::as_bool).unwrap_or(false),
            bitrate_kbps: None,
        })
    }
}

fn parse_remote_addon(body: &serde_json::Value) -> Vec<LosslessTrack> {
    let items = body
        .get("tracks")
        .and_then(serde_json::Value::as_array)
        .or_else(|| body.as_array());
    let Some(items) = items else {
        return Vec::new();
    };
    items
        .iter()
        .filter_map(|raw| {
            let id = raw
                .get("id")
                .and_then(|id| id.as_str().map(str::to_string).or_else(|| id.as_i64().map(|n| n.to_string())))?;
            let title = as_str(raw, "title")?;
            if title.trim().is_empty() {
                return None;
            }
            let artist = match raw.get("artist") {
                Some(serde_json::Value::String(name)) => Some(name.clone()),
                Some(value) if is_record(value) => as_str(value, "name"),
                _ => None,
            };
            let album = match raw.get("album") {
                Some(serde_json::Value::String(name)) => Some(name.clone()),
                Some(value) if is_record(value) => as_str(value, "title"),
                _ => None,
            };
            Some(LosslessTrack {
                id,
                title: title.trim().to_string(),
                artist,
                album,
                duration_ms: as_i64(raw, "duration").map(|seconds| seconds * 1000),
                artwork: as_str(raw, "artworkURL").or_else(|| as_str(raw, "artwork")),
                format: as_str(raw, "format"),
            })
        })
        .collect()
}

// ---------------------------------------------------------------------------
// lastbabe (proof-of-work, short-lived minted manifest)
// ---------------------------------------------------------------------------

struct LastBabe {
    http: SourceHttp,
    base: &'static str,
    clock: Clock,
    cache: Mutex<Option<CachedManifest>>,
}

#[derive(Debug, Clone)]
struct CachedManifest {
    base: String,
    expires_ms: u64,
}

const LASTBABE_BASE: &str = "https://lastbabe.velixir.run";
/// Re-mint this long before the manifest expires.
const MINT_MARGIN_MS: u64 = 60_000;

impl LastBabe {
    fn new(http: SourceHttp, clock: Clock) -> Self {
        Self { http, base: LASTBABE_BASE, clock, cache: Mutex::new(None) }
    }

    /// Mints (or reuses) the add-on base URL for this install.
    fn base_url(&self) -> Result<String, SourceError> {
        let now = (self.clock)();
        let mut cache = lock(&self.cache);
        if let Some(cached) = cache.as_ref() {
            if now.saturating_add(MINT_MARGIN_MS) < cached.expires_ms {
                return Ok(cached.base.clone());
            }
        }
        let root = format!("{}/", self.base.trim_end_matches('/'));
        let challenge = self.http.get_json(&format!("{root}challenge"), &[], &[], DEFAULT_ATTEMPTS)?;
        let text = as_str(&challenge, "challenge")
            .ok_or_else(|| SourceError::InvalidResponse("challenge missing".into()))?;
        let difficulty = challenge
            .get("difficulty")
            .and_then(serde_json::Value::as_u64)
            .map(|value| value.clamp(1, 8) as u32)
            .unwrap_or(4);
        let nonce = solve_challenge(&text, difficulty)
            .ok_or_else(|| SourceError::Unavailable("proof of work failed".into()))?;
        let minted = self.http.post_json(
            &format!("{root}mint"),
            &serde_json::json!({ "challenge": text, "nonce": nonce }),
            &[],
            DEFAULT_ATTEMPTS,
        )?;
        let manifest = as_str(&minted, "manifestUrl")
            .or_else(|| as_str(&minted, "addonUrl"))
            .ok_or_else(|| SourceError::InvalidResponse("mint response malformed".into()))?;
        let base = manifest
            .trim_end_matches('/')
            .trim_end_matches("manifest.json")
            .trim_end_matches('/')
            .to_string();
        if !base.starts_with("https://") {
            return Err(SourceError::InvalidResponse("minted URL is not https".into()));
        }
        let expires_ms = minted
            .get("expiresAt")
            .and_then(serde_json::Value::as_u64)
            .map(|seconds| seconds.saturating_mul(1000))
            .unwrap_or_else(|| now + 48 * 60 * 60 * 1000);
        *cache = Some(CachedManifest { base: base.clone(), expires_ms });
        Ok(base)
    }

    fn url(&self, path: &str) -> Result<String, SourceError> {
        let base = self.base_url()?;
        Ok(format!("{}/{}", base.trim_end_matches('/'), path.trim_start_matches('/')))
    }
}

impl LosslessProvider for LastBabe {
    fn name(&self) -> &'static str {
        "lastbabe"
    }

    fn search(&self, query: &str, _quality: LosslessQuality) -> Result<Vec<LosslessTrack>, SourceError> {
        let body = self
            .http
            .get_json(&self.url("search")?, &[("q", query.to_string())], &[], DEFAULT_ATTEMPTS)?;
        let tracks = parse_lastbabe(&body);
        if tracks.is_empty() {
            return Err(SourceError::NotFound);
        }
        Ok(tracks)
    }

    fn resolve(&self, track: &LosslessTrack, quality: LosslessQuality) -> Result<LosslessStream, SourceError> {
        let body = self.http.get_json(
            &self.url(&format!("stream/{}", encode_segment(&track.id)))?,
            &[("quality", quality.as_str().to_string())],
            &[],
            DEFAULT_ATTEMPTS,
        )?;
        let url = as_str(&body, "url").ok_or(SourceError::NotFound)?;
        Ok(LosslessStream {
            url,
            format: as_str(&body, "format"),
            quality: as_str(&body, "quality").or(Some(quality.as_str().to_string())),
            manifest: manifest_from(&body),
            encrypted: body.get("encrypted").and_then(serde_json::Value::as_bool).unwrap_or(false),
            bitrate_kbps: None,
        })
    }
}

fn parse_lastbabe(body: &serde_json::Value) -> Vec<LosslessTrack> {
    let Some(items) = body.get("tracks").and_then(serde_json::Value::as_array) else {
        return Vec::new();
    };
    items
        .iter()
        .filter_map(|raw| {
            let id = raw
                .get("trackId")
                .or_else(|| raw.get("id"))
                .and_then(|id| id.as_str().map(str::to_string).or_else(|| id.as_i64().map(|n| n.to_string())))?;
            let title = as_str(raw, "title")?;
            if title.trim().is_empty() {
                return None;
            }
            let artist = as_str(raw, "artist").or_else(|| string_list(raw.get("artists")));
            Some(LosslessTrack {
                id,
                title: title.trim().to_string(),
                artist,
                album: as_str(raw, "album"),
                duration_ms: as_i64(raw, "duration").map(|seconds| seconds * 1000),
                artwork: as_str(raw, "artwork").or_else(|| as_str(raw, "artworkURL")),
                format: as_str(raw, "format"),
            })
        })
        .collect()
}

/// Finds `nonce` such that `sha256(challenge + nonce)` starts with `difficulty` hex zeros.
fn solve_challenge(challenge: &str, difficulty: u32) -> Option<String> {
    let prefix = "0".repeat(difficulty as usize);
    let mut hasher = Sha256::new();
    for nonce in 1u64..=5_000_000 {
        hasher.update(challenge.as_bytes());
        hasher.update(nonce.to_string().as_bytes());
        let digest = hasher.finalize_reset();
        if hex_prefix_matches(&digest, &prefix) {
            return Some(nonce.to_string());
        }
    }
    None
}

fn hex_prefix_matches(digest: &[u8], prefix: &str) -> bool {
    let wanted = prefix.as_bytes();
    if wanted.len() > digest.len() * 2 {
        return false;
    }
    for (index, byte) in digest.iter().enumerate() {
        for (offset, nibble) in [(0usize, byte >> 4), (1, byte & 0x0f)] {
            let position = index * 2 + offset;
            if position >= wanted.len() {
                return true;
            }
            let got = if nibble < 10 { b'0' + nibble } else { b'a' + nibble - 10 };
            if wanted[position] != got {
                return false;
            }
        }
    }
    true
}

// ---------------------------------------------------------------------------
// Stream validation
// ---------------------------------------------------------------------------

/// Hosts whose connections are too slow for direct playback.
const RELAY_HOSTS: [&str; 1] = ["tracks.monochrome.st"];
/// Hosts whose stream links are never played (deploy domains of providers).
const BLOCKED_STREAM_SUFFIXES: [&str; 2] = ["arcod.xyz", "deplexo.com"];

fn host_of(url: &str) -> Option<&str> {
    let rest = url.strip_prefix("https://")?;
    let end = rest.find(|c| c == '/' || c == '?' || c == '#').unwrap_or(rest.len());
    let authority = &rest[..end];
    let host = authority.rsplit_once('@').map(|(_, host)| host).unwrap_or(authority);
    Some(host.split(':').next().unwrap_or(host))
}

fn needs_relay(url: &str) -> bool {
    host_of(url)
        .is_some_and(|host| RELAY_HOSTS.iter().any(|relay| host.eq_ignore_ascii_case(relay)))
}

/// Accepts only HTTPS, unencrypted, non-blocked tool-host streams.
fn validate_stream(stream: &LosslessStream) -> Result<(), SourceError> {
    if !stream.url.starts_with("https://") {
        return Err(SourceError::InvalidResponse("stream URL is not https".into()));
    }
    if stream.encrypted {
        return Err(SourceError::InvalidResponse("stream is encrypted".into()));
    }
    let host = host_of(&stream.url)
        .ok_or_else(|| SourceError::InvalidResponse("stream URL has no host".into()))?;
    let host_lower = host.to_ascii_lowercase();
    if BLOCKED_STREAM_SUFFIXES
        .iter()
        .any(|suffix| host_lower.ends_with(suffix) || host_lower == *suffix)
    {
        return Err(SourceError::InvalidResponse("stream host is blocked".into()));
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// Resolver
// ---------------------------------------------------------------------------

/// Minimum metadata score accepted as "the same track".
const MIN_SCORE: i32 = 20;

/// Racing lossless resolver with per-provider circuit breakers.
pub struct LosslessResolver {
    providers: Vec<Arc<GuardedProvider>>,
    key: [u8; 32],
}

impl LosslessResolver {
    /// Builds all six providers in racing order (instable, eljohnzc,
    /// monochrome, deezer, lastbabe, qobuzdl). No network I/O happens here.
    pub fn new() -> Result<Self, SourceError> {
        let http = SourceHttp::default_client()?;
        let clock = system_clock();
        let providers: Vec<Arc<dyn LosslessProvider>> = vec![
            Arc::new(Instable::new(http.clone())),
            Arc::new(RemoteAddon::eljohnzc(http.clone())),
            Arc::new(Monochrome::new(http.clone())),
            Arc::new(RemoteAddon::deezer(http.clone())),
            Arc::new(LastBabe::new(http.clone(), clock)),
            Arc::new(QobuzDl::new(http)),
        ];
        Ok(Self::with_providers_and_key(providers, random_key()))
    }

    /// Test seam: caller-supplied providers in racing order, random key.
    pub fn with_providers(providers: Vec<Arc<dyn LosslessProvider>>) -> Self {
        Self::with_providers_and_key(providers, random_key())
    }

    /// Test seam: caller-supplied providers and a fixed signing key.
    pub fn with_providers_and_key(
        providers: Vec<Arc<dyn LosslessProvider>>,
        key: [u8; 32],
    ) -> Self {
        let clock = system_clock();
        let providers = providers
            .into_iter()
            .map(|inner| {
                let name = inner.name();
                let breaker = if name == "monochrome" {
                    // Monochrome is the source that works; only pause it briefly.
                    Breaker::new(3, 30_000, 2 * 60_000, Arc::clone(&clock))
                } else {
                    Breaker::new(3, 5 * 60_000, 60 * 60_000, Arc::clone(&clock))
                };
                Arc::new(GuardedProvider { inner, breaker: Arc::new(breaker) })
            })
            .collect();
        Self { providers, key }
    }

    /// Signs an upstream provider ID into an opaque public track ID.
    pub fn public_id(&self, provider: &str, upstream_id: &str) -> String {
        encode_public_id(&self.key, provider, upstream_id)
    }

    /// Recovers `(provider, upstream_id)` from a public ID, or `None` if it was
    /// tampered with or signed with another install's key.
    pub fn upstream_id_from_public_id(&self, public_id: &str) -> Option<(String, String)> {
        decode_public_id(&self.key, public_id)
    }

    /// Searches every provider in parallel and resolves the best match.
    ///
    /// Provider results are collected concurrently but selected in racing
    /// priority order, so the outcome is deterministic while latency stays
    /// parallel. Returns `NotFound` when no provider offers a usable stream.
    pub fn resolve_best(
        &self,
        title: &str,
        artist: &str,
        duration_ms: Option<i64>,
        quality: LosslessQuality,
    ) -> Result<ResolvedLossless, SourceError> {
        if title.trim().is_empty() {
            return Err(SourceError::NotFound);
        }
        let query = if artist.trim().is_empty() {
            title.trim().to_string()
        } else {
            format!("{} {}", title.trim(), artist.trim())
        };
        let mut last_error = SourceError::NotFound;
        for (_, guarded, tracks) in self.race(&query, quality) {
            let best = tracks
                .into_iter()
                .filter(|track| {
                    // The artist can match on a wrong song, so require the title
                    // itself to be relevant before accepting a candidate.
                    score_candidate(title, "", None, &track.title, "", None) >= MIN_SCORE
                })
                .map(|track| {
                    let score = score_candidate(
                        title,
                        artist,
                        duration_ms,
                        &track.title,
                        track.artist.as_deref().unwrap_or(""),
                        track.duration_ms,
                    );
                    (score, track)
                })
                .filter(|(score, _)| *score >= MIN_SCORE)
                .max_by_key(|(score, _)| *score)
                .map(|(_, track)| track);
            let Some(track) = best else { continue };
            match guarded.resolve(&track, quality) {
                Ok(stream) => match validate_stream(&stream) {
                    Ok(()) => {
                        return Ok(ResolvedLossless {
                            via_loopback_relay: needs_relay(&stream.url),
                            url: stream.url,
                            provider: guarded.name().to_string(),
                            format: stream.format,
                            quality: stream.quality,
                            bitrate_kbps: stream.bitrate_kbps,
                            manifest: stream.manifest,
                        })
                    }
                    Err(error) => last_error = error,
                },
                Err(error) => last_error = error,
            }
        }
        Err(last_error)
    }

    /// Live breaker state for the Sources panel, in racing order.
    pub fn health(&self) -> Vec<ProviderHealth> {
        self.providers
            .iter()
            .map(|provider| ProviderHealth {
                name: provider.name().to_string(),
                available: !provider.breaker.is_open(),
                failures: provider.breaker.failures(),
                last_error: provider.breaker.last_error(),
            })
            .collect()
    }

    /// Runs every provider search concurrently, then returns the successful
    /// ones ordered by racing priority.
    fn race(
        &self,
        query: &str,
        quality: LosslessQuality,
    ) -> Vec<(usize, Arc<GuardedProvider>, Vec<LosslessTrack>)> {
        let (tx, rx) = std::sync::mpsc::channel();
        std::thread::scope(|scope| {
            for (index, provider) in self.providers.iter().enumerate() {
                let tx = tx.clone();
                let provider = Arc::clone(provider);
                scope.spawn(move || {
                    let result = provider.search(query, quality);
                    let _ = tx.send((index, result));
                });
            }
        });
        drop(tx);
        let mut collected: Vec<(usize, Arc<GuardedProvider>, Vec<LosslessTrack>)> = rx
            .iter()
            .filter_map(|(index, result)| match result {
                Ok(tracks) => Some((index, Arc::clone(&self.providers[index]), tracks)),
                Err(_) => None,
            })
            .collect();
        collected.sort_by_key(|(index, _, _)| *index);
        collected
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU64, Ordering};

    // -----------------------------------------------------------------------
    // Helpers
    // -----------------------------------------------------------------------

    fn manual_clock(start: u64) -> (Clock, Arc<AtomicU64>) {
        let now = Arc::new(AtomicU64::new(start));
        let handle = Arc::clone(&now);
        let clock: Clock = Arc::new(move || handle.load(Ordering::SeqCst));
        (clock, now)
    }

    fn stream(url: &str) -> LosslessStream {
        LosslessStream {
            url: url.to_string(),
            format: Some("flac".to_string()),
            quality: Some("LOSSLESS".to_string()),
            manifest: StreamManifest::None,
            encrypted: false,
            bitrate_kbps: None,
        }
    }

    fn track(title: &str) -> LosslessTrack {
        LosslessTrack {
            id: "1".to_string(),
            title: title.to_string(),
            artist: Some("Artist".to_string()),
            album: None,
            duration_ms: Some(200_000),
            artwork: None,
            format: Some("flac".to_string()),
        }
    }

    struct Fake {
        name: &'static str,
        tracks: Vec<LosslessTrack>,
        stream_url: String,
        fail: bool,
        not_found: bool,
        calls: AtomicU64,
    }

    impl Fake {
        fn new(name: &'static str, titles: &[&str], stream_url: &str) -> Arc<Self> {
            Arc::new(Self {
                name,
                tracks: titles.iter().map(|title| track(title)).collect(),
                stream_url: stream_url.to_string(),
                fail: false,
                not_found: false,
                calls: AtomicU64::new(0),
            })
        }

        fn failing(name: &'static str) -> Arc<Self> {
            Arc::new(Self {
                name,
                tracks: Vec::new(),
                stream_url: String::new(),
                fail: true,
                not_found: false,
                calls: AtomicU64::new(0),
            })
        }
    }

    impl LosslessProvider for Fake {
        fn name(&self) -> &'static str {
            self.name
        }

        fn search(&self, _query: &str, _quality: LosslessQuality) -> Result<Vec<LosslessTrack>, SourceError> {
            self.calls.fetch_add(1, Ordering::SeqCst);
            if self.fail {
                return Err(SourceError::Unavailable("boom".into()));
            }
            if self.not_found || self.tracks.is_empty() {
                return Err(SourceError::NotFound);
            }
            Ok(self.tracks.clone())
        }

        fn resolve(&self, _track: &LosslessTrack, _quality: LosslessQuality) -> Result<LosslessStream, SourceError> {
            Ok(stream(&self.stream_url))
        }
    }

    impl LosslessResolver {
        fn with_fakes(fakes: Vec<Arc<Fake>>, key: [u8; 32]) -> Self {
            let providers: Vec<Arc<dyn LosslessProvider>> = fakes
                .into_iter()
                .map(|fake| Arc::new(FakeRef(fake)) as Arc<dyn LosslessProvider>)
                .collect();
            Self::with_providers_and_key(providers, key)
        }
    }

    struct FakeRef(Arc<Fake>);

    impl LosslessProvider for FakeRef {
        fn name(&self) -> &'static str {
            self.0.name
        }
        fn search(&self, query: &str, quality: LosslessQuality) -> Result<Vec<LosslessTrack>, SourceError> {
            self.0.search(query, quality)
        }
        fn resolve(&self, track: &LosslessTrack, quality: LosslessQuality) -> Result<LosslessStream, SourceError> {
            self.0.resolve(track, quality)
        }
    }

    // -----------------------------------------------------------------------
    // Public IDs
    // -----------------------------------------------------------------------

    #[test]
    fn public_id_round_trips_and_is_opaque() {
        let resolver = LosslessResolver::with_providers_and_key(Vec::new(), [7u8; 32]);
        let id = resolver.public_id("monochrome", "abc-123");
        assert!(!id.contains("abc-123"), "public ID must not echo the upstream id");
        assert_eq!(
            resolver.upstream_id_from_public_id(&id),
            Some(("monochrome".to_string(), "abc-123".to_string()))
        );
    }

    #[test]
    fn tampered_or_foreign_public_ids_are_rejected() {
        let resolver = LosslessResolver::with_providers_and_key(Vec::new(), [7u8; 32]);
        let other = LosslessResolver::with_providers_and_key(Vec::new(), [8u8; 32]);
        let id = resolver.public_id("qobuzdl", "42");
        assert_eq!(other.upstream_id_from_public_id(&id), None);
        let mut bytes = id.into_bytes();
        let last = bytes.len() - 3;
        bytes[last] = if bytes[last] == b'A' { b'B' } else { b'A' };
        assert_eq!(
            resolver.upstream_id_from_public_id(&String::from_utf8(bytes).unwrap()),
            None
        );
        assert_eq!(resolver.upstream_id_from_public_id("garbage"), None);
    }

    // -----------------------------------------------------------------------
    // Breaker
    // -----------------------------------------------------------------------

    #[test]
    fn breaker_opens_after_threshold_and_recovers_after_trial() {
        let (clock, now) = manual_clock(1_000);
        let breaker = Breaker::new(3, 5_000, 60_000, clock);

        for _ in 0..3 {
            let trial = breaker.allow().expect("allowed");
            assert!(!trial);
            breaker.finish(trial, &Err("down".into()));
        }
        assert!(breaker.is_open());
        assert_eq!(breaker.failures(), 3);
        assert!(breaker.allow().is_none());

        // Cooldown elapses: exactly one trial is let through.
        now.fetch_add(5_000, Ordering::SeqCst);
        assert!(!breaker.is_open());
        let trial = breaker.allow().expect("trial allowed");
        assert!(trial);
        assert!(breaker.allow().is_none(), "only one trial at a time");
        breaker.finish(trial, &Ok(()));
        assert_eq!(breaker.failures(), 0);
        assert!(breaker.allow().is_some());
    }

    #[test]
    fn breaker_backoff_doubles_and_caps() {
        let (clock, now) = manual_clock(0);
        let breaker = Breaker::new(1, 1_000, 2_500, clock);
        breaker.finish(false, &Err("down".into()));
        assert!(breaker.is_open());
        now.fetch_add(1_000, Ordering::SeqCst);
        assert!(!breaker.is_open());

        // Second failure opens for 2 s.
        breaker.finish(false, &Err("down".into()));
        now.fetch_add(1_500, Ordering::SeqCst);
        assert!(breaker.is_open());
        now.fetch_add(600, Ordering::SeqCst);
        assert!(!breaker.is_open());

        // Third failure would be 4 s, capped at 2.5 s.
        breaker.finish(false, &Err("down".into()));
        now.fetch_add(2_400, Ordering::SeqCst);
        assert!(breaker.is_open());
        now.fetch_add(200, Ordering::SeqCst);
        assert!(!breaker.is_open());
    }

    #[test]
    fn breaker_ignores_not_found() {
        let (clock, _now) = manual_clock(0);
        let breaker = Breaker::new(2, 1_000, 1_000, clock);
        let trial = breaker.allow().unwrap();
        breaker.finish_not_found(trial);
        assert_eq!(breaker.failures(), 0);
        assert!(!breaker.is_open());
        assert!(breaker.last_error().is_none());
    }

    #[test]
    fn open_provider_is_skipped_without_counting_health_failures() {
        let (clock, now) = manual_clock(0);
        let breaker = Arc::new(Breaker::new(1, 1_000, 1_000, clock));
        let fake = Fake::failing("instable");
        let guarded = GuardedProvider {
            inner: Arc::new(FakeRef(Arc::clone(&fake))),
            breaker: Arc::clone(&breaker),
        };
        assert!(guarded.search("q", LosslessQuality::Lossless).is_err());
        let calls_after_first = fake.calls.load(Ordering::SeqCst);
        assert!(breaker.is_open());
        // Skipped while open: the inner provider is not called again.
        assert!(guarded.search("q", LosslessQuality::Lossless).is_err());
        assert_eq!(fake.calls.load(Ordering::SeqCst), calls_after_first);
        now.fetch_add(1_001, Ordering::SeqCst);
        assert!(!breaker.is_open());
    }

    #[test]
    fn monochrome_provider_registers_in_health() {
        let http = SourceHttp::default_client().unwrap();
        let provider: Arc<dyn LosslessProvider> = Arc::new(Monochrome::new(http));
        let resolver = LosslessResolver::with_providers_and_key(vec![provider], [1u8; 32]);
        let health = resolver.health();
        assert_eq!(health.len(), 1);
        assert_eq!(health[0].name, "monochrome");
        assert!(health[0].available);
    }

    // -----------------------------------------------------------------------
    // Racing
    // -----------------------------------------------------------------------

    #[test]
    fn racing_returns_highest_priority_non_empty_provider() {
        let empty = Fake::new("instable", &[], "https://x/1");
        let good = Fake::new("monochrome", &["Artist Song"], "https://tracks.monochrome.st/track/1");
        let later = Fake::new("qobuzdl", &["Artist Song"], "https://cdn.example/3.flac");
        let resolver = LosslessResolver::with_fakes(vec![empty, good, later], [3u8; 32]);
        let resolved = resolver
            .resolve_best("Song", "Artist", Some(200_000), LosslessQuality::Lossless)
            .unwrap();
        assert_eq!(resolved.provider, "monochrome");
        assert!(resolved.via_loopback_relay);
    }

    #[test]
    fn racing_falls_through_failing_and_low_score_providers() {
        let failing = Fake::failing("instable");
        let wrong = Fake::new("monochrome", &["Completely Other"], "https://tracks.monochrome.st/track/9");
        let right = Fake::new("qobuzdl", &["Artist Song"], "https://cdn.example/ok.flac");
        let resolver = LosslessResolver::with_fakes(vec![failing, wrong, right], [3u8; 32]);
        let resolved = resolver
            .resolve_best("Song", "Artist", Some(200_000), LosslessQuality::Lossless)
            .unwrap();
        assert_eq!(resolved.provider, "qobuzdl");
        assert!(!resolved.via_loopback_relay);
    }

    #[test]
    fn racing_all_empty_is_not_found() {
        let a = Fake::new("instable", &[], "https://x/1");
        let b = Fake::new("qobuzdl", &[], "https://x/2");
        let resolver = LosslessResolver::with_fakes(vec![a, b], [3u8; 32]);
        assert_eq!(
            resolver.resolve_best("Song", "Artist", None, LosslessQuality::Lossless),
            Err(SourceError::NotFound)
        );
    }

    #[test]
    fn racing_rejects_blocked_stream_hosts() {
        let blocked = Fake::new("instable", &["Artist Song"], "https://media.arcod.xyz/a.flac");
        let ok = Fake::new("qobuzdl", &["Artist Song"], "https://cdn.example/a.flac");
        let resolver = LosslessResolver::with_fakes(vec![blocked, ok], [3u8; 32]);
        let resolved = resolver
            .resolve_best("Song", "Artist", Some(200_000), LosslessQuality::Lossless)
            .unwrap();
        assert_eq!(resolved.provider, "qobuzdl");
    }

    #[test]
    fn empty_title_is_not_found_without_network() {
        let resolver = LosslessResolver::with_providers_and_key(Vec::new(), [0u8; 32]);
        assert_eq!(
            resolver.resolve_best(" ", "x", None, LosslessQuality::Lossless),
            Err(SourceError::NotFound)
        );
    }

    #[test]
    fn health_lists_providers_in_race_order() {
        let a = Fake::new("instable", &[], "https://x/1");
        let b = Fake::new("qobuzdl", &[], "https://x/2");
        let resolver = LosslessResolver::with_fakes(vec![a, b], [0u8; 32]);
        let names: Vec<String> = resolver.health().into_iter().map(|h| h.name).collect();
        assert_eq!(names, vec!["instable", "qobuzdl"]);

        // The real resolver exposes all six providers in racing order and
        // builds without any network I/O.
        let full: Vec<String> = LosslessResolver::new().unwrap().health().into_iter().map(|h| h.name).collect();
        assert_eq!(full, vec!["instable", "eljohnzc", "monochrome", "deezer", "lastbabe", "qobuzdl"]);
    }

    // -----------------------------------------------------------------------
    // Stream validation
    // -----------------------------------------------------------------------

    #[test]
    fn validation_rejects_unsafe_streams() {
        assert!(validate_stream(&stream("http://cdn.example/a.flac")).is_err());
        assert!(validate_stream(&stream("https://media.arcod.xyz/a.flac")).is_err());
        assert!(validate_stream(&stream("https://addon.deplexo.com/a.flac")).is_err());
        let mut encrypted = stream("https://cdn.example/a.flac");
        encrypted.encrypted = true;
        assert!(validate_stream(&encrypted).is_err());
        let mut hls = stream("https://cdn.example/a.m3u8");
        hls.manifest = StreamManifest::Hls;
        assert!(validate_stream(&hls).is_ok());
        assert!(validate_stream(&stream("https://cdn.example/a.flac")).is_ok());
    }

    #[test]
    fn host_parsing_handles_ports_and_paths() {
        assert_eq!(host_of("https://cdn.example:8443/a/b"), Some("cdn.example"));
        assert_eq!(host_of("https://user@cdn.example/a"), Some("cdn.example"));
        assert_eq!(host_of("http://cdn.example/a"), None);
        assert!(needs_relay("https://tracks.monochrome.st/track/1"));
        assert!(!needs_relay("https://cdn.example/a"));
    }

    // -----------------------------------------------------------------------
    // Provider parsers
    // -----------------------------------------------------------------------

    #[test]
    fn parses_qobuzdl_fixture() {
        let body: serde_json::Value = serde_json::from_str(
            r#"{"data":{"tracks":{"items":[
                {"id":123,"title":"  Kesariya  ","duration":268,"maximum_bit_depth":24,
                 "performer":{"name":"Arijit Singh"},"album":{"title":"Brahmastra","image":{"large":"https://img/1.jpg"}}},
                {"id":"x","title":"","duration":10}
            ]}}}"#,
        )
        .unwrap();
        let tracks = parse_qobuzdl(&body);
        assert_eq!(tracks.len(), 1);
        assert_eq!(tracks[0].id, "123");
        assert_eq!(tracks[0].title, "Kesariya");
        assert_eq!(tracks[0].artist.as_deref(), Some("Arijit Singh"));
        assert_eq!(tracks[0].album.as_deref(), Some("Brahmastra"));
        assert_eq!(tracks[0].duration_ms, Some(268_000));
        assert_eq!(tracks[0].artwork.as_deref(), Some("https://img/1.jpg"));
        assert_eq!(tracks[0].format.as_deref(), Some("flac"));
    }

    #[test]
    fn parses_monochrome_fixture() {
        let body: serde_json::Value = serde_json::from_str(
            r#"{"tracks":[
                {"trackId":"abc_DEF","title":"Song","artistNames":["A","B"],"duration":201000,"artwork":"https://img/2.jpg"},
                {"id":"","title":"Broken"}
            ]}"#,
        )
        .unwrap();
        let tracks = parse_monochrome(&body);
        assert_eq!(tracks.len(), 1);
        assert_eq!(tracks[0].id, "abc_DEF");
        assert_eq!(tracks[0].artist.as_deref(), Some("A, B"));
        assert_eq!(tracks[0].duration_ms, Some(201_000));
    }

    #[test]
    fn parses_instable_fixture() {
        let body: serde_json::Value = serde_json::from_str(
            r#"{"data":{"tracks":{"items":[
                {"id":77,"title":"Track","duration":180,"performer":{"name":"P"},"album":{"title":"Al"}}
            ]}}}"#,
        )
        .unwrap();
        let tracks = parse_instable(&body);
        assert_eq!(tracks.len(), 1);
        assert_eq!(tracks[0].id, "77");
        assert_eq!(tracks[0].artist.as_deref(), Some("P"));
        assert_eq!(tracks[0].format, None, "no bit depth means no FLAC claim");
    }

    #[test]
    fn parses_remote_addon_fixtures() {
        let object: serde_json::Value = serde_json::from_str(
            r#"{"tracks":[{"id":"5","title":"Deezer Song","artist":{"name":"N"},"album":{"title":"A"},"duration":190,"artworkURL":"https://img/3.jpg"}]}"#,
        )
        .unwrap();
        let tracks = parse_remote_addon(&object);
        assert_eq!(tracks.len(), 1);
        assert_eq!(tracks[0].artist.as_deref(), Some("N"));
        assert_eq!(tracks[0].album.as_deref(), Some("A"));
        assert_eq!(tracks[0].duration_ms, Some(190_000));

        let array: serde_json::Value = serde_json::from_str(
            r#"[{"id":9,"title":"Array Song","artist":"Plain","album":"Album"}]"#,
        )
        .unwrap();
        let tracks = parse_remote_addon(&array);
        assert_eq!(tracks.len(), 1);
        assert_eq!(tracks[0].artist.as_deref(), Some("Plain"));
        assert_eq!(tracks[0].format, None);
    }

    #[test]
    fn parses_lastbabe_fixture() {
        let body: serde_json::Value = serde_json::from_str(
            r#"{"tracks":[
                {"trackId":"t1","title":"LB Song","artists":["X","Y"],"album":"Al","duration":205,"artwork":"https://img/4.jpg","format":"flac"},
                {"title":"no id"}
            ]}"#,
        )
        .unwrap();
        let tracks = parse_lastbabe(&body);
        assert_eq!(tracks.len(), 1);
        assert_eq!(tracks[0].id, "t1");
        assert_eq!(tracks[0].artist.as_deref(), Some("X, Y"));
        assert_eq!(tracks[0].duration_ms, Some(205_000));
        assert_eq!(tracks[0].format.as_deref(), Some("flac"));
    }

    #[test]
    fn manifest_parsing() {
        let body: serde_json::Value = serde_json::from_str(r#"{"manifest":"hls"}"#).unwrap();
        assert_eq!(manifest_from(&body), StreamManifest::Hls);
        let body: serde_json::Value = serde_json::from_str(r#"{"manifest":"dash"}"#).unwrap();
        assert_eq!(manifest_from(&body), StreamManifest::Dash);
        let body: serde_json::Value = serde_json::from_str(r#"{"manifest":"v1"}"#).unwrap();
        assert_eq!(manifest_from(&body), StreamManifest::None);
    }

    // -----------------------------------------------------------------------
    // Proof of work
    // -----------------------------------------------------------------------

    #[test]
    fn solves_low_difficulty_challenge() {
        let nonce = solve_challenge("round-trip-challenge", 1).expect("solvable");
        let mut hasher = Sha256::new();
        hasher.update(b"round-trip-challenge");
        hasher.update(nonce.as_bytes());
        let digest = hasher.finalize();
        assert!(hex_prefix_matches(&digest, "0"), "nonce must satisfy difficulty 1");
    }

    #[test]
    fn rejects_impossible_difficulty() {
        assert_eq!(solve_challenge("x", 9), None);
    }

    #[test]
    fn segment_encoding_is_safe() {
        assert_eq!(encode_segment("abc-123_x.y~z"), "abc-123_x.y~z");
        assert_eq!(encode_segment("a/b c"), "a%2Fb%20c");
    }
}
