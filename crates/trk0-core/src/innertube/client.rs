//! InnerTube HTTP client for YouTube Music's public API.
//!
//! Search and browsing use the public `WEB_REMIX` music client. Stream
//! resolution uses anonymous player clients (`VISIONOS`, then `ANDROID_VR`)
//! which return direct, non-ciphered audio URLs once a visitor id is
//! attached. No account, secret, or hosted extension is required.

use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use reqwest::header::{HeaderMap, HeaderName, HeaderValue};
use serde_json::{Map, Value};

use crate::error::{CoreError, CoreResult};
use crate::http::{headers_from, HttpClient};
use crate::innertube::parse::{parse_stream_with_preference, SearchFilter};
use crate::models::StreamInfo;

const MUSIC_ORIGIN: &str = "https://music.youtube.com";
const YOUTUBE_ORIGIN: &str = "https://www.youtube.com";
const BASE_URL: &str = "https://music.youtube.com/youtubei/v1";
const PLAYER_BASE_URL: &str = "https://www.youtube.com/youtubei/v1";
const DEFAULT_API_KEY: &str = "AIzaSyC9XL3ZjWddXya6X74dJoCTL-WEYFDNX30";
const CLIENT_NAME: &str = "WEB_REMIX";
const CLIENT_NUMERIC_ID: &str = "67";
const USER_AGENT: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const VISIONOS_USER_AGENT: &str =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15";
const ANDROID_VR_USER_AGENT: &str =
    "com.google.android.apps.youtube.vr.oculus/1.65.10 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip";
const HOME_PAGE_MAX_BYTES: u64 = 4 * 1024 * 1024;

#[derive(Debug, Clone)]
struct SessionInfo {
    visitor_data: Option<String>,
    api_key: String,
    web_client_version: String,
}

/// InnerTube client bound to a language/region pair.
pub struct InnerTubeClient {
    http: HttpClient,
    language: String,
    region: String,
    web_client_version: String,
    session: Mutex<Option<SessionInfo>>,
}

impl InnerTubeClient {
    /// Builds a public (unauthenticated) YouTube Music client.
    pub fn new(language: &str, region: &str) -> CoreResult<Self> {
        let language = sanitize_locale_part(language, "en", 16, false);
        let region = sanitize_locale_part(region, "US", 2, true);
        let http = HttpClient::new(USER_AGENT)?;
        Ok(Self {
            http,
            language,
            region,
            web_client_version: client_version_for_today(),
            session: Mutex::new(None),
        })
    }

    /// Client version string included in web requests (diagnostics/tests).
    pub fn client_version(&self) -> &str {
        &self.web_client_version
    }

    /// Returns the current anonymous session, fetching homepage metadata once
    /// to obtain `visitorData`, the public API key, and the current web client
    /// version. Failures return baked-in defaults instead of failing callers.
    fn session(&self) -> SessionInfo {
        if let Ok(guard) = self.session.lock() {
            if let Some(existing) = guard.as_ref() {
                return existing.clone();
            }
        }

        let session = self.fetch_session().unwrap_or_else(|_| SessionInfo {
            visitor_data: None,
            api_key: DEFAULT_API_KEY.to_string(),
            web_client_version: self.web_client_version.clone(),
        });

        if let Ok(mut guard) = self.session.lock() {
            *guard = Some(session.clone());
        }
        session
    }

