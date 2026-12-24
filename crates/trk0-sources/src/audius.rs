//! Audius public API source (no account, no token).
//!
//! Flow: search the public discovery API by metadata -> pick the best matching
//! track -> return the stable `/stream` endpoint. The endpoint issues a 302 to
//! a short-lived signed creator-node URL, so it is safe to cache and works in
//! the app's media player and downloader.

use serde_json::Value;

use crate::http::SourceHttp;
use crate::{score_candidate, ResolvedSource, SourceError};

const API_BASE: &str = "https://api.audius.co/v1";
const APP_NAME: &str = "TrK0";
/// Minimum metadata score accepted as "the same track".
const MIN_SCORE: i32 = 25;
/// Search page size.
const SEARCH_LIMIT: usize = 10;

/// Stateless Audius client.
#[derive(Clone)]
pub struct AudiusClient {
    http: SourceHttp,
}

impl AudiusClient {
    /// Builds a client with the default 6 s request timeout.
    pub fn new() -> Result<Self, SourceError> {
        Ok(Self {
            http: SourceHttp::default_client()?,
        })
    }

    /// Finds the best matching streamable track and returns its stream URL.
    pub fn resolve_by_metadata(
        &self,
        title: &str,
        artist: &str,
        duration_ms: Option<i64>,
    ) -> Result<ResolvedSource, SourceError> {
        if title.trim().is_empty() {
            return Err(SourceError::NotFound);
        }
        let query = if artist.trim().is_empty() {
            title.trim().to_string()
        } else {
            format!("{} {}", title.trim(), artist.trim())
        };
        let body = self.http.get_json(
            &format!("{API_BASE}/tracks/search"),
            &[
                ("query", query),
                ("app_name", APP_NAME.to_string()),
                ("limit", SEARCH_LIMIT.to_string()),
            ],
            &[],
            2,
        )?;
        let best = parse_search(&body, title, artist, duration_ms)
            .into_iter()
            .filter(|(score, _)| *score >= MIN_SCORE)
            .max_by_key(|(score, _)| *score)
            .map(|(_, track)| track)
            .ok_or(SourceError::NotFound)?;
        Ok(ResolvedSource {
            url: format!("{API_BASE}/tracks/{}/stream?app_name={APP_NAME}", best.id),
            provider: "audius".to_string(),
            codec: "mp3".to_string(),
            bitrate_kbps: None,
            genre: best.genre,
        })
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct AudiusTrack {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub duration_ms: Option<i64>,
    pub genre: Option<String>,
    pub streamable: bool,
}

fn parse_search(
    body: &Value,
    title: &str,
    artist: &str,
    duration_ms: Option<i64>,
) -> Vec<(i32, AudiusTrack)> {
    let Some(items) = body.get("data").and_then(Value::as_array) else {
        return Vec::new();
    };
    items
        .iter()
        .filter_map(|raw| parse_track(raw))
        .filter(|track| track.streamable)
        .map(|track| {
            let score = score_candidate(
                title,
                artist,
                duration_ms,
                &track.title,
                &track.artist,
                track.duration_ms,
            );
            (score, track)
        })
        .collect()
}

fn parse_track(raw: &Value) -> Option<AudiusTrack> {
    let id = raw
        .get("id")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|id| !id.is_empty())?;
    if !id
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    {
        return None;
    }
    let title = raw.get("title").and_then(Value::as_str)?.trim();
    if title.is_empty() {
        return None;
    }
    let artist = raw
        .get("user")
        .and_then(|user| user.get("name"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|name| !name.is_empty())
        .unwrap_or("Unknown Artist")
        .to_string();
    let duration_ms = raw
        .get("duration")
        .and_then(Value::as_i64)
        .filter(|seconds| *seconds > 0)
        .map(|seconds| seconds * 1000);
    let genre = raw
        .get("genre")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|genre| !genre.is_empty())
        .map(str::to_string);
    let streamable = raw
        .get("is_streamable")
        .and_then(Value::as_bool)
        .unwrap_or(true);
    Some(AudiusTrack {
        id: id.to_string(),
        title: title.to_string(),
        artist,
        duration_ms,
        genre,
        streamable,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn parses_search_and_scores_candidates() {
        let body = json!({
            "data": [
                {
                    "id": "abc123",
                    "title": "Shape of You",
                    "duration": 233,
                    "genre": "Pop",
                    "is_streamable": true,
                    "user": { "name": "Ed Sheeran" }
                },
                {
                    "id": "def456",
                    "title": "Shape of You (Cover)",
                    "duration": 200,
                    "is_streamable": true,
                    "user": { "name": "Random Uploader" }
                }
            ]
        });
        let ranked = parse_search(&body, "Shape of You", "Ed Sheeran", Some(234_000));
        assert_eq!(ranked.len(), 2);
        assert_eq!(ranked[0].1.id, "abc123");
        assert!(ranked[0].0 > ranked[1].0);
        assert_eq!(ranked[0].1.genre.as_deref(), Some("Pop"));
    }

    #[test]
    fn drops_non_streamable_and_bad_ids() {
        let body = json!({
            "data": [
                { "id": "ok1", "title": "Song", "user": { "name": "A" } },
                { "id": "bad id", "title": "Song", "user": { "name": "A" } },
                { "id": "ok2", "title": "Song", "is_streamable": false, "user": { "name": "A" } }
            ]
        });
        let tracks: Vec<_> = body["data"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(parse_track)
            .filter(|track| track.streamable)
            .collect();
        assert_eq!(tracks.len(), 1);
        assert_eq!(tracks[0].id, "ok1");
    }
}
