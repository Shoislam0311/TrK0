//! SoundCloud public API source (no account, no user API key).
//!
//! SoundCloud's web player discovers a public `client_id` from its own public
//! JavaScript bundles; the same id is accepted by `api-v2.soundcloud.com` and
//! by the public transcoding endpoint. Search, track lookup, related tracks
//! and stream URLs therefore need no login and no key from the user.
//!
//! Streams are HLS (fMP4/AAC) for current uploads. The mobile player supports
//! HLS natively (media3 HLS on Android, AVPlayer on iOS) and the engine
//! downloads HLS playlists by concatenating the init and media segments.

use std::collections::HashSet;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde_json::Value;

use crate::http::SourceHttp;
use crate::{
    content_words, is_variant_title, score_candidate, search_queries, shared_words, words,
    ResolvedSource, SourceError, CONFIDENT_SCORE, MAX_SEARCH_QUERIES,
};

const SITE_URL: &str = "https://soundcloud.com/";
const API_BASE: &str = "https://api-v2.soundcloud.com";
/// Minimum metadata score accepted as "the same track".
const MIN_SCORE: i32 = 25;
/// Search page size.
const SEARCH_LIMIT: usize = 12;
/// Maximum stream attempts per resolution (covers, Go+ previews, ...).
const MAX_STREAM_ATTEMPTS: usize = 3;
/// Maximum recommendations returned by one call.
const MAX_RELATED: usize = 20;
/// SoundCloud rotates client ids with its bundles; refresh well before that.
const CLIENT_ID_TTL: Duration = Duration::from_secs(12 * 60 * 60);
/// Newest bundles are scanned first, but stay bounded (each is ~1 MiB).
const MAX_JS_BUNDLES: usize = 12;

/// Stateless SoundCloud client with a cached public web client id.
#[derive(Clone)]
pub struct SoundCloudClient {
    http: SourceHttp,
    client_id: Arc<Mutex<Option<CachedClientId>>>,
}

#[derive(Clone)]
struct CachedClientId {
    value: String,
    fetched_at: Instant,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct Transcoding {
    url: String,
    protocol: String,
    quality: Option<String>,
    snipped: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct SoundCloudTrack {
    id: String,
    title: String,
    artist: String,
    user_id: Option<String>,
    duration_ms: Option<i64>,
    genre: Option<String>,
    artwork_url: Option<String>,
    streamable: bool,
    policy: String,
    access: String,
    authorization: Option<String>,
    transcodings: Vec<Transcoding>,
}

/// A recommended track from the SoundCloud catalog.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SoundCloudRelated {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub duration_ms: Option<i64>,
    pub genre: Option<String>,
    pub thumbnail_url: Option<String>,
}

impl SoundCloudClient {
    /// Builds a client with the default 6 s request timeout.
    pub fn new() -> Result<Self, SourceError> {
        Ok(Self {
            http: SourceHttp::default_client()?,
            client_id: Arc::new(Mutex::new(None)),
        })
    }

    /// Builds a client on a caller-supplied HTTP client (tests, custom timeouts).
    pub fn with_http(http: SourceHttp) -> Self {
        Self {
            http,
            client_id: Arc::new(Mutex::new(None)),
        }
    }

    /// Finds the best matching streamable track and returns its stream URL.
    ///
    /// Tries the full metadata first, then progressively shorter queries
    /// (parentheticals stripped, each credited artist on its own) while still
    /// scoring every candidate against the original title and artist.
    pub fn resolve_by_metadata(
        &self,
        title: &str,
        artist: &str,
        duration_ms: Option<i64>,
    ) -> Result<ResolvedSource, SourceError> {
        if title.trim().is_empty() {
            return Err(SourceError::NotFound);
        }
        let mut ranked: Vec<(i32, SoundCloudTrack)> = Vec::new();
        let mut seen: HashSet<String> = HashSet::new();
        let mut last_error = SourceError::NotFound;

        for query in search_queries(title, artist)
            .into_iter()
            .take(MAX_SEARCH_QUERIES)
        {
            let body = match self.search_tracks(&query) {
                Ok(body) => body,
                Err(SourceError::Unavailable(reason)) => {
                    return Err(SourceError::Unavailable(reason));
                }
                Err(err) => {
                    last_error = err;
                    continue;
                }
            };
            for (score, track) in parse_search(&body, title, artist, duration_ms) {
                if seen.insert(track.id.clone()) {
                    ranked.push((score, track));
                }
            }
            if ranked.iter().any(|(score, _)| *score >= CONFIDENT_SCORE) {
                break;
            }
        }

        ranked.sort_by(|a, b| b.0.cmp(&a.0));

        let mut stream_error = None;
        for (_, track) in ranked.into_iter().take(MAX_STREAM_ATTEMPTS) {
            match self.resolve_track_stream(&track) {
                Ok(resolved) => return Ok(resolved),
                Err(err) => stream_error = Some(err),
            }
        }
        Err(stream_error.unwrap_or(last_error))
    }