    /// Updates the cached visitor id from a response that carries one (search
    /// and browse responses include `responseContext.visitorData`).
    fn remember_visitor_data(&self, response: &Value) {
        let Some(visitor_data) = response
            .pointer("/responseContext/visitorData")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|v| !v.is_empty())
        else {
            return;
        };
        if let Ok(mut guard) = self.session.lock() {
            match guard.as_mut() {
                Some(session) => {
                    if session.visitor_data.is_none() {
                        session.visitor_data = Some(visitor_data.to_string());
                    }
                }
                None => {
                    *guard = Some(SessionInfo {
                        visitor_data: Some(visitor_data.to_string()),
                        api_key: DEFAULT_API_KEY.to_string(),
                        web_client_version: self.web_client_version.clone(),
                    });
                }
            }
        }
    }

    fn fetch_session(&self) -> CoreResult<SessionInfo> {
        let headers = headers_from(&[
            ("Accept-Language", &format!("{},en;q=0.8", self.language)),
            ("Accept", "text/html,application/xhtml+xml"),
            // Skip the EU consent interstitial so the homepage returns the
            // bootstrap data containing `VISITOR_DATA`.
            ("Cookie", "SOCS=CAISEw"),
        ]);

        // Prefer YouTube Music, but fall back to the main site when the music
        // homepage serves a consent/redirect page without bootstrap data.
        let mut first_error: Option<CoreError> = None;
        for url in [format!("{MUSIC_ORIGIN}/"), format!("{YOUTUBE_ORIGIN}/")] {
            match self.http.get_text(&url, &headers) {
                Ok(html) => {
                    if html.len() as u64 > HOME_PAGE_MAX_BYTES {
                        continue;
                    }
                    let visitor_data = extract_js_string(&html, "\"VISITOR_DATA\":\"")
                        .or_else(|| extract_js_string(&html, "\"visitorData\":\""));
                    let api_key = extract_js_string(&html, "\"INNERTUBE_API_KEY\":\"")
                        .unwrap_or_else(|| DEFAULT_API_KEY.to_string());
                    let web_client_version =
                        extract_js_string(&html, "\"INNERTUBE_CLIENT_VERSION\":\"")
                            .unwrap_or_else(|| self.web_client_version.clone());
                    if visitor_data.is_some() {
                        return Ok(SessionInfo {
                            visitor_data,
                            api_key,
                            web_client_version,
                        });
                    }
                }
                Err(err) => {
                    if first_error.is_none() {
                        first_error = Some(err);
                    }
                }
            }
        }

        if let Some(err) = first_error {
            return Err(err);
        }
        Err(CoreError::Parse(
            "could not extract visitorData from YouTube pages".into(),
        ))
    }

    /// Calls `/search` for a validated query and filter.
    pub fn search(&self, query: &str, filter: SearchFilter) -> CoreResult<Value> {
        let query = query.trim();
        if query.is_empty() {
            return Err(CoreError::InvalidInput("search query is empty".into()));
        }
        if query.chars().count() > 512 {
            return Err(CoreError::InvalidInput(
                "search query is too long (max 512 characters)".into(),
            ));
        }

        let session = self.session();
        let mut fields = Map::new();
        fields.insert("query".into(), Value::String(query.to_string()));
        if let Some(params) = filter.params() {
            fields.insert("params".into(), Value::String(params.to_string()));
        }

        let response = self.post_web("search", fields, &session)?;
        self.remember_visitor_data(&response);
        Ok(response)
    }

    /// Calls `/browse` for the public YouTube Music home feed.
    pub fn home(&self) -> CoreResult<Value> {
        let session = self.session();
        let mut fields = Map::new();
        fields.insert("browseId".into(), Value::String("FEmusic_home".to_string()));
        let response = self.post_web("browse", fields, &session)?;
        self.remember_visitor_data(&response);
        Ok(response)
    }

    /// Calls `/browse` for an album, playlist, or artist id.
    pub fn browse(&self, browse_id: &str) -> CoreResult<Value> {
        let browse_id = browse_id.trim();
        if browse_id.is_empty()
            || browse_id.len() > 128
            || !browse_id
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
        {
            return Err(CoreError::InvalidInput("invalid browse id".into()));
        }
        let session = self.session();
        let mut fields = Map::new();
        fields.insert("browseId".into(), Value::String(browse_id.to_string()));
        let response = self.post_web("browse", fields, &session)?;
        self.remember_visitor_data(&response);
        Ok(response)
    }

    /// Calls `/next` for the autoplay radio queue seeded by `video_id`.
    pub fn next(&self, video_id: &str) -> CoreResult<Value> {
        validate_video_id(video_id)?;
        let session = self.session();
        let fields = serde_json::json!({
            "videoId": video_id,
            "playlistId": format!("RDAMVM{video_id}"),
            "isAudioOnly": true,
            "enablePersistentPlaylistPanel": true,
        });
        let fields = fields
            .as_object()
            .cloned()
            .ok_or_else(|| CoreError::Parse("next payload is not an object".into()))?;
        let response = self.post_web("next", fields, &session)?;
        self.remember_visitor_data(&response);
        Ok(response)
    }

    /// Resolves the best direct audio stream for a video id by trying the
    /// anonymous player clients that currently return playable URLs.
    pub fn resolve_stream(&self, video_id: &str) -> CoreResult<StreamInfo> {
        self.resolve_stream_with_preference(video_id, false)
    }

    /// Resolves a direct audio stream, optionally preferring MP4/AAC so the
    /// downloaded file can carry embedded tags/lyrics.
    pub fn resolve_stream_with_preference(
        &self,
        video_id: &str,
        prefer_mp4: bool,
    ) -> CoreResult<StreamInfo> {
        validate_video_id(video_id)?;
        let session = self.session();

        let clients = [
            PlayerClient::visionos(
                &self.language,
                &self.region,
                session.visitor_data.as_deref(),
            ),
            PlayerClient::android_vr(
                &self.language,
                &self.region,
                session.visitor_data.as_deref(),
            ),
        ];

        let mut errors: Vec<String> = Vec::new();
        for client in &clients {
            match self.post_player(client, video_id, &session.api_key) {
                Ok(response) => match parse_stream_with_preference(video_id, &response, prefer_mp4)
                {
                    Ok(mut stream) => {
                        stream.source = format!("innertube:{}", client.name);
                        return Ok(stream);
                    }
                    Err(err) => errors.push(format!("{}: {}", client.name, err)),
                },
                Err(err) => errors.push(format!("{}: {}", client.name, err)),
            }
        }

        Err(CoreError::Api(format!(
            "could not resolve a direct audio stream for `{video_id}` ({})",
            errors.join("; ")
        )))
    }

    /// Opens a streaming GET for a resolved media URL.
    pub fn get_media_stream(&self, url: &str) -> CoreResult<reqwest::blocking::Response> {
        // googlevideo URLs are self-authenticating; send only the client's
        // default user agent rather than API-specific headers.
        self.http.get_stream(url, &HeaderMap::new())
    }

    fn post_web(
        &self,
        endpoint: &str,
        fields: Map<String, Value>,
        session: &SessionInfo,
    ) -> CoreResult<Value> {
        if !endpoint
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_')
        {
            return Err(CoreError::InvalidInput("invalid API endpoint".into()));
        }

        let url = format!("{BASE_URL}/{endpoint}?alt=json&key={}", session.api_key);
        let headers = headers_from(&[
            ("Origin", MUSIC_ORIGIN),
            ("Referer", "https://music.youtube.com/"),
            ("Accept-Language", &format!("{},en;q=0.8", self.language)),
            ("X-YouTube-Client-Name", CLIENT_NUMERIC_ID),
            ("X-YouTube-Client-Version", &session.web_client_version),
        ]);
        let context = serde_json::json!({
            "client": {
                "clientName": CLIENT_NAME,
                "clientVersion": session.web_client_version,
                "hl": self.language,
                "gl": self.region,
                "userAgent": USER_AGENT,
                "originalUrl": "https://music.youtube.com/",
                "platform": "DESKTOP"
            },
            "user": {},
            "request": { "useSsl": true }
        });
        let mut payload = Map::new();
        payload.insert("context".into(), context);
        for (key, value) in fields {
            payload.insert(key, value);
        }
        self.http.post_json(&url, &headers, &Value::Object(payload))
    }

    fn post_player(
        &self,
        client: &PlayerClient,
        video_id: &str,
        api_key: &str,
    ) -> CoreResult<Value> {
        let url = format!("{PLAYER_BASE_URL}/player?alt=json&key={api_key}");
        let mut headers = client.headers();

        let mut client_obj = Map::new();
        client_obj.insert("clientName".into(), Value::String(client.name.into()));
        client_obj.insert(
            "clientVersion".into(),
            Value::String(client.client_version.into()),
        );
        client_obj.insert("hl".into(), Value::String(self.language.clone()));
        client_obj.insert("gl".into(), Value::String(self.region.clone()));
        for (key, value) in client.extra_client_fields() {
            client_obj.insert(key.into(), value);
        }
        if let Some(visitor) = &client.visitor_data {
            client_obj.insert("visitorData".into(), Value::String(visitor.clone()));
            if let Ok(name) = HeaderName::from_bytes(b"x-goog-visitor-id") {
                if let Ok(value) = HeaderValue::from_str(visitor) {
                    headers.insert(name, value);
                }
            }
        }

        let payload = serde_json::json!({
            "context": {
                "client": Value::Object(client_obj),
                "user": {},
                "request": { "useSsl": true }
            },
            "videoId": video_id,
            "contentCheckOk": true,
            "racyCheckOk": true,
            "playbackContext": {
                "contentPlaybackContext": {
                    "html5Preference": "HTML5_PREF_WANTS"
                }
            }
        });
        self.http.post_json(&url, &headers, &payload)
    }
}

