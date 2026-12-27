//! Small blocking HTTP helper for the built-in sources.
//!
//! Bounded response sizes, per-request timeouts, bounded redirects, and
//! bounded retries for transient failures. Callers pass compile-time HTTPS
//! constants only. Errors never carry URLs, so nothing here can leak a token
//! or a signed stream link into logs.

use std::io::Read;
use std::time::Duration;

use reqwest::blocking::{Client, RequestBuilder};
use reqwest::header::ACCEPT;
use serde_json::Value;

use crate::SourceError;

/// Upper bound for any JSON response read from a provider (4 MiB).
pub const MAX_JSON_BYTES: usize = 4 * 1024 * 1024;

const DEFAULT_TIMEOUT_MS: u64 = 6_000;
const MAX_REDIRECTS: usize = 5;
const DEFAULT_UA: &str = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 \
     (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

/// Blocking JSON client shared by all built-in sources.
#[derive(Clone)]
pub struct SourceHttp {
    client: Client,
}

impl SourceHttp {
    /// Builds a client; `timeout_ms` bounds each request (default 6 s).
    pub fn new(timeout_ms: u64) -> Result<Self, SourceError> {
        let timeout = Duration::from_millis(timeout_ms.max(1_000));
        let client = Client::builder()
            .connect_timeout(Duration::from_millis(timeout_ms.clamp(1_000, 10_000)))
            .timeout(timeout)
            .user_agent(DEFAULT_UA)
            .redirect(reqwest::redirect::Policy::limited(MAX_REDIRECTS))
            .build()
            .map_err(|e| SourceError::Unavailable(format!("http client: {e}")))?;
        Ok(Self { client })
    }

    /// Client with the 6 s default source timeout.
    pub fn default_client() -> Result<Self, SourceError> {
        Self::new(DEFAULT_TIMEOUT_MS)
    }

    /// `GET` returning parsed JSON, retrying transient failures.
    pub fn get_json(
        &self,
        url: &str,
        query: &[(&str, String)],
        headers: &[(&str, &str)],
        attempts: usize,
    ) -> Result<Value, SourceError> {
        self.with_retries(attempts, || {
            let mut req = self.client.get(url).header(ACCEPT, "application/json");
            for (key, value) in headers {
                req = req.header(*key, *value);
            }
            if !query.is_empty() {
                let owned: Vec<(&str, &str)> = query
                    .iter()
                    .map(|(key, value)| (*key, value.as_str()))
                    .collect();
                req = req.query(&owned);
            }
            self.read_json(req)
        })
    }

    /// `GET` returning a text body (HTML, JS bundles, HLS playlists), retrying
    /// transient failures. Bounded to the same 4 MiB cap as JSON responses.
    pub fn get_text(
        &self,
        url: &str,
        query: &[(&str, String)],
        headers: &[(&str, &str)],
        attempts: usize,
    ) -> Result<String, SourceError> {
        self.with_retries(attempts, || {
            let mut req = self.client.get(url);
            for (key, value) in headers {
                req = req.header(*key, *value);
            }
            if !query.is_empty() {
                let owned: Vec<(&str, &str)> = query
                    .iter()
                    .map(|(key, value)| (*key, value.as_str()))
                    .collect();
                req = req.query(&owned);
            }
            self.read_text(req)
        })
    }

    /// `POST` with a JSON body, returning parsed JSON, retrying transient failures.
    pub fn post_json(
        &self,
        url: &str,
        body: &Value,
        headers: &[(&str, &str)],
        attempts: usize,
    ) -> Result<Value, SourceError> {
        self.with_retries(attempts, || {
            let mut req = self.client.post(url).header(ACCEPT, "application/json");
            for (key, value) in headers {
                req = req.header(*key, *value);
            }
            let encoded = serde_json::to_vec(body)
                .map_err(|e| Failure::Final(SourceError::InvalidResponse(format!("encode JSON: {e}"))))?;
            req = req
                .header(reqwest::header::CONTENT_TYPE, "application/json")
                .body(encoded);
            self.read_json(req)
        })
    }

    fn with_retries<T>(
        &self,
        attempts: usize,
        mut call: impl FnMut() -> Result<T, Failure>,
    ) -> Result<T, SourceError> {
        let total = attempts.max(1);
        let mut last = SourceError::Unavailable("request failed".into());
        for attempt in 0..total {
            match call() {
                Ok(value) => return Ok(value),
                Err(Failure::Final(error)) => return Err(error),
                Err(Failure::Retry(error)) => {
                    last = error;
                    if attempt + 1 >= total {
                        break;
                    }
                    let backoff = 200u64.saturating_mul(1u64 << attempt.min(6));
                    std::thread::sleep(Duration::from_millis(backoff));
                }
            }
        }
        Err(last)
    }

    fn read_json(&self, req: RequestBuilder) -> Result<Value, Failure> {
        let buffer = self.read_body(req)?;
        serde_json::from_slice(&buffer)
            .map_err(|_| Failure::Retry(SourceError::InvalidResponse("invalid JSON body".into())))
    }

    fn read_text(&self, req: RequestBuilder) -> Result<String, Failure> {
        let buffer = self.read_body(req)?;
        Ok(String::from_utf8_lossy(&buffer).into_owned())
    }

    fn read_body(&self, req: RequestBuilder) -> Result<Vec<u8>, Failure> {
        let mut response = req.send().map_err(|_| {
            Failure::Retry(SourceError::Unavailable("network request failed".into()))
        })?;

        let status = response.status().as_u16();
        if let Err(error) = classify_status(status) {
            return Err(match error {
                SourceError::NotFound => Failure::Final(SourceError::NotFound),
                SourceError::Unavailable(_) => Failure::Retry(error),
                SourceError::InvalidResponse(_) => Failure::Final(error),
            });
        }

        let mut buffer = Vec::new();
        response
            .by_ref()
            .take((MAX_JSON_BYTES + 1) as u64)
            .read_to_end(&mut buffer)
            .map_err(|_| Failure::Retry(SourceError::Unavailable("read body failed".into())))?;
        if buffer.len() > MAX_JSON_BYTES {
            return Err(Failure::Final(SourceError::InvalidResponse(
                "response exceeded size limit".into(),
            )));
        }
        Ok(buffer)
    }
}

/// Whether a failure is worth retrying with a fresh connection.
enum Failure {
    Retry(SourceError),
    Final(SourceError),
}

/// Maps an HTTP status to `Ok` (2xx) or the matching source error.
///
/// `404` is a normal "no such track" answer; `408`, `425`, `429` and `5xx` are
/// transient; everything else is a permanent protocol error.
fn classify_status(status: u16) -> Result<(), SourceError> {
    match status {
        200..=299 => Ok(()),
        404 => Err(SourceError::NotFound),
        408 | 425 | 429 | 500..=599 => Err(SourceError::Unavailable(format!("HTTP {status}"))),
        _ => Err(SourceError::InvalidResponse(format!("HTTP {status}"))),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn client_builds_with_defaults() {
        assert!(SourceHttp::default_client().is_ok());
    }

    #[test]
    fn maps_transient_statuses_to_retryable_unavailable() {
        for status in [408, 425, 429, 500, 502, 503, 599] {
            assert!(
                matches!(classify_status(status), Err(SourceError::Unavailable(_))),
                "status {status}"
            );
        }
    }

    #[test]
    fn maps_404_and_client_errors() {
        assert_eq!(classify_status(404), Err(SourceError::NotFound));
        for status in [400, 401, 403, 410, 418] {
            assert!(
                matches!(classify_status(status), Err(SourceError::InvalidResponse(_))),
                "status {status}"
            );
        }
        assert!(classify_status(200).is_ok());
        assert!(classify_status(204).is_ok());
    }
}
