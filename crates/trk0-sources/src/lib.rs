//! Built-in direct audio sources. No TrK0 servers.
//!
//! M0 scaffold: defines the common types and a verified quality-selection
//! helper. The JioSaavn client (`saavn`), lossless provider racers
//! (`lossless`), and the localhost-only range relay (`relay`) are ported from
//! `reference/echo-saavn-320` (MIT) and `reference/echo-lossless` (GPL-3.0) in M6.
//! See `docs/SOURCES.md` for the porting map.

use std::fmt;

/// Metadata describing where a resolved audio stream came from.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ResolvedSource {
    /// Direct HTTPS URL, or a loopback relay URL for throttled lossless hosts.
    pub url: String,
    /// Provider identifier, e.g. `jiosaavn`, `qobuzdl`, `monochrome`.
    pub provider: String,
    /// Container/codec, e.g. `aac`, `mp3`, `flac`.
    pub codec: String,
    /// Bitrate in kbps when known.
    pub bitrate_kbps: Option<u32>,
    /// Whether playback must go through the on-device loopback relay.
    pub via_loopback_relay: bool,
}

/// Errors produced while resolving a built-in source.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SourceError {
    NotFound,
    Unavailable(String),
    InvalidResponse(String),
}

impl fmt::Display for SourceError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::NotFound => write!(f, "no matching track found"),
            Self::Unavailable(reason) => write!(f, "source unavailable: {reason}"),
            Self::InvalidResponse(reason) => write!(f, "invalid source response: {reason}"),
        }
    }
}

impl std::error::Error for SourceError {}

/// One downloadable quality tier returned by a provider (e.g. JioSaavn links).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct QualityLink {
    pub bitrate_kbps: u32,
    pub url: String,
}

/// Picks the highest-bitrate usable link (highest quality tier).
///
/// Non-HTTPS URLs are ignored. Returns `None` when no usable link exists.
pub fn pick_highest_quality(links: &[QualityLink]) -> Option<&QualityLink> {
    links
        .iter()
        .filter(|link| link.url.starts_with("https://"))
        .max_by_key(|link| link.bitrate_kbps)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn picks_highest_https_bitrate() {
        let links = vec![
            QualityLink { bitrate_kbps: 96, url: "https://cdn.example/96".into() },
            QualityLink { bitrate_kbps: 320, url: "https://cdn.example/320".into() },
            QualityLink { bitrate_kbps: 160, url: "https://cdn.example/160".into() },
            QualityLink { bitrate_kbps: 1000, url: "http://insecure.example/1000".into() },
        ];
        assert_eq!(pick_highest_quality(&links).unwrap().bitrate_kbps, 320);
    }

    #[test]
    fn returns_none_without_https_links() {
        assert!(pick_highest_quality(&[]).is_none());
        let only_http = vec![QualityLink { bitrate_kbps: 320, url: "http://x".into() }];
        assert!(pick_highest_quality(&only_http).is_none());
    }
}
