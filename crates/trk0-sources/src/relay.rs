//! On-device loopback relay for throttled lossless hosts.
//!
//! Ported from `reference/echo-lossless/src/relay.ts` (GPL-3.0, notice in
//! NOTICE/ATTRIBUTIONS). Binds `127.0.0.1:0` only, requires a random
//! per-session token in the path, and splits ranged reads into parallel
//! upstream Range requests that are re-emitted strictly in order.
//!
//! Wire contract (`docs/SOURCES.md`, `docs/agency/m3-m6-team-plan.md`):
//! `http://127.0.0.1:<port>/<token>/<base64url_nopad(target)>`.
//!
//! Shutdown: in-flight responses stop only when the `Arc<RelayServer>` is
//! dropped; there is no per-response cancel handle.

use std::collections::BTreeMap;
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{sync_channel, Receiver};
use std::sync::{Arc, Mutex, OnceLock};
use std::thread;
use std::time::{Duration, SystemTime};

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine as _;
use reqwest::blocking::{Client, Response};

use crate::SourceError;

const MAX_HEADER_BYTES: usize = 16 * 1024;
const READ_TIMEOUT: Duration = Duration::from_secs(10);
const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const REQUEST_TIMEOUT: Duration = Duration::from_secs(30);
const FIRST_CHUNK_TIMEOUT: Duration = Duration::from_secs(12);
const ACCEPT_POLL: Duration = Duration::from_millis(20);

const INITIAL_CHUNK: u64 = 64 * 1024;
const MAX_CHUNKS: u64 = 45;
const MIN_CHUNK: u64 = 256 * 1024;
const MAX_WORKERS: usize = 6;
const CHANNEL_BOUND: usize = 12;

const USER_AGENT: &str = "TrK0/1.0";

/// A running loopback relay. Dropping it stops the accept loop.
pub struct RelayServer {
    addr: SocketAddr,
    token: String,
    shutdown: Arc<AtomicBool>,
}

impl RelayServer {
    /// Starts the relay on an ephemeral loopback port. HTTPS targets only.
    pub fn start() -> Result<Arc<Self>, SourceError> {
        Self::start_inner(false)
    }

    /// Test-only: lets the mock upstream run on plain HTTP.
    #[cfg(test)]
    pub(crate) fn start_with_options(allow_http: bool) -> Result<Arc<Self>, SourceError> {
        Self::start_inner(allow_http)
    }

    fn start_inner(allow_http: bool) -> Result<Arc<Self>, SourceError> {
        let listener = TcpListener::bind(("127.0.0.1", 0))
            .map_err(|e| SourceError::Unavailable(format!("relay bind: {e}")))?;
        let addr = listener
            .local_addr()
            .map_err(|e| SourceError::Unavailable(format!("relay addr: {e}")))?;
        listener
            .set_nonblocking(true)
            .map_err(|e| SourceError::Unavailable(format!("relay nonblocking: {e}")))?;

        let shutdown = Arc::new(AtomicBool::new(false));
        let server = Arc::new(Self {
            addr,
            token: random_token(),
            shutdown: shutdown.clone(),
        });
        let inner = Arc::new(Inner {
            token: server.token.clone(),
            allow_http,
            shutdown,
        });

        // Accept loop is stateless beyond the token; polling so Drop can stop it.
        let stop = server.shutdown.clone();
        thread::spawn(move || {
            while !stop.load(Ordering::Relaxed) {
                match listener.accept() {
                    Ok((stream, _peer)) => {
                        let inner = inner.clone();
                        thread::spawn(move || handle_connection(stream, inner));
                    }
                    Err(_) => thread::sleep(ACCEPT_POLL),
                }
            }
        });

        Ok(server)
    }

    /// Loopback URL the player should fetch instead of the throttled target.
    pub fn relay_url(&self, target: &str) -> String {
        format!(
            "http://127.0.0.1:{}/{}/{}",
            self.addr.port(),
            self.token,
            URL_SAFE_NO_PAD.encode(target.as_bytes())
        )
    }
}

impl Drop for RelayServer {
    fn drop(&mut self) {
        self.shutdown.store(true, Ordering::Relaxed);
    }
}

struct Inner {
    token: String,
    allow_http: bool,
    shutdown: Arc<AtomicBool>,
}