    fn search_tracks(&self, query: &str) -> Result<Value, SourceError> {
        self.get_json(
            &format!("{API_BASE}/search/tracks"),
            &[
                ("q", query.to_string()),
                ("limit", SEARCH_LIMIT.to_string()),
                ("app_locale", "en".to_string()),
            ],
        )
    }

    /// Resolves a SoundCloud numeric track id directly (no search).
    pub fn resolve_by_id(&self, track_id: &str) -> Result<ResolvedSource, SourceError> {
        let track_id = track_id.trim();
        if !looks_like_track_id(track_id) {
            return Err(SourceError::NotFound);
        }
        let body = self.get_json(&format!("{API_BASE}/tracks/{track_id}"), &[])?;
        let track = parse_track(&body).ok_or(SourceError::NotFound)?;
        if !is_playable(&track) {
            return Err(SourceError::NotFound);
        }
        self.resolve_track_stream(&track)
    }

    /// Returns tracks to follow the seed track: SoundCloud's own related list,
    /// more from the same uploader, then same-artist search results. Mirrors
    /// the radio shape used by the other built-in sources.
    pub fn related_tracks(
        &self,
        track_id: &str,
        title: &str,
        artist: &str,
        limit: usize,
    ) -> Result<Vec<SoundCloudRelated>, SourceError> {
        let limit = limit.clamp(1, MAX_RELATED);
        let track_id = track_id.trim();
        let artist = artist.trim();
        let mut out: Vec<SoundCloudRelated> = Vec::new();
        let mut seen: HashSet<String> = HashSet::new();
        let mut seed_id: Option<String> = None;

        if looks_like_track_id(track_id) {
            if let Ok(body) = self.get_json(&format!("{API_BASE}/tracks/{track_id}"), &[]) {
                if let Some(track) = parse_track(&body) {
                    seed_id = Some(track.id.clone());
                    if let Some(user_id) = track.user_id.as_deref() {
                        if let Ok(tracks) = self.user_tracks(user_id) {
                            push_related(&mut out, &mut seen, tracks, title, limit);
                        }
                    }
                }
            }
            if out.len() < limit {
                if let Ok(body) = self.get_json(
                    &format!("{API_BASE}/tracks/{track_id}/related"),
                    &[("limit", MAX_RELATED.to_string())],
                ) {
                    push_related(
                        &mut out,
                        &mut seen,
                        parse_collection(&body),
                        title,
                        limit,
                    );
                }
            }
        }

        if out.len() < limit && !artist.is_empty() {
            if let Ok(body) = self.get_json(
                &format!("{API_BASE}/search/tracks"),
                &[
                    ("q", artist.to_string()),
                    ("limit", SEARCH_LIMIT.to_string()),
                    ("app_locale", "en".to_string()),
                ],
            ) {
                let artist_core = content_words(&words(artist));
                for track in parse_collection(&body) {
                    if seen.len() >= limit {
                        break;
                    }
                    if !is_playable(&track) {
                        continue;
                    }
                    if seed_id.as_deref() == Some(track.id.as_str()) {
                        continue;
                    }
                    if is_variant_title(&track.title, title) {
                        continue;
                    }
                    let candidate_core = content_words(&words(&track.artist));
                    if shared_words(&artist_core, &candidate_core) == 0 {
                        continue;
                    }
                    push_one(&mut out, &mut seen, track, limit);
                }
            }
        }

        if out.is_empty() {
            return Err(SourceError::NotFound);
        }
        Ok(out)
    }

