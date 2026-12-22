//! Bounded HTTP client with conservative retries.

use std::io::Read;
use std::time::Duration;

use reqwest::blocking::{Client, RequestBuilder, Response};
use reqwest::header::{HeaderMap, HeaderName, HeaderValue, USER_AGENT};
use reqwest::StatusCode;
use serde_json::Value;

use crate::error::{CoreError, CoreResult};

/// Maximum JSON response size accepted from any API endpoint.
pub const MAX_JSON_BYTES: usize = 8 * 1024 * 1024;
/// Maximum number of retry attempts after the initial request.
const MAX_RETRIES: u32 = 2;
/// Overall timeout for JSON API requests.
const API_TIMEOUT: Duration = Duration::from_secs(25);

/// HTTP client wrapper used by all engine modules.
#[derive(Clone)]
pub struct HttpClient {
    api: Client,
    media: Client,
    user_agent: String,
}

impl HttpClient {
    /// Builds a client with timeouts and a stable user agent.
    pub fn new(user_agent: impl Into<String>) -> CoreResult<Self> {
        let user_agent = user_agent.into();
        let api = Client::builder()
            .connect_timeout(Duration::from_secs(10))
            .timeout(API_TIMEOUT)
            .pool_idle_timeout(Duration::from_secs(30))
            .redirect(reqwest::redirect::Policy::limited(5))
            .build()
            .map_err(|e| CoreError::Network(format!("failed to build HTTP client: {e}")))?;
        // Media downloads stream a potentially large body, so they only bound
        // connection establishment and let the caller control copy limits.
        let media = Client::builder()
            .connect_timeout(Duration::from_secs(10))
            .pool_idle_timeout(Duration::from_secs(30))
            .redirect(reqwest::redirect::Policy::limited(5))
            .build()
            .map_err(|e| CoreError::Network(format!("failed to build media client: {e}")))?;
        Ok(Self {
            api,
            media,
            user_agent,
        })
    }

    /// The configured user agent string.
    pub fn user_agent(&self) -> &str {
        &self.user_agent
    }

    /// GETs a text page (for example the YouTube Music homepage) with retries.
    pub fn get_text(&self, url: &str, headers: &HeaderMap) -> CoreResult<String> {
        let mut last_error: Option<CoreError> = None;

        for attempt in 0..=MAX_RETRIES {
            if attempt > 0 {
                sleep_backoff(attempt);
            }

            let request = apply_headers(self.api.get(url), headers, &self.user_agent);
            let response = match request.send() {
                Ok(response) => response,
                Err(err) => {
                    last_error = Some(CoreError::Network(err.to_string()));
                    continue;
                }
            };

            match self.handle_text_response(response) {
                Ok(text) => return Ok(text),
                Err(err) if err.is_retryable() => {
                    last_error = Some(err);
                    continue;
                }
                Err(err) => return Err(err),
            }
        }

        Err(last_error.unwrap_or_else(|| CoreError::Network("request failed".into())))
    }

    /// POSTs a JSON body and returns a bounded JSON response with retries.
    pub fn post_json(&self, url: &str, headers: &HeaderMap, body: &Value) -> CoreResult<Value> {
        let mut last_error: Option<CoreError> = None;

        for attempt in 0..=MAX_RETRIES {
            if attempt > 0 {
                sleep_backoff(attempt);
            }

            let request = apply_headers(self.api.post(url), headers, &self.user_agent)
                .header(reqwest::header::CONTENT_TYPE, "application/json")
                .json(body);
            let response = match request.send() {
                Ok(response) => response,
                Err(err) => {
                    last_error = Some(CoreError::Network(err.to_string()));
                    continue;
                }
            };

            match self.handle_json_response(response) {
                Ok(value) => return Ok(value),
                Err(err) if err.is_retryable() => {
                    last_error = Some(err);
                    continue;
                }
                Err(err) => return Err(err),
            }
        }

        Err(last_error.unwrap_or_else(|| CoreError::Network("request failed".into())))
    }

