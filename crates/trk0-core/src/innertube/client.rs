//! InnerTube HTTP client for YouTube Music's public metadata API.
//!
//! Search and browsing use the public `WEB_REMIX` music client. InnerTube is
//! metadata-only: it never resolves audio streams (the anonymous player
//! endpoint is bot-gated and returns `LOGIN_REQUIRED` from many networks).
//! No account, secret, or hosted extension is required.

use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use serde_json::{Map, Value};

use crate::error::{CoreError, CoreResult};
use crate::http::{headers_from, HttpClient};
use crate::innertube::parse::SearchFilter;

const MUSIC_ORIGIN: &str = "https://music.youtube.com";
const YOUTUBE_ORIGIN: &str = "https://www.youtube.com";
const BASE_URL: &str = "https://music.youtube.com/youtubei/v1";
const DEFAULT_API_KEY: &str = "AIzaSyC9XL3ZjWddXya6X74dJoCTL-WEYFDNX30";
const CLIENT_NAME: &str = "WEB_REMIX";
const CLIENT_NUMERIC_ID: &str = "67";
const USER_AGENT: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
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
}