    fn user_tracks(&self, user_id: &str) -> Result<Vec<SoundCloudTrack>, SourceError> {
        if user_id.trim().is_empty() {
            return Err(SourceError::NotFound);
        }
        let body = self.get_json(
            &format!("{API_BASE}/users/{user_id}/tracks"),
            &[("limit", SEARCH_LIMIT.to_string())],
        )?;
        Ok(parse_collection(&body))
    }

    fn resolve_track_stream(
        &self,
        track: &SoundCloudTrack,
    ) -> Result<ResolvedSource, SourceError> {
        let ordered = ordered_transcodings(&track.transcodings);
        if ordered.is_empty() {
            return Err(SourceError::NotFound);
        }
        let mut last_error = SourceError::NotFound;
        for transcoding in ordered {
            match self.stream_url(track, transcoding) {
                Ok((url, hls)) => {
                    return Ok(ResolvedSource {
                        url,
                        provider: "soundcloud".to_string(),
                        codec: if hls { "aac" } else { "mp3" }.to_string(),
                        bitrate_kbps: Some(if hls { 160 } else { 128 }),
                        genre: track.genre.clone(),
                    });
                }
                Err(err) => last_error = err,
            }
        }
        Err(last_error)
    }

    fn stream_url(
        &self,
        track: &SoundCloudTrack,
        transcoding: &Transcoding,
    ) -> Result<(String, bool), SourceError> {
        let mut query = Vec::new();
        if let Some(authorization) = track.authorization.as_deref() {
            query.push(("track_authorization", authorization.to_string()));
        }
        let body = self.get_json(&transcoding.url, &query)?;
        let url = body
            .get("url")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|url| url.starts_with("https://"))
            .ok_or_else(|| {
                SourceError::InvalidResponse("soundcloud stream url missing".into())
            })?;
        let hls = transcoding.protocol == "hls" || url.contains(".m3u8");
        Ok((url.to_string(), hls))
    }

    /// `GET` an api-v2 URL with the cached public client id, refreshing it once
    /// when SoundCloud rejects the id.
    fn get_json(
        &self,
        url: &str,
        query: &[(&str, String)],
    ) -> Result<Value, SourceError> {
        for attempt in 0..2 {
            let client_id = self.client_id()?;
            let mut params = query.to_vec();
            params.push(("client_id", client_id));
            match self.http.get_json(url, &params, &[], 2) {
                Ok(body) => return Ok(body),
                Err(SourceError::InvalidResponse(message))
                    if attempt == 0
                        && (message.contains("HTTP 401") || message.contains("HTTP 403")) =>
                {
                    self.invalidate_client_id();
                }
                Err(err) => return Err(err),
            }
        }
        Err(SourceError::Unavailable(
            "soundcloud client id rejected".into(),
        ))
    }

    fn client_id(&self) -> Result<String, SourceError> {
        if let Ok(guard) = self.client_id.lock() {
            if let Some(cached) = guard.as_ref() {
                if cached.fetched_at.elapsed() < CLIENT_ID_TTL {
                    return Ok(cached.value.clone());
                }
            }
        }
        let discovered = self.discover_client_id()?;
        if let Ok(mut guard) = self.client_id.lock() {
            *guard = Some(CachedClientId {
                value: discovered.clone(),
                fetched_at: Instant::now(),
            });
        }
        Ok(discovered)
    }

    fn invalidate_client_id(&self) {
        if let Ok(mut guard) = self.client_id.lock() {
            *guard = None;
        }
    }

    fn discover_client_id(&self) -> Result<String, SourceError> {
        let html = self.http.get_text(SITE_URL, &[], &[], 2)?;
        // Current SoundCloud pages embed the web client id in `__NEXT_DATA__`.
        if let Some(id) = extract_html_client_id(&html) {
            return Ok(id);
        }
        // Legacy bundles hardcode `client_id` in a public JS chunk.
        let scripts = extract_script_urls(&html);
        for url in scripts.iter().rev().take(MAX_JS_BUNDLES) {
            let Ok(js) = self.http.get_text(url, &[], &[], 1) else {
                continue;
            };
            if let Some(id) = extract_client_id(&js) {
                return Ok(id);
            }
        }
        Err(SourceError::Unavailable(
            "soundcloud client id not found".into(),
        ))
    }
}