fn random_token() -> String {
    let mut bytes = [0u8; 16];
    let from_os = std::fs::File::open("/dev/urandom")
        .and_then(|mut file| file.read_exact(&mut bytes))
        .is_ok();
    if !from_os {
        // No urandom: mix the clock so the token is at least not constant.
        let nanos = SystemTime::now()
            .duration_since(SystemTime::UNIX_EPOCH)
            .map(|d| d.as_nanos() as u64)
            .unwrap_or(1);
        let mut x = nanos | 1;
        for byte in bytes.iter_mut() {
            x ^= x << 13;
            x ^= x >> 7;
            x ^= x << 17;
            *byte = (x >> 24) as u8;
        }
    }
    let mut out = String::with_capacity(32);
    for byte in bytes {
        out.push_str(&format!("{byte:02x}"));
    }
    out
}

fn client() -> Result<&'static Client, String> {
    static CLIENT: OnceLock<Result<Client, String>> = OnceLock::new();
    CLIENT
        .get_or_init(|| {
            Client::builder()
                .connect_timeout(CONNECT_TIMEOUT)
                .redirect(reqwest::redirect::Policy::limited(5))
                .user_agent(USER_AGENT)
                .build()
                .map_err(|e| e.to_string())
        })
        .as_ref()
        .map_err(|e| e.clone())
}

// ---------------------------------------------------------------------------
// Connection handling
// ---------------------------------------------------------------------------

fn handle_connection(mut stream: TcpStream, inner: Arc<Inner>) {
    let _ = stream.set_read_timeout(Some(READ_TIMEOUT));
    let _ = stream.set_write_timeout(Some(REQUEST_TIMEOUT));

    let (method, path, headers) = match read_request(&mut stream) {
        Ok(request) => request,
        Err(()) => {
            let _ = respond_error(&mut stream, 400);
            return;
        }
    };

    if method != "GET" && method != "HEAD" {
        let _ = respond_error(&mut stream, 405);
        return;
    }

    // Path must be `/<token>/<base64url(target)>`.
    let Some(rest) = path.strip_prefix('/') else {
        let _ = respond_error(&mut stream, 403);
        return;
    };
    let (token, encoded) = match rest.split_once('/') {
        Some(parts) => parts,
        None => {
            let _ = respond_error(&mut stream, 403);
            return;
        }
    };
    if token != inner.token {
        let _ = respond_error(&mut stream, 403);
        return;
    }
    let target = match URL_SAFE_NO_PAD
        .decode(encoded.as_bytes())
        .ok()
        .and_then(|raw| String::from_utf8(raw).ok())
    {
        Some(target) => target,
        None => {
            let _ = respond_error(&mut stream, 400);
            return;
        }
    };
    let scheme_ok = target.starts_with("https://") || (inner.allow_http && target.starts_with("http://"));
    if !scheme_ok {
        let _ = respond_error(&mut stream, 400);
        return;
    }
    if inner.shutdown.load(Ordering::Relaxed) {
        let _ = respond_error(&mut stream, 503);
        return;
    }

    let range = headers
        .iter()
        .find(|(name, _)| name.eq_ignore_ascii_case("range"))
        .map(|(_, value)| value.as_str());

    let client = match client() {
        Ok(client) => client,
        Err(_) => {
            let _ = respond_error(&mut stream, 502);
            return;
        }
    };

    match parse_range(range) {
        RangeSpec::None => serve_range(&mut stream, client, &method, &target, 0, None, false),
        RangeSpec::Single { start, end } => {
            serve_range(&mut stream, client, &method, &target, start, end, true)
        }
        RangeSpec::Passthrough(_) => {
            serve_passthrough(&mut stream, client, &method, &target, range)
        }
    }
}

type Headers = Vec<(String, String)>;

fn read_request(stream: &mut TcpStream) -> Result<(String, String, Headers), ()> {
    let mut buf: Vec<u8> = Vec::with_capacity(1024);
    let mut chunk = [0u8; 1024];
    loop {
        if buf.windows(4).any(|w| w == b"\r\n\r\n") {
            break;
        }
        if buf.len() > MAX_HEADER_BYTES {
            return Err(());
        }
        match stream.read(&mut chunk) {
            Ok(0) => return Err(()),
            Ok(n) => buf.extend_from_slice(&chunk[..n]),
            Err(_) => return Err(()),
        }
    }
    let text = String::from_utf8_lossy(&buf).to_string();
    let mut lines = text.split("\r\n");
    let request_line = lines.next().ok_or(())?;
    let mut parts = request_line.split_whitespace();
    let method = parts.next().ok_or(())?.to_string();
    let path = parts.next().ok_or(())?.to_string();
    let mut headers = Vec::new();
    for line in lines {
        if line.is_empty() {
            break;
        }
        if let Some((name, value)) = line.split_once(':') {
            headers.push((name.trim().to_string(), value.trim().to_string()));
        }
    }
    Ok((method, path, headers))
}