struct PlayerClient {
    name: &'static str,
    client_version: &'static str,
    user_agent: &'static str,
    numeric_id: &'static str,
    device_make: &'static str,
    device_model: &'static str,
    os_name: &'static str,
    os_version: &'static str,
    android_sdk: Option<i64>,
    visitor_data: Option<String>,
}

impl PlayerClient {
    fn visionos(language: &str, region: &str, visitor_data: Option<&str>) -> Self {
        let _ = (language, region);
        Self {
            name: "VISIONOS",
            client_version: "1.02",
            user_agent: VISIONOS_USER_AGENT,
            numeric_id: "101",
            device_make: "Apple",
            device_model: "RealityDevice17,1",
            os_name: "visionOS",
            os_version: "26.5.23O471",
            android_sdk: None,
            visitor_data: visitor_data.map(str::to_string),
        }
    }

    fn android_vr(language: &str, region: &str, visitor_data: Option<&str>) -> Self {
        let _ = (language, region);
        Self {
            name: "ANDROID_VR",
            client_version: "1.65.10",
            user_agent: ANDROID_VR_USER_AGENT,
            numeric_id: "28",
            device_make: "Oculus",
            device_model: "Quest 3",
            os_name: "Android",
            os_version: "12L",
            android_sdk: Some(32),
            visitor_data: visitor_data.map(str::to_string),
        }
    }