/// True when `value` has the shape of a SoundCloud numeric track id.
pub fn looks_like_track_id(value: &str) -> bool {
    let value = value.trim();
    (6..=12).contains(&value.len()) && value.chars().all(|c| c.is_ascii_digit())
}

fn parse_search(
    body: &Value,
    title: &str,
    artist: &str,
    duration_ms: Option<i64>,
) -> Vec<(i32, SoundCloudTrack)> {
    parse_collection(body)
        .into_iter()
        .filter(is_playable)
        .filter(|track| !is_variant_title(&track.title, title))
        .filter_map(|track| {
            let score = score_candidate(
                title,
                artist,
                duration_ms,
                &track.title,
                &track.artist,
                track.duration_ms,
            );
            (score >= MIN_SCORE).then_some((score, track))
        })
        .collect()
}

fn parse_collection(body: &Value) -> Vec<SoundCloudTrack> {
    body.get("collection")
        .and_then(Value::as_array)
        .map(|items| items.iter().filter_map(parse_track).collect())
        .unwrap_or_default()
}

fn parse_track(raw: &Value) -> Option<SoundCloudTrack> {
    let id = match raw.get("id")? {
        Value::Number(number) => number.as_u64()?.to_string(),
        Value::String(value) => value.trim().to_string(),
        _ => return None,
    };
    if !looks_like_track_id(&id) {
        return None;
    }
    let title = raw
        .get("title")
        .and_then(Value::as_str)?
        .trim()
        .to_string();
    if title.is_empty() {
        return None;
    }
    let artist = raw
        .pointer("/user/username")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .to_string();
    let user_id = raw
        .get("user_id")
        .and_then(Value::as_u64)
        .map(|value| value.to_string())
        .or_else(|| {
            raw.pointer("/user/id")
                .and_then(Value::as_u64)
                .map(|value| value.to_string())
        });
    let duration_ms = raw
        .get("duration")
        .and_then(Value::as_i64)
        .filter(|duration| *duration > 0);
    let genre = raw
        .get("genre")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|genre| !genre.is_empty())
        .map(str::to_string);
    let artwork_url = raw
        .get("artwork_url")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|url| url.starts_with("https://"))
        .map(|url| url.replace("-large.", "-t500x500."));
    let streamable = raw
        .get("streamable")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let policy = raw
        .get("policy")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let access = raw
        .get("access")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let authorization = raw
        .get("track_authorization")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_string);
    let transcodings = raw
        .pointer("/media/transcodings")
        .and_then(Value::as_array)
        .map(|items| items.iter().filter_map(parse_transcoding).collect())
        .unwrap_or_default();
    Some(SoundCloudTrack {
        id,
        title,
        artist,
        user_id,
        duration_ms,
        genre,
        artwork_url,
        streamable,
        policy,
        access,
        authorization,
        transcodings,
    })
}

fn parse_transcoding(raw: &Value) -> Option<Transcoding> {
    let url = raw
        .get("url")
        .and_then(Value::as_str)?
        .trim()
        .to_string();
    if !url.starts_with("https://") {
        return None;
    }
    let protocol = raw
        .pointer("/format/protocol")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let quality = raw
        .get("quality")
        .and_then(Value::as_str)
        .map(str::to_string);
    let snipped = raw
        .get("snipped")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    Some(Transcoding {
        url,
        protocol,
        quality,
        snipped,
    })
}

fn is_playable(track: &SoundCloudTrack) -> bool {
    track.streamable
        && !matches!(track.policy.as_str(), "BLOCK" | "SNIP")
        && !matches!(track.access.as_str(), "blocked" | "preview")
        && ordered_transcodings(&track.transcodings)
            .iter()
            .any(|transcoding| !transcoding.snipped)
}

/// Progressive MP3 first (one request), otherwise HLS; higher quality first.
fn ordered_transcodings(transcodings: &[Transcoding]) -> Vec<&Transcoding> {
    let mut items: Vec<(&Transcoding, i32)> = transcodings
        .iter()
        .filter(|transcoding| {
            !transcoding.snipped
                && matches!(transcoding.protocol.as_str(), "progressive" | "hls")
                && transcoding.url.starts_with("https://")
        })
        .map(|transcoding| {
            let protocol = if transcoding.protocol == "progressive" {
                5
            } else {
                2
            };
            let quality = match transcoding.quality.as_deref() {
                Some("sq") => 2,
                Some("hq") => 1,
                _ => 0,
            };
            (transcoding, protocol + quality)
        })
        .collect();
    items.sort_by(|a, b| b.1.cmp(&a.1));
    items.into_iter().map(|(transcoding, _)| transcoding).collect()
}