fn write_head(
    out: &mut TcpStream,
    status: u16,
    reason: &str,
    headers: &[(&str, String)],
) -> std::io::Result<()> {
    let mut head = format!("HTTP/1.1 {status} {reason}\r\n");
    for (name, value) in headers {
        head.push_str(name);
        head.push_str(": ");
        head.push_str(value);
        head.push_str("\r\n");
    }
    head.push_str("Connection: close\r\n\r\n");
    out.write_all(head.as_bytes())?;
    out.flush()
}

fn respond_error(out: &mut TcpStream, status: u16) -> std::io::Result<()> {
    let reason = match status {
        400 => "Bad Request",
        403 => "Forbidden",
        404 => "Not Found",
        405 => "Method Not Allowed",
        416 => "Range Not Satisfiable",
        502 => "Bad Gateway",
        _ => "Service Unavailable",
    };
    write_head(
        out,
        status,
        reason,
        &[
            ("Content-Type", "text/plain; charset=utf-8".to_string()),
            ("Content-Length", "0".to_string()),
        ],
    )
}

// ---------------------------------------------------------------------------
// Range parsing
// ---------------------------------------------------------------------------

enum RangeSpec<'a> {
    None,
    Single { start: u64, end: Option<u64> },
    /// Suffix ranges, multi-ranges and other units go upstream untouched.
    Passthrough(&'a str),
}

fn parse_range(header: Option<&str>) -> RangeSpec<'_> {
    let Some(header) = header else {
        return RangeSpec::None;
    };
    let text = header.trim();
    let Some((unit, spec)) = text.split_once('=') else {
        return RangeSpec::Passthrough(text);
    };
    if !unit.trim().eq_ignore_ascii_case("bytes") || spec.contains(',') {
        return RangeSpec::Passthrough(text);
    }
    let Some((start, end)) = spec.split_once('-') else {
        return RangeSpec::Passthrough(text);
    };
    let start = start.trim();
    if start.is_empty() {
        return RangeSpec::Passthrough(text); // suffix range: bytes=-500
    }
    let Ok(start) = start.parse::<u64>() else {
        return RangeSpec::Passthrough(text);
    };
    let end = end.trim();
    if end.is_empty() {
        return RangeSpec::Single { start, end: None };
    }
    match end.parse::<u64>() {
        Ok(end) if end >= start => RangeSpec::Single {
            start,
            end: Some(end),
        },
        _ => RangeSpec::Passthrough(text),
    }
}

/// `bytes a-b/total` -> (a, b, total).
fn parse_content_range(value: &str) -> Option<(u64, u64, u64)> {
    let trimmed = value.trim();
    if !trimmed.get(..6)?.eq_ignore_ascii_case("bytes ") {
        return None;
    }
    let (range, total) = trimmed.get(6..)?.split_once('/')?;
    let (start, end) = range.split_once('-')?;
    Some((
        start.trim().parse().ok()?,
        end.trim().parse().ok()?,
        total.trim().parse().ok()?,
    ))
}

/// `bytes */total` -> total.
fn parse_unsatisfied_range(value: &str) -> Option<u64> {
    let trimmed = value.trim();
    if !trimmed.get(..6)?.eq_ignore_ascii_case("bytes ") {
        return None;
    }
    trimmed.get(6..)?.trim().strip_prefix("*/")?.trim().parse().ok()
}

// ---------------------------------------------------------------------------
// Upstream
// ---------------------------------------------------------------------------

fn send_upstream(
    client: &Client,
    url: &str,
    method: &str,
    range: Option<&str>,
    timeout: Duration,
) -> Result<Response, String> {
    let mut request = if method == "HEAD" {
        client.head(url)
    } else {
        client.get(url)
    };
    request = request
        .timeout(timeout)
        .header(reqwest::header::ACCEPT_ENCODING, "identity")
        .header(reqwest::header::ACCEPT, "*/*");
    if let Some(range) = range {
        request = request.header(reqwest::header::RANGE, range);
    }
    request.send().map_err(|e| e.to_string())
}

/// One retry, only for transport errors and busy/5xx answers.
fn send_with_retry(
    client: &Client,
    url: &str,
    method: &str,
    range: Option<&str>,
    timeout: Duration,
) -> Result<Response, String> {
    let mut last = "upstream did not answer".to_string();
    for _ in 0..2 {
        match send_upstream(client, url, method, range, timeout) {
            Ok(response) => {
                let status = response.status();
                if status.as_u16() == 429 || status.is_server_error() {
                    last = format!("upstream busy: {status}");
                    continue;
                }
                return Ok(response);
            }
            Err(e) => last = e,
        }
    }
    Err(last)
}