    fn extra_client_fields(&self) -> Vec<(&'static str, Value)> {
        let mut fields = vec![
            ("deviceMake", Value::String(self.device_make.into())),
            ("deviceModel", Value::String(self.device_model.into())),
            ("osName", Value::String(self.os_name.into())),
            ("osVersion", Value::String(self.os_version.into())),
            ("userAgent", Value::String(self.user_agent.into())),
        ];
        if let Some(sdk) = self.android_sdk {
            fields.push(("androidSdkVersion", Value::Number(sdk.into())));
        }
        fields
    }

    fn headers(&self) -> HeaderMap {
        headers_from(&[
            ("X-YouTube-Client-Name", self.numeric_id),
            ("X-YouTube-Client-Version", self.client_version),
            ("User-Agent", self.user_agent),
            ("Origin", YOUTUBE_ORIGIN),
            ("Referer", "https://www.youtube.com/"),
        ])
    }
}

/// Validates a YouTube video id (11 characters in practice, but keep a safe
/// bounded alphanumeric/`-`/`_` check).
pub fn validate_video_id(video_id: &str) -> CoreResult<()> {
    let trimmed = video_id.trim();
    if trimmed.is_empty()
        || trimmed.len() > 32
        || !trimmed
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err(CoreError::InvalidInput("invalid video id".into()));
    }
    Ok(())
}