    /// GETs a URL and returns the full response body as JSON (bounded).
    pub fn get_json(&self, url: &str, headers: &HeaderMap) -> CoreResult<Value> {
        let mut last_error: Option<CoreError> = None;

        for attempt in 0..=MAX_RETRIES {
            if attempt > 0 {
                sleep_backoff(attempt);
            }

            let request = apply_headers(self.api.get(url), headers, &self.user_agent);
            let response = match request.send() {
                Ok(response) => response,
                Err(err) => {
                    last_error = Some(CoreError::Network(err.to_string()));
                    continue;
                }
            };

            match self.handle_json_response(response) {
                Ok(value) => return Ok(value),
                Err(err) if err.is_retryable() => {
                    last_error = Some(err);
                    continue;
                }
                Err(err) => return Err(err),
            }
        }

        Err(last_error.unwrap_or_else(|| CoreError::Network("request failed".into())))
    }

    /// Opens a streaming GET response for media downloads.
    ///
    /// URLs must be HTTPS; redirects are still validated after following only
    /// because reqwest's limited redirect policy restricts hops, and the
    /// original URL is checked before the request is made.
    pub fn get_stream(&self, url: &str, headers: &HeaderMap) -> CoreResult<Response> {
        if !url.starts_with("https://") {
            return Err(CoreError::InvalidInput("media URLs must use https".into()));
        }

        let response = apply_headers(self.media.get(url), headers, &self.user_agent)
            .send()
            .map_err(|e| CoreError::Network(e.to_string()))?;

        if !response.status().is_success() {
            let status = response.status();
            return Err(CoreError::Http {
                status: status.as_u16(),
                retryable: status == StatusCode::TOO_MANY_REQUESTS || status.is_server_error(),
                message: format!("media download returned HTTP {}", status.as_u16()),
            });
        }
        Ok(response)
    }

    fn handle_text_response(&self, response: Response) -> CoreResult<String> {
        let status = response.status();
        if !status.is_success() {
            return Err(http_status_error(status));
        }
        if let Some(length) = response.content_length() {
            if length > MAX_JSON_BYTES as u64 {
                return Err(CoreError::Parse(format!(
                    "response too large ({length} bytes)"
                )));
            }
        }
        let text = response
            .text()
            .map_err(|e| CoreError::Network(e.to_string()))?;
        if text.len() > MAX_JSON_BYTES {
            return Err(CoreError::Parse("response exceeded size limit".into()));
        }
        Ok(text)
    }

    fn handle_json_response(&self, response: Response) -> CoreResult<Value> {
        let status = response.status();
        if !status.is_success() {
            return Err(http_status_error(status));
        }

        if let Some(length) = response.content_length() {
            if length > MAX_JSON_BYTES as u64 {
                return Err(CoreError::Parse(format!(
                    "response too large ({length} bytes)"
                )));
            }
        }

        let mut buffer = Vec::new();
        let mut limited = response.take((MAX_JSON_BYTES + 1) as u64);
        limited
            .read_to_end(&mut buffer)
            .map_err(|e| CoreError::Network(e.to_string()))?;
        if buffer.len() > MAX_JSON_BYTES {
            return Err(CoreError::Parse("response exceeded size limit".into()));
        }

        serde_json::from_slice(&buffer)
            .map_err(|e| CoreError::Parse(format!("invalid JSON response: {e}")))
    }
}

fn apply_headers(
    mut request: RequestBuilder,
    headers: &HeaderMap,
    default_user_agent: &str,
) -> RequestBuilder {
    request = request.headers(headers.clone());
    if !headers.contains_key(USER_AGENT) {
        request = request.header(USER_AGENT, default_user_agent);
    }
    request
}

fn http_status_error(status: StatusCode) -> CoreError {
    CoreError::Http {
        status: status.as_u16(),
        retryable: status == StatusCode::TOO_MANY_REQUESTS || status.is_server_error(),
        message: format!("HTTP {}", status.as_u16()),
    }
}

fn sleep_backoff(attempt: u32) {
    let millis = 250_u64.saturating_mul(1_u64 << (attempt.saturating_sub(1).min(4)));
    std::thread::sleep(Duration::from_millis(millis));
}

/// Builds a header map from static pairs, ignoring invalid names/values.
pub fn headers_from(pairs: &[(&str, &str)]) -> HeaderMap {
    let mut headers = HeaderMap::new();
    for (name, value) in pairs {
        if let (Ok(name), Ok(value)) = (
            HeaderName::from_bytes(name.as_bytes()),
            HeaderValue::from_str(value),
        ) {
            headers.insert(name, value);
        }
    }
    headers
}