fn header_of(response: &Response, name: &str) -> Option<String> {
    response
        .headers()
        .get(name)
        .and_then(|value| value.to_str().ok())
        .map(|value| value.to_string())
}

fn content_type_of(response: &Response) -> String {
    header_of(response, "content-type")
        .filter(|value| !value.trim().is_empty())
        .unwrap_or_else(|| "application/octet-stream".to_string())
}

fn read_bounded(response: Response, limit: u64) -> Result<Vec<u8>, String> {
    let mut bytes = Vec::new();
    // Only the requested window is consumed; upstream may send more when the
    // range end isn't honored exactly (e.g. a full-object response).
    response
        .take(limit)
        .read_to_end(&mut bytes)
        .map_err(|e| format!("upstream body: {e}"))?;
    Ok(bytes)
}

// ---------------------------------------------------------------------------
// Parallel range relay
// ---------------------------------------------------------------------------

fn serve_range(
    out: &mut TcpStream,
    client: &'static Client,
    method: &str,
    url: &str,
    start: u64,
    requested_end: Option<u64>,
    ranged: bool,
) {
    let first_range = format!("bytes={}-{}", start, start.saturating_add(INITIAL_CHUNK - 1));
    let first = match send_with_retry(client, url, method, Some(&first_range), FIRST_CHUNK_TIMEOUT) {
        Ok(response) => response,
        Err(_) => {
            let _ = respond_error(out, 502);
            return;
        }
    };

    let status = first.status();
    if status.as_u16() == 416 {
        let total = header_of(&first, "content-range")
            .as_deref()
            .and_then(parse_unsatisfied_range);
        let mut headers = vec![("Accept-Ranges", "bytes".to_string())];
        if let Some(total) = total {
            headers.push(("Content-Range", format!("bytes */{total}")));
        }
        headers.push(("Content-Length", "0".to_string()));
        let _ = write_head(out, 416, "Range Not Satisfiable", &headers);
        return;
    }
    if !status.is_success() {
        let code = if status.as_u16() == 404 { 404 } else { 502 };
        let _ = respond_error(out, code);
        return;
    }

    let content_range = header_of(&first, "content-range")
        .as_deref()
        .and_then(parse_content_range);
    let usable = match content_range {
        Some((from, _, total)) if status.as_u16() == 206 && from == start && total > 0 => Some(total),
        _ => None,
    };
    let Some(total) = usable else {
        // Origin ignored Range or sent no usable Content-Range: stream once.
        serve_passthrough_response(out, first, method);
        return;
    };

    if start >= total {
        let headers = vec![
            ("Accept-Ranges", "bytes".to_string()),
            ("Content-Range", format!("bytes */{total}")),
            ("Content-Length", "0".to_string()),
        ];
        let _ = write_head(out, 416, "Range Not Satisfiable", &headers);
        return;
    }

    let end = requested_end.unwrap_or(total - 1).min(total - 1);
    let length = end - start + 1;
    let content_type = content_type_of(&first);

    let mut headers = vec![
        ("Content-Type", content_type),
        ("Accept-Ranges", "bytes".to_string()),
        ("Content-Length", length.to_string()),
    ];
    if ranged {
        headers.push(("Content-Range", format!("bytes {start}-{end}/{total}")));
    }
    let (status_code, reason) = if ranged {
        (206u16, "Partial Content")
    } else {
        (200u16, "OK")
    };
    if write_head(out, status_code, reason, &headers).is_err() {
        return;
    }
    if method == "HEAD" {
        return;
    }

    // First chunk is streamed and flushed before the rest is fetched, so the
    // player gets audio before the slow upstream is drained.
    let first_bytes = match read_bounded(first, length.min(INITIAL_CHUNK)) {
        Ok(bytes) => bytes,
        Err(_) => return,
    };
    let sent = first_bytes.len() as u64;
    if out.write_all(&first_bytes).is_err() || out.flush().is_err() {
        return;
    }
    if sent >= length {
        return;
    }

    let next = start + sent;
    let remaining = end - next + 1;
    let chunk_size = std::cmp::max(MIN_CHUNK, remaining.div_ceil(MAX_CHUNKS));
    let mut chunks: Vec<(u64, u64)> = Vec::new();
    let mut cursor = next;
    while cursor <= end {
        let to = cursor.saturating_add(chunk_size - 1).min(end);
        chunks.push((cursor, to));
        cursor = to + 1;
    }
    if chunks.is_empty() {
        return;
    }

    let chunks = Arc::new(chunks);
    let cursor = Arc::new(Mutex::new(0usize));
    let cancelled = Arc::new(AtomicBool::new(false));
    let (sender, receiver) = sync_channel::<(usize, Result<Vec<u8>, String>)>(CHANNEL_BOUND);

    for _ in 0..MAX_WORKERS.min(chunks.len()) {
        let chunks = chunks.clone();
        let cursor = cursor.clone();
        let cancelled = cancelled.clone();
        let sender = sender.clone();
        let client: &'static Client = client;
        let url = url.to_string();
        thread::spawn(move || loop {
            if cancelled.load(Ordering::Relaxed) {
                return;
            }
            let index = match cursor.lock() {
                Ok(mut slot) => {
                    let index = *slot;
                    *slot += 1;
                    index
                }
                Err(_) => return,
            };
            let Some(&(from, to)) = chunks.get(index) else {
                return;
            };
            if sender.send((index, fetch_chunk(client, &url, from, to))).is_err() {
                return;
            }
        });
    }
    drop(sender);

    if !write_ordered(out, receiver, chunks.len()) {
        cancelled.store(true, Ordering::Relaxed);
    }
}

