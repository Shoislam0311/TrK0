//! InnerTube HTTP client for YouTube Music's metadata, lyrics and playback API.
//!
//! Search, browsing and the home feed use the public `WEB_REMIX` client.
//! When the user signs in with a YouTube Music cookie (`SAPISIDHASH` auth from
//! `SAPISID` / `__Secure-3PAPISID`), the player client cascade (`VISIONOS`,
//! `ANDROID_VR`, `TVHTML5`, ...) resolves exact YouTube audio for that account.
//! No baked-in account, secret, or hosted extension is required.

use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use reqwest::header::{HeaderMap, HeaderName, HeaderValue};
use serde_json::{Map, Value};

use crate::error::{CoreError, CoreResult};
use crate::http::{headers_from, HttpClient};
use crate::innertube::parse::SearchFilter;
use crate::models::StreamInfo;

const MUSIC_ORIGIN: &str = "https://music.youtube.com";
const YOUTUBE_ORIGIN: &str = "https://www.youtube.com";
const BASE_URL: &str = "https://music.youtube.com/youtubei/v1";
const DEFAULT_API_KEY: &str = "AIzaSyC9XL3ZjWddXya6X74dJoCTL-WEYFDNX30";
const CLIENT_NAME: &str = "WEB_REMIX";
const CLIENT_NUMERIC_ID: &str = "67";
const USER_AGENT: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const WEB_FIREFOX_UA: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0";
const HOME_PAGE_MAX_BYTES: u64 = 8 * 1024 * 1024;
const SOCS_COOKIE: &str = "SOCS=CAISEw";

#[derive(Debug, Clone)]
struct SessionInfo {
    visitor_data: Option<String>,
    api_key: String,
    web_client_version: String,
}

#[derive(Debug, Clone)]
struct AuthInfo {
    cookie: String,
    sapisid: String,
    visitor_data: Option<String>,
}

/// One InnerTube client identity used for `/player` and auxiliary endpoints.
#[derive(Debug, Clone, Copy)]
struct PlayerClient {
    client_name: &'static str,
    client_version: &'static str,
    client_id: &'static str,
    user_agent: &'static str,
    os_name: Option<&'static str>,
    os_version: Option<&'static str>,
    device_make: Option<&'static str>,
    device_model: Option<&'static str>,
    android_sdk_version: Option<&'static str>,
    login_supported: bool,
    login_required: bool,
    use_signature_timestamp: bool,
}

const CLIENT_WEB_REMIX: PlayerClient = PlayerClient {
    client_name: "WEB_REMIX",
    client_version: "1.20260213.01.00",
    client_id: "67",
    user_agent: WEB_FIREFOX_UA,
    os_name: None,
    os_version: None,
    device_make: None,
    device_model: None,
    android_sdk_version: None,
    login_supported: true,
    login_required: false,
    use_signature_timestamp: true,
};

const CLIENT_VISIONOS: PlayerClient = PlayerClient {
    client_name: "VISIONOS",
    client_version: "0.1",
    client_id: "101",
    user_agent:
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
    os_name: Some("visionOS"),
    os_version: Some("1.3.21O771"),
    device_make: Some("Apple"),
    device_model: Some("RealityDevice14,1"),
    android_sdk_version: None,
    login_supported: false,
    login_required: false,
    use_signature_timestamp: false,
};

const CLIENT_ANDROID_VR_1_65_10: PlayerClient = PlayerClient {
    client_name: "ANDROID_VR",
    client_version: "1.65.10",
    client_id: "28",
    user_agent:
        "com.google.android.apps.youtube.vr.oculus/1.65.10 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip",
    os_name: Some("Android"),
    os_version: Some("12L"),
    device_make: Some("Oculus"),
    device_model: Some("Quest 3"),
    android_sdk_version: Some("32"),
    login_supported: false,
    login_required: false,
    use_signature_timestamp: false,
};

const CLIENT_TVHTML5: PlayerClient = PlayerClient {
    client_name: "TVHTML5",
    client_version: "7.20260213.00.00",
    client_id: "7",
    user_agent:
        "Mozilla/5.0(SMART-TV; Linux; Tizen 4.0.0.2) AppleWebkit/605.1.15 (KHTML, like Gecko) SamsungBrowser/9.2 TV Safari/605.1.15",
    os_name: None,
    os_version: None,
    device_make: None,
    device_model: None,
    android_sdk_version: None,
    login_supported: true,
    login_required: true,
    use_signature_timestamp: true,
};

const CLIENT_ANDROID_VR_1_43_32: PlayerClient = PlayerClient {
    client_name: "ANDROID_VR",
    client_version: "1.43.32",
    client_id: "28",
    user_agent:
        "com.google.android.apps.youtube.vr.oculus/1.43.32 (Linux; U; Android 12; en_US; Quest 3; Build/SQ3A.220605.009.A1; Cronet/107.0.5284.2)",
    os_name: Some("Android"),
    os_version: Some("12"),
    device_make: Some("Oculus"),
    device_model: Some("Quest 3"),
    android_sdk_version: Some("32"),
    login_supported: false,
    login_required: false,
    use_signature_timestamp: false,
};

