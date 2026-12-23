//! Built-in direct audio sources. No TrK0 servers.
//!
//! Ports of `reference/echo-saavn-320` (MIT) and `reference/echo-lossless`
//! (GPL-3.0). See `docs/SOURCES.md` for the porting map.
//!
//! Module map:
//! - [`http`]: bounded blocking JSON client shared by every source.
//! - [`saavn`]: JioSaavn search + DES-ECB media URL decryption (up to 320 kbps).
//! - [`lossless`]: six-provider lossless racing with circuit breakers.
//!
//! The on-device loopback relay (`relay`) is a separate module owned by
//! another lane; it is not declared here yet.

use std::collections::HashSet;
use std::fmt;

pub mod http;
pub mod lossless;
pub mod relay;
pub mod saavn;

pub use lossless::{LosslessQuality, LosslessResolver, ProviderHealth, ResolvedLossless};
pub use relay::RelayServer;
pub use saavn::SaavnClient;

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
    /// Language/genre label reported by the source when available.
    pub genre: Option<String>,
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

/// Decodes the small HTML entity set JioSaavn emits in titles and names.
pub(crate) fn decode_entities(text: &str) -> String {
    if !text.contains('&') {
        return text.to_string();
    }
    let mut decoded = text
        .replace("&quot;", "\"")
        .replace("&#039;", "'")
        .replace("&#39;", "'")
        .replace("&apos;", "'")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&nbsp;", " ")
        .replace("&#256;", "Ā");
    decoded = decode_numeric_entities(&decoded);
    decoded.replace("&amp;", "&")
}

fn decode_numeric_entities(text: &str) -> String {
    if !text.contains("&#") {
        return text.to_string();
    }
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(start) = rest.find("&#") {
        out.push_str(&rest[..start]);
        let tail = &rest[start + 2..];
        let Some(end) = tail.find(';') else {
            out.push_str(&rest[start..]);
            return out;
        };
        match tail[..end].parse::<u32>().ok().and_then(char::from_u32) {
            Some(ch) => {
                out.push(ch);
                rest = &tail[end + 1..];
            }
            None => {
                out.push_str("&#");
                rest = tail;
            }
        }
    }
    out.push_str(rest);
    out
}

/// Lowercased alphanumeric tokens of an entity-decoded string.
pub(crate) fn words(text: &str) -> Vec<String> {
    decode_entities(text)
        .to_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .filter(|word| !word.is_empty())
        .map(str::to_string)
        .collect()
}

/// Scores a provider candidate against the requested track metadata.
///
/// Title and artist use an F1 overlap of word sets (title weight 140, artist
/// weight 40), an exact title match adds 20, and the duration either adds
/// (within 3 s / 10 s) or subtracts when it is far off. Scores above ~15 mean
/// "same track"; unrelated tracks score near or below zero.
pub(crate) fn score_candidate(
    title: &str,
    artist: &str,
    duration_ms: Option<i64>,
    candidate_title: &str,
    candidate_artist: &str,
    candidate_duration_ms: Option<i64>,
) -> i32 {
    let query_title = words(title);
    let query_artist = words(artist);
    let cand_title = words(candidate_title);
    let cand_artist = words(candidate_artist);
    if query_title.is_empty() || cand_title.is_empty() {
        return i32::MIN / 2;
    }

    let mut score = (overlap_f1(&query_title, &cand_title) * 140.0).round() as i32;
    // No artist in the query means artist similarity is unknown, not perfect.
    let artist_score = if query_artist.is_empty() {
        0.0
    } else {
        overlap_f1(&query_artist, &cand_artist)
    };
    score += (artist_score * 40.0).round() as i32;
    // A same-title song by a different artist is not the requested track.
    // `words` splits on commas, so multi-artist credits ("Sachin-Jigar,
    // Madhubanti Bagchi") still overlap on the credited artist.
    if !query_artist.is_empty()
        && !cand_artist.is_empty()
        && shared_words(&query_artist, &cand_artist) == 0
    {
        score -= 110;
    }
    if query_title == cand_title {
        score += 20;
    }
    if let (Some(wanted), Some(found)) = (duration_ms, candidate_duration_ms) {
        let delta = (wanted - found).abs();
        if delta <= 3_000 {
            score += 20;
        } else if delta <= 10_000 {
            score += 5;
        } else if delta > 30_000 {
            score -= 15;
        }
    }
    score
}

fn shared_words(a: &[String], b: &[String]) -> usize {
    let set: HashSet<&String> = b.iter().collect();
    a.iter().filter(|word| set.contains(*word)).count()
}

fn overlap_f1(query: &[String], candidate: &[String]) -> f64 {
    if query.is_empty() || candidate.is_empty() {
        return 0.0;
    }
    let candidate_set: HashSet<&String> = candidate.iter().collect();
    let matched = query
        .iter()
        .filter(|word| candidate_set.contains(word))
        .count() as f64;
    if matched == 0.0 {
        return 0.0;
    }
    let precision = matched / candidate.len() as f64;
    let recall = matched / query.len() as f64;
    2.0 * precision * recall / (precision + recall)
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

    #[test]
    fn decodes_named_and_numeric_entities() {
        assert_eq!(decode_entities("Tum Hi Ho &amp; More"), "Tum Hi Ho & More");
        assert_eq!(decode_entities("&quot;A&quot; &#39;B&#39;"), "\"A\" 'B'");
        assert_eq!(decode_entities("A&lt;B&gt;C"), "A<B>C");
        assert_eq!(decode_entities("x&#8211;y"), "x–y");
        assert_eq!(decode_entities("plain"), "plain");
    }

    #[test]
    fn tokenises_and_lowercases() {
        assert_eq!(words("Tum Hi-Ho (Reprise)"), vec!["tum", "hi", "ho", "reprise"]);
        assert!(words("   ").is_empty());
    }

    #[test]
    fn exact_match_scores_far_above_unrelated() {
        let exact = score_candidate(
            "Tum Hi Ho",
            "Arijit Singh",
            Some(261_000),
            "Tum Hi Ho &amp; More",
            "Arijit Singh, Mithoon",
            Some(262_000),
        );
        let unrelated = score_candidate(
            "Tum Hi Ho",
            "Arijit Singh",
            Some(261_000),
            "Shape of You",
            "Ed Sheeran",
            Some(233_000),
        );
        assert!(exact >= 100, "exact scored {exact}");
        assert!(unrelated < 15, "unrelated scored {unrelated}");
    }

    #[test]
    fn duration_distance_penalises_mismatch() {
        let close = score_candidate("Song", "Artist", Some(200_000), "Song", "Artist", Some(201_000));
        let far = score_candidate("Song", "Artist", Some(200_000), "Song", "Artist", Some(260_000));
        assert!(close > far);
    }

    #[test]
    fn wrong_artist_ranks_below_correct_artist() {
        let right = score_candidate(
            "Aaj Ki Raat",
            "Sachin-Jigar, Madhubanti Bagchi",
            Some(228_000),
            "Aaj Ki Raat",
            "Sachin-Jigar, Madhubanti Bagchi, Divya Kumar",
            Some(228_000),
        );
        let wrong = score_candidate(
            "Aaj Ki Raat",
            "Sachin-Jigar, Madhubanti Bagchi",
            Some(228_000),
            "Aaj Ki Raat",
            "Shankar-Ehsaan-Loy",
            Some(368_000),
        );
        assert!(right > wrong + 100, "right={right} wrong={wrong}");
    }
}