fn push_related(
    out: &mut Vec<SoundCloudRelated>,
    seen: &mut HashSet<String>,
    tracks: Vec<SoundCloudTrack>,
    seed_title: &str,
    limit: usize,
) {
    for track in tracks {
        if out.len() >= limit {
            break;
        }
        if !is_playable(&track) || is_variant_title(&track.title, seed_title) {
            continue;
        }
        push_one(out, seen, track, limit);
    }
}

fn push_one(
    out: &mut Vec<SoundCloudRelated>,
    seen: &mut HashSet<String>,
    track: SoundCloudTrack,
    limit: usize,
) {
    if out.len() >= limit || !seen.insert(track.id.clone()) {
        return;
    }
    out.push(SoundCloudRelated {
        id: track.id,
        title: track.title,
        artist: track.artist,
        duration_ms: track.duration_ms,
        genre: track.genre,
        thumbnail_url: track.artwork_url,
    });
}

/// Script bundle URLs embedded in SoundCloud's public HTML.
fn extract_script_urls(html: &str) -> Vec<String> {
    let mut urls: Vec<String> = Vec::new();
    let mut rest = html;
    while let Some(start) = rest.find("src=\"https://") {
        let tail = &rest[start + 5..];
        let Some(end) = tail.find('"') else {
            break;
        };
        let url = &tail[..end];
        if url.ends_with(".js")
            && url
                .strip_prefix("https://")
                .and_then(|rest| rest.split('/').next())
                .is_some_and(|host| host.ends_with("sndcdn.com"))
            && !urls.iter().any(|existing| existing == url)
        {
            urls.push(url.to_string());
        }
        rest = &tail[end..];
    }
    urls
}

/// Reads the public web client id from SoundCloud's `__NEXT_DATA__` payload.
fn extract_html_client_id(html: &str) -> Option<String> {
    let marker = "<script id=\"__NEXT_DATA__\"";
    let start = html.find(marker)? + marker.len();
    let open = html[start..].find('>')? + start + 1;
    let close = html[open..].find("</script>")? + open;
    let data: Value = serde_json::from_str(html[open..close].trim()).ok()?;
    let id = data
        .pointer("/runtimeConfig/clientId")
        .and_then(Value::as_str)
        .map(str::trim)?;
    is_client_id(id).then(|| id.to_string())
}

fn is_client_id(value: &str) -> bool {
    value.len() == 32 && value.chars().all(|c| c.is_ascii_alphanumeric())
}

/// Extracts the public `client_id` from a SoundCloud JavaScript bundle.
fn extract_client_id(text: &str) -> Option<String> {
    let mut rest = text;
    while let Some(position) = rest.find("client_id") {
        let tail = rest[position + "client_id".len()..].trim_start();
        let tail = tail
            .strip_prefix(':')
            .or_else(|| tail.strip_prefix('='))
            .unwrap_or(tail)
            .trim_start();
        let tail = tail
            .strip_prefix('"')
            .or_else(|| tail.strip_prefix('\''))
            .unwrap_or(tail);
        let id: String = tail
            .chars()
            .take(32)
            .take_while(char::is_ascii_alphanumeric)
            .collect();
        if is_client_id(&id) {
            return Some(id);
        }
        rest = &rest[position + "client_id".len()..];
    }
    None
}

/// HLS media playlist: optional fMP4 init segment plus media segment URLs.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HlsPlaylist {
    pub init_url: Option<String>,
    pub segments: Vec<String>,
}

/// Parses an HLS media playlist. Returns `None` for a master playlist or an
/// empty playlist; [`parse_hls_variant`] handles the master variant.
pub fn parse_hls_playlist(text: &str) -> Option<HlsPlaylist> {
    if text.lines().any(|line| line.trim_start().starts_with("#EXT-X-STREAM-INF")) {
        return None;
    }
    let mut init_url: Option<String> = None;
    let mut segments: Vec<String> = Vec::new();
    for line in text.lines().map(str::trim) {
        if line.is_empty() {
            continue;
        }
        if let Some(attributes) = line.strip_prefix("#EXT-X-MAP:") {
            if init_url.is_none() {
                if let Some(uri) = attribute_uri(attributes) {
                    if uri.starts_with("https://") {
                        init_url = Some(uri.to_string());
                    }
                }
            }
            continue;
        }
        if line.starts_with('#') {
            continue;
        }
        if line.starts_with("https://") {
            segments.push(line.to_string());
        }
    }
    if segments.is_empty() {
        None
    } else {
        Some(HlsPlaylist { init_url, segments })
    }
}