const CLIENT_IPADOS: PlayerClient = PlayerClient {
    client_name: "IOS",
    client_version: "21.03.3",
    client_id: "5",
    user_agent:
        "com.google.ios.youtube/21.03.3 (iPad7,6; U; CPU iPadOS 17_7_10 like Mac OS X; en-US)",
    os_name: Some("iPadOS"),
    os_version: Some("17.7.10.21H450"),
    device_make: Some("Apple"),
    device_model: Some("iPad7,6"),
    android_sdk_version: None,
    login_supported: false,
    login_required: false,
    use_signature_timestamp: false,
};

const CLIENT_IOS: PlayerClient = PlayerClient {
    client_name: "IOS",
    client_version: "21.03.1",
    client_id: "5",
    user_agent: "com.google.ios.youtube/21.03.1 (iPhone16,2; U; CPU iOS 18_2 like Mac OS X;)",
    os_name: None,
    os_version: Some("18.2.22C152"),
    device_make: None,
    device_model: None,
    android_sdk_version: None,
    login_supported: false,
    login_required: false,
    use_signature_timestamp: false,
};

const CLIENT_WEB_CREATOR: PlayerClient = PlayerClient {
    client_name: "WEB_CREATOR",
    client_version: "1.20260213.00.00",
    client_id: "62",
    user_agent: WEB_FIREFOX_UA,
    os_name: None,
    os_version: None,
    device_make: None,
    device_model: None,
    android_sdk_version: None,
    login_supported: true,
    login_required: true,
    use_signature_timestamp: true,
};

const CLIENT_ANDROID_MUSIC: PlayerClient = PlayerClient {
    client_name: "ANDROID_MUSIC",
    client_version: "7.21.50",
    client_id: "67",
    user_agent: "com.google.android.apps.youtube.music/7.21.50 (Linux; U; Android 14) gzip",
    os_name: Some("Android"),
    os_version: Some("14"),
    device_make: None,
    device_model: None,
    android_sdk_version: Some("34"),
    login_supported: false,
    login_required: false,
    use_signature_timestamp: false,
};