fn fetch_chunk(client: &Client, url: &str, from: u64, to: u64) -> Result<Vec<u8>, String> {
    let range = format!("bytes={from}-{to}");
    let mut last = format!("chunk {from}-{to} failed");
    for _ in 0..2 {
        let response = match send_upstream(client, url, "GET", Some(&range), REQUEST_TIMEOUT) {
            Ok(response) => response,
            Err(e) => {
                last = e;
                continue;
            }
        };
        let status = response.status();
        if status.as_u16() == 416 {
            return Ok(Vec::new()); // started past EOF; nothing to send
        }
        if status.as_u16() != 206 {
            last = format!("chunk {from}-{to}: HTTP {status}");
            continue;
        }
        let Some((chunk_start, chunk_end, total)) = header_of(&response, "content-range")
            .as_deref()
            .and_then(parse_content_range)
        else {
            last = format!("chunk {from}-{to}: no content-range");
            continue;
        };
        // Short answers are only valid when the upstream clamped at EOF.
        let clamped = chunk_end == to || chunk_end.saturating_add(1) == total;
        if chunk_start != from || chunk_end < from || !clamped {
            last = format!("chunk {from}-{to}: unexpected content-range");
            continue;
        }
        let expected = chunk_end - chunk_start + 1;
        match read_bounded(response, expected) {
            Ok(bytes) if bytes.len() as u64 == expected => return Ok(bytes),
            Ok(_) => last = format!("chunk {from}-{to}: short body"),
            Err(e) => last = e,
        }
    }
    Err(last)
}

/// Emits chunks strictly in order; false means the client went away.
fn write_ordered(
    out: &mut TcpStream,
    receiver: Receiver<(usize, Result<Vec<u8>, String>)>,
    count: usize,
) -> bool {
    let mut pending: BTreeMap<usize, Vec<u8>> = BTreeMap::new();
    let mut acked = 0usize;
    let mut alive = true;
    while alive && acked < count {
        let (index, result) = match receiver.recv() {
            Ok(received) => received,
            Err(_) => break,
        };
        match result {
            Ok(bytes) => {
                pending.insert(index, bytes);
            }
            Err(_) => break,
        }
        while let Some(bytes) = pending.remove(&acked) {
            if out.write_all(&bytes).is_err() {
                alive = false;
                break;
            }
            acked += 1;
        }
    }
    drop(receiver);
    if !alive {
        return false;
    }
    if acked < count {
        return false;
    }
    out.flush().is_ok()
}

// ---------------------------------------------------------------------------
// Single-request passthrough
// ---------------------------------------------------------------------------

fn serve_passthrough(
    out: &mut TcpStream,
    client: &'static Client,
    method: &str,
    url: &str,
    range: Option<&str>,
) {
    match send_upstream(client, url, method, range, REQUEST_TIMEOUT) {
        Ok(response) => serve_passthrough_response(out, response, method),
        Err(_) => {
            let _ = respond_error(out, 502);
        }
    }
}

fn serve_passthrough_response(out: &mut TcpStream, response: Response, method: &str) {
    let status = response.status();
    let reason = status.canonical_reason().unwrap_or("Unknown");
    if status.as_u16() == 416 {
        let mut headers = vec![("Accept-Ranges", "bytes".to_string())];
        if let Some(content_range) = header_of(&response, "content-range") {
            headers.push(("Content-Range", content_range));
        }
        headers.push(("Content-Length", "0".to_string()));
        let _ = write_head(out, 416, "Range Not Satisfiable", &headers);
        return;
    }
    if !status.is_success() {
        let code = if status.as_u16() == 404 { 404 } else { 502 };
        let _ = respond_error(out, code);
        return;
    }

    // Whitelist only: upstream auth headers and cookies never leave the app.
    let declared: Option<u64> = header_of(&response, "content-length").and_then(|v| v.parse().ok());
    let mut headers = vec![
        ("Content-Type", content_type_of(&response)),
        ("Accept-Ranges", "bytes".to_string()),
        ("Content-Length", declared.unwrap_or(0).to_string()),
    ];
    if let Some(content_range) = header_of(&response, "content-range") {
        headers.push(("Content-Range", content_range));
    }
    if write_head(out, status.as_u16(), reason, &headers).is_err() {
        return;
    }
    if method == "HEAD" {
        return;
    }
    let mut reader = response.take(declared.unwrap_or(0));
    let _ = std::io::copy(&mut reader, out);
    let _ = out.flush();
}