/// First variant URI of an HLS master playlist.
pub fn parse_hls_variant(text: &str) -> Option<String> {
    let mut want_variant = false;
    for line in text.lines().map(str::trim) {
        if line.starts_with("#EXT-X-STREAM-INF") {
            want_variant = true;
            continue;
        }
        if want_variant && !line.is_empty() && !line.starts_with('#') {
            return line.starts_with("https://").then(|| line.to_string());
        }
    }
    None
}

fn attribute_uri(attributes: &str) -> Option<&str> {
    let start = attributes.find("URI=\"")? + 5;
    let tail = &attributes[start..];
    let end = tail.find('"')?;
    Some(&tail[..end])
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn track_json(
        id: u64,
        title: &str,
        artist: &str,
        duration: i64,
        policy: &str,
        protocol: &str,
        quality: &str,
        snipped: bool,
    ) -> Value {
        json!({
            "id": id,
            "title": title,
            "duration": duration,
            "streamable": true,
            "policy": policy,
            "user": { "id": 1, "username": artist },
            "user_id": 1,
            "track_authorization": "auth-token",
            "media": {
                "transcodings": [{
                    "url": format!("https://api-v2.soundcloud.com/media/{id}/stream/{protocol}"),
                    "quality": quality,
                    "snipped": snipped,
                    "format": { "protocol": protocol, "mime_type": "audio/mp4" }
                }]
            }
        })
    }

    #[test]
    fn extracts_client_id_from_bundles() {
        assert_eq!(
            extract_client_id(r#"foo client_id:"wWpjnJprPZHR7iMxKjkXiVEcOEGPrC6t" bar"#),
            Some("wWpjnJprPZHR7iMxKjkXiVEcOEGPrC6t".to_string())
        );
        assert_eq!(
            extract_client_id("x client_id=0123456789abcdef0123456789abcdef&y"),
            Some("0123456789abcdef0123456789abcdef".to_string())
        );
        assert_eq!(extract_client_id("client_id: \"short\""), None);
    }

    #[test]
    fn extracts_client_id_from_next_data_payload() {
        let html = r#"<html><head><script id="__NEXT_DATA__" type="application/json">{"props":{},"runtimeConfig":{"appId":"65097","clientId":"KKzJxmw11tYpCs6T24P4uUYhqmjalG6M"}}</script></head></html>"#;
        assert_eq!(
            extract_html_client_id(html),
            Some("KKzJxmw11tYpCs6T24P4uUYhqmjalG6M".to_string())
        );
        let short = r#"<script id="__NEXT_DATA__" type="application/json">{"runtimeConfig":{"clientId":"short"}}</script>"#;
        assert_eq!(extract_html_client_id(short), None);
        assert_eq!(extract_html_client_id("<html></html>"), None);
    }

    #[test]
    fn extracts_script_urls_without_duplicates() {
        let html = r#"<script src="https://a-v2.sndcdn.com/assets/a-123.js"></script>
            <script src="https://a-v2.sndcdn.com/assets/b-456.js"></script>
            <script src="https://a-v2.sndcdn.com/assets/a-123.js"></script>"#;
        assert_eq!(
            extract_script_urls(html),
            vec![
                "https://a-v2.sndcdn.com/assets/a-123.js",
                "https://a-v2.sndcdn.com/assets/b-456.js"
            ]
        );
    }

    #[test]
    fn search_rejects_covers_blocked_and_unstreamable() {
        let body = json!({ "collection": [
            track_json(803700937, "Tere Pyaar Main", "Kaavish", 302713, "ALLOW", "hls", "sq", false),
            track_json(896032618, "Tere pyar main - Kaavish (cover)", "Ali Turi", 164852, "ALLOW", "hls", "sq", false),
            track_json(61951824, "Kaavish - Tere pyar mein", "Shah Fahad FADDy", 301055, "MONETIZE", "hls", "sq", false),
            track_json(1940710683, "Tere pyar mein | cover", "Faaz Ali Khan", 206175, "ALLOW", "hls", "sq", false)
        ]});
        let ranked = parse_search(&body, "Tere Pyar Main", "Kaavish", Some(302713));
        assert_eq!(ranked.len(), 1);
        assert_eq!(ranked[0].1.id, "803700937");

        let blocked = json!({ "collection": [
            track_json(100001, "Song", "Artist", 200000, "BLOCK", "hls", "sq", false),
            track_json(100002, "Song", "Artist", 200000, "ALLOW", "hls", "sq", true)
        ]});
        assert!(parse_search(&blocked, "Song", "Artist", Some(200000)).is_empty());
    }

    #[test]
    fn picks_progressive_then_sq_hls() {
        let transcodings = vec![
            Transcoding {
                url: "https://api/lq-hls".into(),
                protocol: "hls".into(),
                quality: Some("lq".into()),
                snipped: false,
            },
            Transcoding {
                url: "https://api/sq-hls".into(),
                protocol: "hls".into(),
                quality: Some("sq".into()),
                snipped: false,
            },
            Transcoding {
                url: "https://api/mp3".into(),
                protocol: "progressive".into(),
                quality: None,
                snipped: false,
            },
            Transcoding {
                url: "https://api/snip".into(),
                protocol: "hls".into(),
                quality: Some("sq".into()),
                snipped: true,
            },
        ];
        let ordered = ordered_transcodings(&transcodings);
        assert_eq!(ordered[0].url, "https://api/mp3");
        assert_eq!(ordered[1].url, "https://api/sq-hls");
        assert_eq!(ordered[2].url, "https://api/lq-hls");
        assert_eq!(ordered.len(), 3);
    }

    #[test]
    fn parses_hls_media_playlist_and_variant() {
        let media = r#"#EXTM3U
#EXT-X-VERSION:7
#EXT-X-MAP:URI="https://cdn.example/init.mp4?sig=1"
#EXTINF:10.007800,
https://cdn.example/data000.m4s?sig=1
#EXTINF:10,
https://cdn.example/data001.m4s?sig=1
"#;
        let playlist = parse_hls_playlist(media).expect("media playlist");
        assert_eq!(
            playlist.init_url.as_deref(),
            Some("https://cdn.example/init.mp4?sig=1")
        );
        assert_eq!(playlist.segments.len(), 2);
        assert!(playlist.segments[1].ends_with("data001.m4s?sig=1"));

        let master = r#"#EXTM3U
#EXT-X-STREAM-INF:BANDWIDTH=160000,CODECS="mp4a.40.2"
https://cdn.example/playlist.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=128000
https://cdn.example/playlist-low.m3u8
"#;
        assert_eq!(
            parse_hls_variant(master).as_deref(),
            Some("https://cdn.example/playlist.m3u8")
        );
        assert!(parse_hls_playlist(master).is_none());
        assert!(parse_hls_playlist("#EXTM3U\n").is_none());
    }

    #[test]
    fn track_id_shape_is_numeric_only() {
        assert!(looks_like_track_id("803700937"));
        assert!(looks_like_track_id("61951824"));
        assert!(!looks_like_track_id("6M5E9"));
        assert!(!looks_like_track_id("d1neWwouL78"));
        assert!(!looks_like_track_id("12345"));
    }

    #[test]
    fn related_tracks_keep_only_playable_and_unique() {
        let tracks = vec![
            parse_track(&track_json(200002, "Another Song", "Kaavish", 200000, "ALLOW", "hls", "sq", false)).unwrap(),
            parse_track(&track_json(200002, "Another Song", "Kaavish", 200000, "ALLOW", "hls", "sq", false)).unwrap(),
            parse_track(&track_json(200003, "Another Song (Live)", "Kaavish", 200000, "ALLOW", "hls", "sq", false)).unwrap(),
        ];
        let mut out = Vec::new();
        let mut seen = HashSet::new();
        push_related(&mut out, &mut seen, tracks, "Tere Pyaar Main", 10);
        assert_eq!(out.len(), 2);
        assert_eq!(out[0].id, "200002");
        assert_eq!(out[1].id, "200003");
    }
}