fn extract_js_string(html: &str, marker: &str) -> Option<String> {
    let start = html.find(marker)? + marker.len();
    let rest = &html[start..];
    let end = rest.find('"')?;
    let value = &rest[..end];
    if value.is_empty() {
        None
    } else {
        Some(value.to_string())
    }
}

fn sanitize_locale_part(input: &str, default: &str, max_len: usize, uppercase: bool) -> String {
    let cleaned: String = input
        .trim()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .take(max_len)
        .collect();
    if cleaned.is_empty() {
        default.to_string()
    } else if uppercase {
        cleaned.to_ascii_uppercase()
    } else {
        cleaned.to_ascii_lowercase()
    }
}

fn client_version_for_today() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    let days = secs.div_euclid(86_400);
    let (year, month, day) = civil_from_days(days);
    format!("1.{year:04}{month:02}{day:02}.01.00")
}

/// Converts days since Unix epoch to a Gregorian (year, month, day).
fn civil_from_days(days: i64) -> (i64, u32, u32) {
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if m <= 2 { y + 1 } else { y };
    (year, m as u32, d as u32)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_video_ids() {
        assert!(validate_video_id("dQw4w9WgXcQ").is_ok());
        assert!(validate_video_id("").is_err());
        assert!(validate_video_id("../etc/passwd").is_err());
        assert!(validate_video_id("abc def").is_err());
    }

    #[test]
    fn extracts_js_string_values() {
        let html = r#"x"VISITOR_DATA":"Cgs%3D%3D","INNERTUBE_API_KEY":"KEY123","INNERTUBE_CLIENT_VERSION":"1.20261213.16.00""#;
        assert_eq!(
            extract_js_string(html, "\"VISITOR_DATA\":\""),
            Some("Cgs%3D%3D".to_string())
        );
        assert_eq!(
            extract_js_string(html, "\"INNERTUBE_API_KEY\":\""),
            Some("KEY123".to_string())
        );
        assert_eq!(
            extract_js_string(html, "\"INNERTUBE_CLIENT_VERSION\":\""),
            Some("1.20261213.16.00".to_string())
        );
        assert_eq!(extract_js_string(html, "\"MISSING\":\""), None);
    }

    #[test]
    fn converts_known_epoch_days() {
        assert_eq!(civil_from_days(0), (1970, 1, 1));
        assert_eq!(civil_from_days(19_723), (2024, 1, 1));
    }

    #[test]
    fn builds_todays_client_version_shape() {
        let version = client_version_for_today();
        assert!(version.starts_with("1."));
        assert_eq!(version.len(), "1.20261222.01.00".len());
    }

    #[test]
    fn player_clients_carry_visitor_and_headers() {
        let client = PlayerClient::visionos("en", "US", Some("VISITOR"));
        assert_eq!(client.name, "VISIONOS");
        let headers = client.headers();
        assert_eq!(
            headers
                .get("x-youtube-client-name")
                .map(|v| v.to_str().unwrap()),
            Some("101")
        );
        assert!(client.visitor_data.is_some());

        let vr = PlayerClient::android_vr("en", "US", None);
        assert_eq!(vr.name, "ANDROID_VR");
        assert_eq!(
            vr.headers()
                .get("x-youtube-client-version")
                .map(|v| v.to_str().unwrap()),
            Some("1.65.10")
        );
    }
}
