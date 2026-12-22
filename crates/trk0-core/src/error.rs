//! Engine error type shared across Rust modules.

use std::fmt;

/// Errors produced by the TrK0 Rust engine.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CoreError {
    /// Transport-level failure (DNS, TLS, timeout, connection reset).
    Network(String),
    /// An HTTP request returned a non-success status code.
    Http {
        status: u16,
        retryable: bool,
        message: String,
    },
    /// The remote API returned an error status or a non-playable response.
    Api(String),
    /// A response could not be parsed into the expected shape.
    Parse(String),
    /// A requested entity or stream could not be found.
    NotFound(String),
    /// Local cache / SQLite failure.
    Cache(String),
    /// Invalid caller input.
    InvalidInput(String),
    /// Local filesystem failure.
    Io(String),
}

impl CoreError {
    /// Returns true when retrying the same request may succeed.
    pub fn is_retryable(&self) -> bool {
        match self {
            Self::Network(_) => true,
            Self::Http { retryable, .. } => *retryable,
            _ => false,
        }
    }
}

impl fmt::Display for CoreError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Network(msg) => write!(f, "network error: {msg}"),
            Self::Http {
                status, message, ..
            } => write!(f, "http error {status}: {message}"),
            Self::Api(msg) => write!(f, "api error: {msg}"),
            Self::Parse(msg) => write!(f, "parse error: {msg}"),
            Self::NotFound(msg) => write!(f, "not found: {msg}"),
            Self::Cache(msg) => write!(f, "cache error: {msg}"),
            Self::InvalidInput(msg) => write!(f, "invalid input: {msg}"),
            Self::Io(msg) => write!(f, "io error: {msg}"),
        }
    }
}

impl std::error::Error for CoreError {}

/// Convenience result alias used by engine modules.
pub type CoreResult<T> = Result<T, CoreError>;