/// InnerTube client bound to a language/region pair.
pub struct InnerTubeClient {
    http: HttpClient,
    language: String,
    region: String,
    web_client_version: String,
    session: Mutex<Option<SessionInfo>>,
    auth: Mutex<Option<AuthInfo>>,
    /// Anonymous (cookie-less) visitor id for clients that reject an
    /// account-bound visitor id (VISIONOS answers HTTP 400 to one).
    anon_visitor: Mutex<Option<String>>,
    signature_timestamp: Mutex<Option<i32>>,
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
            auth: Mutex::new(None),
            anon_visitor: Mutex::new(None),
            signature_timestamp: Mutex::new(None),
        })
    }

    /// Stores a signed-in YouTube Music cookie for authenticated requests.
    pub fn set_youtube_auth(
        &self,
        cookie: &str,
        visitor_data: Option<&str>,
        _data_sync_id: Option<&str>,
    ) -> CoreResult<()> {
        let cookie = cookie.trim();
        if cookie.is_empty() || cookie.len() > 65_536 {
            return Err(CoreError::InvalidInput(
                "YouTube cookie is empty or too large".into(),
            ));
        }
        // The cookie becomes a request header; reject control characters so a
        // pasted multi-line value fails loudly instead of being dropped.
        if cookie.chars().any(|c| c.is_control()) {
            return Err(CoreError::InvalidInput(
                "YouTube cookie contains control characters".into(),
            ));
        }
        let Some(sapisid) = extract_sapisid(cookie) else {
            return Err(CoreError::InvalidInput(
                "YouTube cookie is missing SAPISID or __Secure-3PAPISID".into(),
            ));
        };
        let visitor_data = visitor_data
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_string);
        if let Ok(mut guard) = self.auth.lock() {
            *guard = Some(AuthInfo {
                cookie: cookie.to_string(),
                sapisid,
                visitor_data,
            });
        }
        // Drop the cached session so metadata/home requests use the signed-in
        // homepage bootstrap (account-bound visitor data).
        if let Ok(mut guard) = self.session.lock() {
            *guard = None;
        }
        Ok(())
    }

    /// Clears the stored YouTube Music session.
    pub fn clear_youtube_auth(&self) {
        if let Ok(mut guard) = self.auth.lock() {
            *guard = None;
        }
        if let Ok(mut guard) = self.session.lock() {
            *guard = None;
        }
    }

    /// Whether a signed-in YouTube Music session is configured.
    pub fn has_youtube_auth(&self) -> bool {
        self.auth
            .lock()
            .map(|guard| guard.is_some())
            .unwrap_or(false)
    }

    fn auth_snapshot(&self) -> Option<AuthInfo> {
        self.auth.lock().ok().and_then(|guard| guard.clone())
    }

    /// Client version string included in web requests (diagnostics/tests).
    pub fn client_version(&self) -> &str {
        &self.web_client_version
    }

    /// Returns the current session, fetching homepage metadata once to obtain
    /// `visitorData`, the public API key, and the current web client version.
    /// Failures return baked-in defaults instead of failing callers.
    fn session(&self) -> SessionInfo {
        if let Ok(guard) = self.session.lock() {
            if let Some(existing) = guard.as_ref() {
                return self.with_auth_visitor(existing.clone());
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
        self.with_auth_visitor(session)
    }

    fn with_auth_visitor(&self, mut session: SessionInfo) -> SessionInfo {
        if let Some(auth) = self.auth_snapshot() {
            if auth.visitor_data.is_some() {
                session.visitor_data = auth.visitor_data;
            }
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
                    // Keep the newest visitor id; a signed-in browse/profile
                    // response can rotate it to the account-bound value.
                    session.visitor_data = Some(visitor_data.to_string());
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

    /// Returns a cookie-less `visitorData` for streaming clients that reject
    /// account credentials. VISIONOS answers HTTP 400 ("Precondition check
    /// failed") when given the account-bound visitor id but mints full direct
    /// audio URLs with the anonymous one.
    fn anonymous_visitor(&self) -> Option<String> {
        if let Ok(guard) = self.anon_visitor.lock() {
            if let Some(existing) = guard.as_ref() {
                return Some(existing.clone());
            }
        }
        let visitor = self.fetch_visitor_data().or_else(|| {
            if self.has_youtube_auth() {
                None
            } else {
                self.session
                    .lock()
                    .ok()
                    .and_then(|guard| guard.as_ref().and_then(|s| s.visitor_data.clone()))
            }
        });
        if let Some(value) = visitor.as_ref() {
            if let Ok(mut guard) = self.anon_visitor.lock() {
                *guard = Some(value.clone());
            }
        }
        visitor
    }

    /// Fetches the anonymous bootstrap HTML (no cookies) to read its visitor id.
    fn fetch_visitor_data(&self) -> Option<String> {
        let headers = headers_from(&[
            ("Accept-Language", &format!("{},en;q=0.8", self.language)),
            ("Accept", "text/html,application/xhtml+xml"),
        ]);
        for url in [format!("{MUSIC_ORIGIN}/"), format!("{YOUTUBE_ORIGIN}/")] {
            if let Ok(html) = self.http.get_text(&url, &headers) {
                if let Some(visitor) = extract_js_string(&html, "\"VISITOR_DATA\":\"")
                    .or_else(|| extract_js_string(&html, "\"visitorData\":\""))
                {
                    return Some(visitor);
                }
            }
        }
        None
    }

    fn fetch_session(&self) -> CoreResult<SessionInfo> {
        let mut headers = headers_from(&[
            ("Accept-Language", &format!("{},en;q=0.8", self.language)),
            ("Accept", "text/html,application/xhtml+xml"),
        ]);
        if let Some(auth) = self.auth_snapshot() {
            insert_header(&mut headers, "Cookie", &auth.cookie);
        }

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

    /// Calls `/browse` with a home-feed continuation token to load more shelves.
    pub fn home_continuation(&self, token: &str) -> CoreResult<Value> {
        let token = token.trim();
        if token.is_empty() || token.len() > 4096 || !token.chars().all(|c| c.is_ascii_graphic()) {
            return Err(CoreError::InvalidInput("invalid continuation token".into()));
        }
        let session = self.session();
        let mut fields = Map::new();
        fields.insert("continuation".into(), Value::String(token.to_string()));
        let response = self.post_web("browse", fields, &session)?;
        self.remember_visitor_data(&response);
        Ok(response)
    }

    /// Calls `/browse` for an album, playlist, or artist id.
    pub fn browse(&self, browse_id: &str) -> CoreResult<Value> {
        self.browse_with_params(browse_id, None)
    }

    /// Calls `/browse` with optional InnerTube `params` (e.g. artist "More"
    /// shelf endpoints for albums, singles and videos).
    pub fn browse_with_params(
        &self,
        browse_id: &str,
        params: Option<&str>,
    ) -> CoreResult<Value> {
        let browse_id = browse_id.trim();
        if browse_id.is_empty()
            || browse_id.len() > 128
            || !browse_id
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
        {
            return Err(CoreError::InvalidInput("invalid browse id".into()));
        }
        let params = params.map(str::trim).filter(|p| !p.is_empty());
        if let Some(params) = params {
            if params.len() > 512 || !params.chars().all(|c| c.is_ascii_graphic()) {
                return Err(CoreError::InvalidInput("invalid browse params".into()));
            }
        }
        let session = self.session();
        let mut fields = Map::new();
        fields.insert("browseId".into(), Value::String(browse_id.to_string()));
        if let Some(params) = params {
            fields.insert("params".into(), Value::String(params.to_string()));
        }
        let response = self.post_web("browse", fields, &session)?;
        self.remember_visitor_data(&response);
        Ok(response)
    }

    /// Calls `/browse` with a continuation token for a paginated shelf/list.
    pub fn browse_continuation(&self, token: &str) -> CoreResult<Value> {
        self.home_continuation(token)
    }

    /// Calls `/next` with the YouTube Music auto-radio playlist (`RDAMVM…`)
    /// for a seed video id and returns the queue response.
    pub fn related(&self, video_id: &str) -> CoreResult<Value> {
        validate_video_id(video_id)?;
        let session = self.session();
        let mut fields = Map::new();
        fields.insert("videoId".into(), Value::String(video_id.to_string()));
        fields.insert(
            "playlistId".into(),
            Value::String(format!("RDAMVM{video_id}")),
        );
        let response = self.post_web("next", fields, &session)?;
        self.remember_visitor_data(&response);
        Ok(response)
    }

    /// Calls `account/account_menu` and returns the signed-in profile page.
    pub fn account(&self) -> CoreResult<Value> {
        let session = self.session();
        let response = self.post_web("account/account_menu", Map::new(), &session)?;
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
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '/')
            || endpoint.is_empty()
            || endpoint.len() > 128
            || endpoint.starts_with('/')
            || endpoint.ends_with('/')
            || endpoint.contains("//")
        {
            return Err(CoreError::InvalidInput("invalid API endpoint".into()));
        }

        let auth = self.auth_snapshot();
        let url = format!("{BASE_URL}/{endpoint}?alt=json&key={}", session.api_key);
        let mut headers = headers_from(&[
            ("Origin", MUSIC_ORIGIN),
            ("Referer", "https://music.youtube.com/"),
            ("X-Origin", MUSIC_ORIGIN),
            ("X-Goog-Api-Format-Version", "1"),
            ("Accept-Language", &format!("{},en;q=0.8", self.language)),
            ("X-YouTube-Client-Name", CLIENT_NUMERIC_ID),
            ("X-YouTube-Client-Version", &session.web_client_version),
        ]);
        if let Some(visitor) = session.visitor_data.as_deref() {
            insert_header(&mut headers, "X-Goog-Visitor-Id", visitor);
        }
        if let Some(auth) = auth.as_ref() {
            insert_header(&mut headers, "Cookie", &auth.cookie);
            insert_header(
                &mut headers,
                "Authorization",
                &sapisidhash(&auth.sapisid, MUSIC_ORIGIN),
            );
            insert_header(&mut headers, "X-Goog-AuthUser", "0");
        }
        let mut client = Map::new();
        client.insert("clientName".into(), Value::String(CLIENT_NAME.into()));
        client.insert(
            "clientVersion".into(),
            Value::String(session.web_client_version.clone()),
        );
        client.insert("hl".into(), Value::String(self.language.clone()));
        client.insert("gl".into(), Value::String(self.region.clone()));
        client.insert("userAgent".into(), Value::String(USER_AGENT.into()));
        client.insert(
            "originalUrl".into(),
            Value::String("https://music.youtube.com/".into()),
        );
        client.insert("platform".into(), Value::String("DESKTOP".into()));
        if let Some(visitor) = session.visitor_data.as_deref() {
            client.insert("visitorData".into(), Value::String(visitor.to_string()));
        }
        let context = serde_json::json!({
            "client": Value::Object(client),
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

    /// Calls an InnerTube endpoint with a specific client identity.
    /// Calls an InnerTube endpoint with a specific client identity. Account
    /// cookies and `SAPISIDHASH` headers are only sent to `login_supported`
    /// clients; clients that reject login credentials (VISIONOS/ANDROID_VR)
    /// rely on the anonymous `visitorData` instead.
    #[allow(clippy::too_many_arguments)]
    fn post_client(
        &self,
        endpoint: &str,
        fields: Map<String, Value>,
        client: &PlayerClient,
        session: &SessionInfo,
        auth: Option<&AuthInfo>,
        use_login: bool,
        visitor_override: Option<&str>,
    ) -> CoreResult<Value> {
        if !endpoint
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_')
        {
            return Err(CoreError::InvalidInput("invalid API endpoint".into()));
        }
        let version = if client.client_name == CLIENT_NAME {
            session.web_client_version.as_str()
        } else {
            client.client_version
        };
        let login = use_login && client.login_supported && auth.is_some();
        let visitor = visitor_override.or(session.visitor_data.as_deref());
        let url = format!(
            "{BASE_URL}/{endpoint}?prettyPrint=false&key={}",
            session.api_key
        );
        let mut headers = headers_from(&[
            ("Origin", MUSIC_ORIGIN),
            ("Referer", "https://music.youtube.com/"),
            ("X-Origin", MUSIC_ORIGIN),
            ("X-Goog-Api-Format-Version", "1"),
            ("Accept-Language", &format!("{},en;q=0.8", self.language)),
            ("X-YouTube-Client-Name", client.client_id),
            ("X-YouTube-Client-Version", version),
            ("User-Agent", client.user_agent),
        ]);
        if let Some(visitor) = visitor {
            insert_header(&mut headers, "X-Goog-Visitor-Id", visitor);
        }
        if login {
            if let Some(auth) = auth {
                insert_header(&mut headers, "Cookie", &auth.cookie);
                insert_header(
                    &mut headers,
                    "Authorization",
                    &sapisidhash(&auth.sapisid, MUSIC_ORIGIN),
                );
                insert_header(&mut headers, "X-Goog-AuthUser", "0");
            }
        }
        let mut client_map = Map::new();
        client_map.insert(
            "clientName".into(),
            Value::String(client.client_name.into()),
        );
        client_map.insert("clientVersion".into(), Value::String(version.into()));
        if let Some(value) = client.os_name {
            client_map.insert("osName".into(), Value::String(value.into()));
        }
        if let Some(value) = client.os_version {
            client_map.insert("osVersion".into(), Value::String(value.into()));
        }
        if let Some(value) = client.device_make {
            client_map.insert("deviceMake".into(), Value::String(value.into()));
        }
        if let Some(value) = client.device_model {
            client_map.insert("deviceModel".into(), Value::String(value.into()));
        }
        if let Some(value) = client.android_sdk_version {
            client_map.insert("androidSdkVersion".into(), Value::String(value.into()));
        }
        client_map.insert("gl".into(), Value::String(self.region.clone()));
        client_map.insert("hl".into(), Value::String(self.language.clone()));
        if let Some(visitor) = visitor {
            client_map.insert("visitorData".into(), Value::String(visitor.to_string()));
        }
        let context = serde_json::json!({
            "client": Value::Object(client_map),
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

    /// Resolves a YouTube Music player stream using EchoMusic's client cascade.
    pub fn resolve_youtube_stream(
        &self,
        video_id: &str,
        prefer_mp4: bool,
    ) -> CoreResult<StreamInfo> {
        validate_video_id(video_id)?;
        let session = self.session();
        let auth = self.auth_snapshot();
        let has_auth = auth.is_some();
        let clients = player_clients(has_auth);
        let anon_visitor = has_auth.then(|| self.anonymous_visitor()).flatten();
        let mut errors: Vec<String> = Vec::new();
        let mut fallback_stream: Option<StreamInfo> = None;
        let mut signature_timestamp: Option<Option<i32>> = None;

        for client in clients {
            if client.login_required && !has_auth {
                continue;
            }
            let visitor_override = if client.login_supported {
                None
            } else {
                anon_visitor.as_deref()
            };
            let mut fields = Map::new();
            fields.insert("videoId".into(), Value::String(video_id.to_string()));
            fields.insert("contentCheckOk".into(), Value::Bool(true));
            fields.insert("racyCheckOk".into(), Value::Bool(true));
            if client.use_signature_timestamp {
                let sts = *signature_timestamp
                    .get_or_insert_with(|| self.fetch_signature_timestamp(video_id));
                if let Some(sts) = sts {
                    fields.insert(
                        "playbackContext".into(),
                        serde_json::json!({
                            "contentPlaybackContext": { "signatureTimestamp": sts }
                        }),
                    );
                }
            }
            let response = match self.post_client(
                "player",
                fields,
                &client,
                &session,
                auth.as_ref(),
                true,
                visitor_override,
            ) {
                Ok(response) => response,
                Err(err) => {
                    errors.push(format!("{}: {err}", client.client_name));
                    continue;
                }
            };
            let status = response
                .pointer("/playabilityStatus/status")
                .and_then(Value::as_str)
                .unwrap_or("UNKNOWN");
            if status != "OK" {
                let reason = response
                    .pointer("/playabilityStatus/reason")
                    .and_then(Value::as_str)
                    .unwrap_or("");
                errors.push(format!("{}: {status} {reason}", client.client_name));
                continue;
            }
            match parse_player_stream(&response, video_id, prefer_mp4) {
                Some(stream) => {
                    if prefer_mp4 && stream.mime_type != "audio/mp4" {
                        if fallback_stream.is_none() {
                            fallback_stream = Some(stream);
                        }
                        errors.push(format!("{}: no MP4 audio", client.client_name));
                        continue;
                    }
                    return Ok(stream);
                }
                None => errors.push(format!("{}: no direct audio formats", client.client_name)),
            }
        }

        if let Some(stream) = fallback_stream {
            return Ok(stream);
        }
        Err(CoreError::NotFound(format!(
            "no playable stream ({})",
            errors.join("; ")
        )))
    }

    /// Fetches timed (LRC) or plain lyrics from YouTube Music for a video id.
    pub fn lyrics(&self, video_id: &str) -> CoreResult<Option<String>> {
        validate_video_id(video_id)?;
        let session = self.session();
        let auth = self.auth_snapshot();
        let mut fields = Map::new();
        fields.insert("videoId".into(), Value::String(video_id.to_string()));
        let next = self.post_web("next", fields, &session)?;
        let Some(browse_id) = find_lyrics_browse_id(&next) else {
            return Ok(None);
        };

        let mut browse_fields = Map::new();
        browse_fields.insert("browseId".into(), Value::String(browse_id.clone()));
        if let Ok(value) = self.post_client(
            "browse",
            browse_fields.clone(),
            &CLIENT_ANDROID_MUSIC,
            &session,
            auth.as_ref(),
            false,
            None,
        ) {
            if let Some(lrc) = parse_timed_lyrics(&value) {
                return Ok(Some(lrc));
            }
            if let Some(plain) = parse_plain_lyrics(&value) {
                return Ok(Some(plain));
            }
        }
        let value = self.post_web("browse", browse_fields, &session)?;
        Ok(parse_plain_lyrics(&value))
    }

    fn fetch_signature_timestamp(&self, video_id: &str) -> Option<i32> {
        if let Ok(guard) = self.signature_timestamp.lock() {
            if let Some(ts) = *guard {
                return Some(ts);
            }
        }
        let headers = headers_from(&[
            ("Accept-Language", &format!("{},en;q=0.8", self.language)),
            ("User-Agent", WEB_FIREFOX_UA),
            ("Cookie", SOCS_COOKIE),
        ]);
        let html = self
            .http
            .get_text(&format!("{YOUTUBE_ORIGIN}/watch?v={video_id}"), &headers)
            .ok()?;
        let mut ts = extract_number_after(&html, "\"STS\":");
        if ts.is_none() {
            if let Some(js_url) = extract_js_url(&html) {
                if let Ok(js) = self.http.get_text(&js_url, &headers) {
                    ts = extract_number_after(&js, "signatureTimestamp:");
                }
            }
        }
        let ts = ts?;
        if let Ok(mut guard) = self.signature_timestamp.lock() {
            *guard = Some(ts);
        }
        Some(ts)
    }
}

fn player_clients(has_auth: bool) -> Vec<PlayerClient> {
    let mut clients = vec![CLIENT_VISIONOS, CLIENT_ANDROID_VR_1_65_10];
    if has_auth {
        clients.push(CLIENT_TVHTML5);
    }
    clients.push(CLIENT_ANDROID_VR_1_43_32);
    clients.push(CLIENT_IPADOS);
    clients.push(CLIENT_IOS);
    if has_auth {
        clients.push(CLIENT_WEB_CREATOR);
    }
    clients.push(CLIENT_WEB_REMIX);
    clients
}

fn parse_player_stream(response: &Value, track_id: &str, prefer_mp4: bool) -> Option<StreamInfo> {
    let expires = response
        .pointer("/streamingData/expiresInSeconds")
        .and_then(value_as_i64)
        .or(Some(21_600));
    let mut best_all: Option<(i64, String, String)> = None;
    let mut best_mp4: Option<(i64, String, String)> = None;
    for key in ["adaptiveFormats", "formats"] {
        let Some(items) = response
            .pointer(&format!("/streamingData/{key}"))
            .and_then(Value::as_array)
        else {
            continue;
        };
        for item in items {
            let Some(url) = item.get("url").and_then(Value::as_str) else {
                continue;
            };
            if !url.starts_with("https://") {
                continue;
            }
            let Some(mime) = item.get("mimeType").and_then(Value::as_str) else {
                continue;
            };
            if !mime.starts_with("audio/") {
                continue;
            }
            let base_mime = mime.split(';').next().unwrap_or(mime).trim().to_lowercase();
            let bitrate = item.get("bitrate").and_then(value_as_i64).unwrap_or(0);
            let candidate = (bitrate, base_mime.clone(), url.to_string());
            if best_all
                .as_ref()
                .is_none_or(|(current, _, _)| bitrate > *current)
            {
                best_all = Some(candidate.clone());
            }
            if base_mime == "audio/mp4"
                && best_mp4
                    .as_ref()
                    .is_none_or(|(current, _, _)| bitrate > *current)
            {
                best_mp4 = Some(candidate);
            }
        }
    }
    let chosen = if prefer_mp4 {
        best_mp4.or(best_all)
    } else {
        best_all
    }?;
    let (bitrate, mime_type, url) = chosen;
    Some(StreamInfo {
        track_id: track_id.to_string(),
        url,
        mime_type,
        bitrate_kbps: (bitrate > 0).then_some(bitrate / 1000),
        expires_in_seconds: expires,
        source: "youtube".to_string(),
        genre: None,
    })
}

fn find_lyrics_browse_id(response: &Value) -> Option<String> {
    fn walk(value: &Value) -> Option<String> {
        match value {
            Value::Object(map) => {
                if let Some(tab) = map.get("tabRenderer") {
                    if find_string_for_key(tab, "pageType") == Some("MUSIC_PAGE_TYPE_TRACK_LYRICS")
                    {
                        if let Some(id) = find_string_for_key(tab, "browseId") {
                            return Some(id.to_string());
                        }
                    }
                }
                for child in map.values() {
                    if let Some(found) = walk(child) {
                        return Some(found);
                    }
                }
                None
            }
            Value::Array(items) => {
                for child in items {
                    if let Some(found) = walk(child) {
                        return Some(found);
                    }
                }
                None
            }
            _ => None,
        }
    }
    walk(response)
}

fn find_string_for_key<'a>(value: &'a Value, key: &str) -> Option<&'a str> {
    match value {
        Value::Object(map) => {
            if let Some(found) = map.get(key).and_then(Value::as_str) {
                return Some(found);
            }
            map.values()
                .find_map(|child| find_string_for_key(child, key))
        }
        Value::Array(items) => items
            .iter()
            .find_map(|child| find_string_for_key(child, key)),
        _ => None,
    }
}

fn find_value_for_key<'a>(value: &'a Value, key: &str) -> Option<&'a Value> {
    match value {
        Value::Object(map) => {
            if let Some(found) = map.get(key) {
                return Some(found);
            }
            map.values()
                .find_map(|child| find_value_for_key(child, key))
        }
        Value::Array(items) => items
            .iter()
            .find_map(|child| find_value_for_key(child, key)),
        _ => None,
    }
}

fn parse_timed_lyrics(response: &Value) -> Option<String> {
    let entries = find_value_for_key(response, "timedLyricsData")?.as_array()?;
    let mut lines: Vec<String> = Vec::new();
    for entry in entries {
        let Some(text) = entry
            .get("lyricLine")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|text| !text.is_empty())
        else {
            continue;
        };
        let start_ms = entry
            .pointer("/cueRange/startTimeMilliseconds")
            .and_then(value_as_i64)
            .unwrap_or(0);
        lines.push(format!("{}{}", format_lrc_time(start_ms), text));
    }
    (!lines.is_empty()).then(|| lines.join("\n"))
}

fn parse_plain_lyrics(response: &Value) -> Option<String> {
    let shelf = find_value_for_key(response, "musicDescriptionShelfRenderer")?;
    let description = shelf.get("description")?;
    let text = if let Some(simple) = description.get("simpleText").and_then(Value::as_str) {
        simple.to_string()
    } else {
        description
            .get("runs")?
            .as_array()?
            .iter()
            .filter_map(|run| run.get("text").and_then(Value::as_str))
            .collect::<String>()
    };
    let trimmed = text.trim();
    (!trimmed.is_empty()).then(|| trimmed.to_string())
}

fn format_lrc_time(ms: i64) -> String {
    let cs = (ms.max(0) / 10) as i64;
    format!("[{:02}:{:02}.{:02}]", cs / 6000, (cs / 100) % 60, cs % 100)
}

fn value_as_i64(value: &Value) -> Option<i64> {
    value.as_i64().or_else(|| {
        value
            .as_str()
            .and_then(|raw| raw.trim().parse::<i64>().ok())
    })
}

fn extract_number_after(text: &str, marker: &str) -> Option<i32> {
    let start = text.find(marker)? + marker.len();
    let rest = text[start..].trim_start_matches([' ', '"', ':']);
    let digits: String = rest.chars().take_while(char::is_ascii_digit).collect();
    if digits.is_empty() {
        None
    } else {
        digits.parse().ok()
    }
}

fn extract_js_url(html: &str) -> Option<String> {
    let marker = "\"jsUrl\":\"";
    let start = html.find(marker)? + marker.len();
    let rest = &html[start..];
    let end = rest.find('"')?;
    let value = &rest[..end];
    if value.starts_with("https://") {
        Some(value.to_string())
    } else if value.starts_with('/') {
        Some(format!("{YOUTUBE_ORIGIN}{value}"))
    } else {
        None
    }
}

fn extract_sapisid(cookie: &str) -> Option<String> {
    for name in ["SAPISID", "__Secure-3PAPISID", "__Secure-1PAPISID"] {
        if let Some(value) = parse_cookie_value(cookie, name) {
            return Some(value);
        }
    }
    None
}

fn parse_cookie_value(cookie: &str, name: &str) -> Option<String> {
    for part in cookie.split(';') {
        if let Some((key, value)) = part.split_once('=') {
            if key.trim() == name {
                let value = value.trim();
                if !value.is_empty() {
                    return Some(value.to_string());
                }
            }
        }
    }
    None
}

fn sapisidhash(sapisid: &str, origin: &str) -> String {
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_secs())
        .unwrap_or(0);
    let digest = trk0_crypto::sha1_hex(&format!("{ts} {sapisid} {origin}"));
    format!("SAPISIDHASH {ts}_{digest}")
}

fn insert_header(headers: &mut HeaderMap, name: &str, value: &str) {
    if let (Ok(name), Ok(value)) = (
        HeaderName::from_bytes(name.as_bytes()),
        HeaderValue::from_str(value),
    ) {
        headers.insert(name, value);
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
    fn auth_validation_stores_sapisid_and_visitor_override() {
        let client = InnerTubeClient::new("en", "US").unwrap();
        assert!(!client.has_youtube_auth());
        assert!(client.set_youtube_auth("SID=abc", None, None).is_err());
        assert!(client
            .set_youtube_auth("SID=abc; SAPISID=xyz\r\nEvil: 1", None, None)
            .is_err());
        client
            .set_youtube_auth("SID=abc; SAPISID=xyz", Some("visitor-1"), Some("sync-1"))
            .unwrap();
        assert!(client.has_youtube_auth());
        let auth = client.auth_snapshot().unwrap();
        assert_eq!(auth.sapisid, "xyz");
        assert_eq!(auth.visitor_data.as_deref(), Some("visitor-1"));
        let session = client.with_auth_visitor(SessionInfo {
            visitor_data: Some("anon".into()),
            api_key: DEFAULT_API_KEY.into(),
            web_client_version: "1.0".into(),
        });
        assert_eq!(session.visitor_data.as_deref(), Some("visitor-1"));
        // Cached session is dropped on auth changes so signed-in visitor data
        // is fetched fresh and not retained after sign-out.
        *client.session.lock().unwrap() = Some(SessionInfo {
            visitor_data: Some("anon".into()),
            api_key: DEFAULT_API_KEY.into(),
            web_client_version: "1.0".into(),
        });
        client.clear_youtube_auth();
        assert!(client.session.lock().unwrap().is_none());
        assert!(!client.has_youtube_auth());
    }

    #[test]
    fn parses_youtube_cookies_and_sapisid() {
        let cookie = "SID=abc; HSID=def; SAPISID=xyz123; __Secure-3PSID=ghi";
        assert_eq!(extract_sapisid(cookie).as_deref(), Some("xyz123"));
        let secure = "SID=abc; __Secure-3PAPISID=secure456";
        assert_eq!(extract_sapisid(secure).as_deref(), Some("secure456"));
        assert_eq!(extract_sapisid("SID=abc; LOGIN_INFO=zzz"), None);
        let hash = sapisidhash("xyz123", MUSIC_ORIGIN);
        assert!(hash.starts_with("SAPISIDHASH "));
        assert!(hash.ends_with(|c: char| c.is_ascii_hexdigit()));
    }

    #[test]
    fn player_stream_prefers_direct_audio_and_mp4_for_downloads() {
        let response = serde_json::json!({
            "streamingData": {
                "expiresInSeconds": "1234",
                "adaptiveFormats": [
                    { "mimeType": "audio/webm; codecs=\"opus\"", "bitrate": 160000, "url": "https://cdn/webm" },
                    { "mimeType": "audio/mp4; codecs=\"mp4a.40.2\"", "bitrate": 128000, "url": "https://cdn/mp4" },
                    { "mimeType": "audio/mp4; codecs=\"mp4a.40.2\"", "bitrate": 256000, "signatureCipher": "s=abc&url=https://cdn/cipher" },
                    { "mimeType": "video/mp4", "bitrate": 900000, "url": "https://cdn/video" }
                ]
            }
        });
        let play = parse_player_stream(&response, "vid", false).unwrap();
        assert_eq!(play.url, "https://cdn/webm");
        assert_eq!(play.mime_type, "audio/webm");
        assert_eq!(play.bitrate_kbps, Some(160));
        assert_eq!(play.expires_in_seconds, Some(1234));
        assert_eq!(play.source, "youtube");
        let download = parse_player_stream(&response, "vid", true).unwrap();
        assert_eq!(download.url, "https://cdn/mp4");
        assert_eq!(download.mime_type, "audio/mp4");
        assert_eq!(download.bitrate_kbps, Some(128));
    }

    #[test]
    fn extracts_lyrics_tab_and_builds_timed_lrc() {
        let next = serde_json::json!({
            "contents": { "tabs": [
                { "tabRenderer": { "endpoint": { "browseEndpoint": { "browseId": "MPLA" } } } },
                { "tabRenderer": {
                    "endpoint": { "browseEndpoint": {
                        "browseId": "MPLYt123",
                        "browseEndpointContextMusicConfig": { "pageType": "MUSIC_PAGE_TYPE_TRACK_LYRICS" }
                    } }
                } }
            ] }
        });
        assert_eq!(find_lyrics_browse_id(&next).as_deref(), Some("MPLYt123"));
        let next_with_page_type = serde_json::json!({
            "contents": { "tabs": [
                { "tabRenderer": {
                    "pageType": "MUSIC_PAGE_TYPE_TRACK_LYRICS",
                    "endpoint": { "browseEndpoint": { "browseId": "MPLYt456" } }
                } }
            ] }
        });
        let next_plain = serde_json::json!({
            "contents": { "tabs": [
                { "tabRenderer": {
                    "endpoint": { "browseEndpoint": {
                        "browseId": "MPLA",
                        "browseEndpointContextMusicConfig": { "pageType": "MUSIC_PAGE_TYPE_ALBUM" }
                    } }
                } }
            ] }
        });
        assert_eq!(find_lyrics_browse_id(&next_plain), None);
        assert_eq!(
            find_lyrics_browse_id(&next_with_page_type).as_deref(),
            Some("MPLYt456")
        );

        let lyrics = serde_json::json!({
            "timedLyricsModel": { "timedLyricsData": [
                { "lyricLine": "first line", "cueRange": { "startTimeMilliseconds": "1230" } },
                { "lyricLine": "second line", "cueRange": { "startTimeMilliseconds": 61000 } }
            ] }
        });
        assert_eq!(
            parse_timed_lyrics(&lyrics).as_deref(),
            Some("[00:01.23]first line\n[01:01.00]second line")
        );

        let plain = serde_json::json!({
            "musicDescriptionShelfRenderer": {
                "description": { "runs": [{ "text": "line one\n" }, { "text": "line two" }] }
            }
        });
        assert_eq!(
            parse_plain_lyrics(&plain).as_deref(),
            Some("line one\nline two")
        );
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