// ---------------------------------------------------------------------------
// Tests: local mock upstream only, no internet
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    const PAYLOAD_LEN: usize = 300 * 1024;

    fn payload() -> Arc<Vec<u8>> {
        Arc::new((0..PAYLOAD_LEN).map(|i| ((i * 31 + 7) % 251) as u8).collect())
    }

    /// Minimal HTTP origin with Range support, one thread per connection.
    struct MockOrigin {
        addr: SocketAddr,
        stop: Arc<AtomicBool>,
    }

    impl Drop for MockOrigin {
        fn drop(&mut self) {
            self.stop.store(true, Ordering::Relaxed);
        }
    }

    fn start_mock(data: Arc<Vec<u8>>) -> MockOrigin {
        let listener = TcpListener::bind(("127.0.0.1", 0)).expect("bind mock");
        let addr = listener.local_addr().expect("mock addr");
        listener.set_nonblocking(true).expect("mock nonblocking");
        let stop = Arc::new(AtomicBool::new(false));
        let stop_loop = stop.clone();
        thread::spawn(move || {
            while !stop_loop.load(Ordering::Relaxed) {
                match listener.accept() {
                    Ok((stream, _)) => {
                        let data = data.clone();
                        thread::spawn(move || serve_mock(stream, &data));
                    }
                    Err(_) => thread::sleep(Duration::from_millis(5)),
                }
            }
        });
        MockOrigin { addr, stop }
    }

    fn serve_mock(mut stream: TcpStream, data: &[u8]) {
        let _ = stream.set_read_timeout(Some(Duration::from_secs(10)));
        let mut buf = Vec::new();
        let mut chunk = [0u8; 1024];
        loop {
            if buf.windows(4).any(|w| w == b"\r\n\r\n") || buf.len() > MAX_HEADER_BYTES {
                break;
            }
            match stream.read(&mut chunk) {
                Ok(0) => return,
                Ok(n) => buf.extend_from_slice(&chunk[..n]),
                Err(_) => return,
            }
        }
        let text = String::from_utf8_lossy(&buf).to_string();
        let mut lines = text.split("\r\n");
        let method = lines
            .next()
            .and_then(|line| line.split_whitespace().next())
            .unwrap_or("GET")
            .to_string();
        let mut range_header: Option<String> = None;
        for line in lines {
            if let Some((name, value)) = line.split_once(':') {
                if name.eq_ignore_ascii_case("range") {
                    range_header = Some(value.trim().to_string());
                }
            }
        }
        let total = data.len();
        let asked = range_header.as_deref().and_then(|header| {
            let spec = header.trim().strip_prefix("bytes=")?;
            let (a, b) = spec.split_once('-')?;
            Some((a.parse::<usize>().ok()?, b.parse::<usize>().ok()?))
        });
        let (start, end) = match asked {
            Some((start, _)) if start >= total => {
                let head = format!(
                    "HTTP/1.1 416 Range Not Satisfiable\r\nContent-Range: bytes */{total}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
                );
                let _ = stream.write_all(head.as_bytes());
                return;
            }
            Some((start, end)) => (start, end.min(total - 1)),
            None => (0, total - 1),
        };
        let body = &data[start..=end];
        let status = if asked.is_some() {
            "206 Partial Content"
        } else {
            "200 OK"
        };
        let mut head = format!(
            "HTTP/1.1 {status}\r\nContent-Type: audio/flac\r\nContent-Length: {}\r\nAccept-Ranges: bytes\r\nConnection: close\r\n",
            body.len()
        );
        if asked.is_some() {
            head.push_str(&format!("Content-Range: bytes {start}-{end}/{total}\r\n"));
        }
        head.push_str("\r\n");
        if stream.write_all(head.as_bytes()).is_err() {
            return;
        }
        if method != "HEAD" {
            let _ = stream.write_all(body);
        }
    }

    struct Reply {
        status: u16,
        headers: HashMap<String, String>,
        body: Vec<u8>,
    }

    impl Reply {
        fn header(&self, name: &str) -> Option<&str> {
            self.headers
                .get(&name.to_ascii_lowercase())
                .map(|value| value.as_str())
        }
    }

    fn call(addr: SocketAddr, path: &str, method: &str, range: Option<&str>) -> Reply {
        let mut stream = TcpStream::connect(addr).expect("connect relay");
        stream
            .set_read_timeout(Some(Duration::from_secs(40)))
            .expect("timeout");
        let mut request = format!("{method} {path} HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n");
        if let Some(range) = range {
            request.push_str(&format!("Range: {range}\r\n"));
        }
        request.push_str("\r\n");
        stream.write_all(request.as_bytes()).expect("write request");
        let mut raw = Vec::new();
        stream.read_to_end(&mut raw).expect("read response");
        let split = raw
            .windows(4)
            .position(|w| w == b"\r\n\r\n")
            .map(|at| at + 4)
            .unwrap_or(raw.len());
        let head = String::from_utf8_lossy(&raw[..split]).to_string();
        let body = raw[split..].to_vec();
        let mut lines = head.split("\r\n");
        let status = lines
            .next()
            .and_then(|line| line.split_whitespace().nth(1))
            .and_then(|code| code.parse::<u16>().ok())
            .unwrap_or(0);
        let mut headers = HashMap::new();
        for line in lines {
            if let Some((name, value)) = line.split_once(':') {
                headers.insert(name.trim().to_ascii_lowercase(), value.trim().to_string());
            }
        }
        Reply {
            status,
            headers,
            body,
        }
    }

    fn path_for(server: &RelayServer, target: &str) -> String {
        format!("/{}/{}", server.token, URL_SAFE_NO_PAD.encode(target.as_bytes()))
    }

    fn setup() -> (Arc<Vec<u8>>, MockOrigin, Arc<RelayServer>) {
        let data = payload();
        let origin = start_mock(data.clone());
        let server = RelayServer::start_with_options(true).expect("relay start");
        (data, origin, server)
    }

    #[test]
    fn relay_url_shape() {
        let server = RelayServer::start_with_options(true).expect("relay start");
        let url = server.relay_url("https://example.test/a.flac");
        let prefix = format!("http://127.0.0.1:{}/{}/", server.addr.port(), server.token);
        assert!(url.starts_with(&prefix), "unexpected url {url}");
        let encoded = url.trim_start_matches(&prefix);
        assert_eq!(
            URL_SAFE_NO_PAD.decode(encoded).ok(),
            Some(b"https://example.test/a.flac".to_vec())
        );
        assert!(!server.token.is_empty());
    }

    #[test]
    fn ranged_get_returns_206_with_exact_bytes() {
        let (data, origin, server) = setup();
        let target = format!("http://{}/f", origin.addr);
        let reply = call(
            server.addr,
            &path_for(&server, &target),
            "GET",
            Some("bytes=1000-4999"),
        );
        assert_eq!(reply.status, 206);
        assert_eq!(reply.header("accept-ranges"), Some("bytes"));
        assert_eq!(reply.header("content-type"), Some("audio/flac"));
        assert_eq!(reply.header("content-length"), Some("4000"));
        let expected_range = format!("bytes 1000-4999/{PAYLOAD_LEN}");
        assert_eq!(reply.header("content-range"), Some(expected_range.as_str()));
        assert_eq!(reply.body, data[1000..5000].to_vec());
    }

    #[test]
    fn open_ended_range_runs_in_parallel_to_eof() {
        let (data, origin, server) = setup();
        let target = format!("http://{}/f", origin.addr);
        let reply = call(
            server.addr,
            &path_for(&server, &target),
            "GET",
            Some("bytes=150000-"),
        );
        assert_eq!(reply.status, 206);
        let expected_range = format!("bytes 150000-{}/{PAYLOAD_LEN}", PAYLOAD_LEN - 1);
        assert_eq!(reply.header("content-range"), Some(expected_range.as_str()));
        let expected_len = (PAYLOAD_LEN - 150000).to_string();
        assert_eq!(reply.header("content-length"), Some(expected_len.as_str()));
        assert_eq!(reply.body, data[150000..].to_vec());
    }

    #[test]
    fn full_get_and_head_are_correct() {
        let (data, origin, server) = setup();
        let target = format!("http://{}/f", origin.addr);
        let path = path_for(&server, &target);
        let expected_len = PAYLOAD_LEN.to_string();

        let full = call(server.addr, &path, "GET", None);
        assert_eq!(full.status, 200);
        assert_eq!(full.header("content-range"), None);
        assert_eq!(full.header("content-length"), Some(expected_len.as_str()));
        assert_eq!(full.body, data.as_ref().clone());

        let head = call(server.addr, &path, "HEAD", None);
        assert_eq!(head.status, 200);
        assert_eq!(head.header("content-length"), Some(expected_len.as_str()));
        assert!(head.body.is_empty());

        let head_ranged = call(server.addr, &path, "HEAD", Some("bytes=0-"));
        assert_eq!(head_ranged.status, 206);
        assert_eq!(head_ranged.header("content-length"), Some(expected_len.as_str()));
        assert!(head_ranged.body.is_empty());
    }

    #[test]
    fn bad_token_bad_target_and_bad_method_are_rejected() {
        let (_data, origin, server) = setup();
        let target = format!("http://{}/f", origin.addr);
        let good = path_for(&server, &target);

        let wrong_token = format!("/deadbeef/{}", URL_SAFE_NO_PAD.encode(target.as_bytes()));
        assert_eq!(call(server.addr, &wrong_token, "GET", None).status, 403);

        let bad_base64 = format!("/{}/not*base64!", server.token);
        assert_eq!(call(server.addr, &bad_base64, "GET", None).status, 400);

        let no_slash = format!("/{}", server.token);
        assert_eq!(call(server.addr, &no_slash, "GET", None).status, 403);

        let scheme = format!("/{}/{}", server.token, URL_SAFE_NO_PAD.encode("ftp://x/y"));
        assert_eq!(call(server.addr, &scheme, "GET", None).status, 400);

        assert_eq!(call(server.addr, &good, "POST", None).status, 405);
    }

    #[test]
    fn public_start_rejects_plain_http_and_unsatisfiable_range_is_416() {
        let public = RelayServer::start().expect("relay start");
        let plain = format!(
            "/{}/{}",
            public.token,
            URL_SAFE_NO_PAD.encode("http://127.0.0.1:9/f")
        );
        assert_eq!(call(public.addr, &plain, "GET", None).status, 400);

        let (_data, origin, server) = setup();
        let target = format!("http://{}/f", origin.addr);
        let past = call(
            server.addr,
            &path_for(&server, &target),
            "GET",
            Some(&format!("bytes={PAYLOAD_LEN}-")),
        );
        assert_eq!(past.status, 416);
        let expected_range = format!("bytes */{PAYLOAD_LEN}");
        assert_eq!(past.header("content-range"), Some(expected_range.as_str()));
    }

    #[test]
    fn client_disconnect_does_not_break_later_requests() {
        let (data, origin, server) = setup();
        let target = format!("http://{}/f", origin.addr);
        let path = path_for(&server, &target);

        let mut stream = TcpStream::connect(server.addr).expect("connect");
        let request = format!(
            "GET {path} HTTP/1.1\r\nHost: 127.0.0.1\r\nRange: bytes=0-\r\nConnection: close\r\n\r\n"
        );
        stream.write_all(request.as_bytes()).expect("write");
        let mut head = [0u8; 16];
        let _ = stream.read(&mut head);
        drop(stream); // player paused or seeked away

        let after = call(server.addr, &path, "GET", Some("bytes=200000-"));
        assert_eq!(after.status, 206);
        assert_eq!(after.body, data[200000..].to_vec());
    }

    #[test]
    fn range_parsing_covers_open_suffix_multi_and_headers() {
        assert!(matches!(parse_range(None), RangeSpec::None));
        match parse_range(Some("bytes=5-")) {
            RangeSpec::Single { start, end } => {
                assert_eq!(start, 5);
                assert_eq!(end, None);
            }
            _ => panic!("expected a single range"),
        }
        match parse_range(Some("bytes=5-9")) {
            RangeSpec::Single { start, end } => {
                assert_eq!(start, 5);
                assert_eq!(end, Some(9));
            }
            _ => panic!("expected a single range"),
        }
        assert!(matches!(parse_range(Some("bytes=-500")), RangeSpec::Passthrough(_)));
        assert!(matches!(
            parse_range(Some("bytes=0-1,5-9")),
            RangeSpec::Passthrough(_)
        ));
        assert!(matches!(parse_range(Some("items=0-1")), RangeSpec::Passthrough(_)));
        assert_eq!(parse_content_range("bytes 10-19/100"), Some((10, 19, 100)));
        assert_eq!(parse_content_range("BYTES 10-19/100"), Some((10, 19, 100)));
        assert_eq!(parse_content_range("bytes 10-19/*"), None);
        assert_eq!(parse_unsatisfied_range("bytes */100"), Some(100));
        assert_eq!(parse_unsatisfied_range("nonsense"), None);
    }
}
