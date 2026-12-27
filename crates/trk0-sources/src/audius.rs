//! Audius public API source (no account, no token).
//!
//! Flow: search the public discovery API by metadata -> pick the best matching
//! track -> return the stable `/stream` endpoint. The endpoint issues a 302 to
//! a short-lived signed creator-node URL, so it is safe to cache and works in
//! the app's media player and downloader.
//!
//! Recommendations follow Audius' own radio graph: the track's related list,
//! more tracks from the same artist, then tracks from related artists.

use std::collections::{HashMap, HashSet, VecDeque};

use serde_json::Value;

use crate::http::SourceHttp;
use crate::{
    score_candidate, search_queries, ResolvedSource, SourceError, CONFIDENT_SCORE,
    MAX_SEARCH_QUERIES,
};

const API_BASE: &str = "https://api.audius.co/v1";
const APP_NAME: &str = "TrK0";
/// Minimum metadata score accepted as "the same track".
const MIN_SCORE: i32 = 25;
/// Search page size.
const SEARCH_LIMIT: usize = 10;
/// Maximum recommendations returned by one call.
const MAX_RELATED: usize = 20;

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
    ///
    /// Tries the full metadata first, then progressively shorter queries
    /// (parentheticals stripped, each credited artist on its own) while still
    /// scoring every candidate against the original title and artist.
    pub fn resolve_by_metadata(
        &self,
        title: &str,
        artist: &str,
        duration_ms: Option<i64>,
    ) -> Result<ResolvedSource, SourceError> {
        if title.trim().is_empty() {
            return Err(SourceError::NotFound);
        }
        let mut best: Option<(i32, AudiusTrack)> = None;
        let mut seen: HashSet<String> = HashSet::new();
        let mut last_error = SourceError::NotFound;

        for query in search_queries(title, artist)
            .into_iter()
            .take(MAX_SEARCH_QUERIES)
        {
            let body = match self.http.get_json(
                &format!("{API_BASE}/tracks/search"),
                &[
                    ("query", query),
                    ("app_name", APP_NAME.to_string()),
                    ("limit", SEARCH_LIMIT.to_string()),
                ],
                &[],
                2,
            ) {
                Ok(body) => body,
                Err(err) => {
                    last_error = err;
                    continue;
                }
            };
            for (score, track) in parse_search(&body, title, artist, duration_ms) {
                if score < MIN_SCORE || !seen.insert(track.id.clone()) {
                    continue;
                }
                if best.as_ref().is_none_or(|(current, _)| score > *current) {
                    best = Some((score, track));
                }
            }
            if best.as_ref().is_some_and(|(score, _)| *score >= CONFIDENT_SCORE) {
                break;
            }
        }

        best.map(|(_, track)| stream_for(&track))
            .ok_or(last_error)
    }

    /// Resolves an Audius track id directly (exact match, no search).
    pub fn resolve_by_id(&self, track_id: &str) -> Result<ResolvedSource, SourceError> {
        let track_id = track_id.trim();
        if !is_audius_id(track_id) {
            return Err(SourceError::NotFound);
        }
        let body = self
            .http
            .get_json(
                &format!("{API_BASE}/tracks/{track_id}"),
                &[("app_name", APP_NAME.to_string())],
                &[],
                2,
            )
            .map_err(|err| match err {
                SourceError::NotFound => SourceError::NotFound,
                other => other,
            })?;
        let raw = body.get("data").ok_or(SourceError::NotFound)?;
        let track = parse_track(raw).ok_or(SourceError::NotFound)?;
        if !track.streamable {
            return Err(SourceError::NotFound);
        }
        Ok(stream_for(&track))
    }

    /// Returns tracks to follow the seed track: related tracks, more from the
    /// same artist, then tracks from related artists. Mirrors Audius' own
    /// radio graph. When `track_id` is not an Audius id, falls back to a
    /// same-artist search.
    pub fn related_tracks(
        &self,
        track_id: &str,
        artist: &str,
        limit: usize,
    ) -> Result<Vec<AudiusRelated>, SourceError> {
        let limit = limit.clamp(1, MAX_RELATED);
        let artist = artist.trim();
        let track_id = track_id.trim();
        if !is_audius_id(track_id) && artist.is_empty() {
            return Err(SourceError::NotFound);
        }

        let mut same_artist: Vec<AudiusRelated> = Vec::new();
        let mut related: Vec<AudiusRelated> = Vec::new();
        let mut discovered: Vec<AudiusRelated> = Vec::new();
        let mut seed_id: Option<String> = None;

        if is_audius_id(track_id) {
            if let Ok(body) = self.http.get_json(
                &format!("{API_BASE}/tracks/{track_id}"),
                &[("app_name", APP_NAME.to_string())],
                &[],
                1,
            ) {
                if let Some(raw) = body.get("data") {
                    if let Some(track) = parse_track(raw) {
                        seed_id = Some(track.id.clone());
                        if let Some(user_id) = track.user_id.clone() {
                            if let Ok(more) = self.user_tracks(&user_id) {
                                same_artist.extend(more);
                            }
                            if discovered.len() < limit * 2 {
                                if let Ok(users) = self.related_users(&user_id) {
                                    for user in users.iter().take(2) {
                                        if let Ok(tracks) = self.user_tracks(&user.id) {
                                            discovered.extend(
                                                tracks.into_iter().filter(|t| {
                                                    t.user_id.as_deref() != Some(user_id.as_str())
                                                }),
                                            );
                                        }
                                        if discovered.len() >= limit * 2 {
                                            break;
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
            if let Ok(body) = self.http.get_json(
                &format!("{API_BASE}/tracks/{track_id}/related"),
                &[
                    ("app_name", APP_NAME.to_string()),
                    ("limit", "20".to_string()),
                ],
                &[],
                1,
            ) {
                related.extend(parse_track_list(&body));
            }
        }

        // Fallback or top-up: search by artist, accept only same-artist rows.
        if same_artist.is_empty() && !artist.is_empty() && related.len() < limit {
            let query = if artist.split_whitespace().count() > 1 {
                artist.to_string()
            } else {
                format!("{artist} music")
            };
            if let Ok(body) = self.http.get_json(
                &format!("{API_BASE}/tracks/search"),
                &[
                    ("query", query),
                    ("app_name", APP_NAME.to_string()),
                    ("limit", "20".to_string()),
                ],
                &[],
                2,
            ) {
                let artist_words = crate::words(artist);
                for track in parse_track_list(&body) {
                    let cand_words = crate::words(&track.artist);
                    if cand_words.iter().any(|word| artist_words.contains(word)) {
                        same_artist.push(track);
                    }
                }
            }
        }

        let picked = pick_recommendations(
            seed_id.as_deref(),
            same_artist,
            related,
            discovered,
            limit,
        );
        if picked.is_empty() {
            return Err(SourceError::NotFound);
        }
        Ok(picked)
    }

    fn user_tracks(&self, user_id: &str) -> Result<Vec<AudiusRelated>, SourceError> {
        if !is_audius_id(user_id) {
            return Err(SourceError::NotFound);
        }
        let body = self.http.get_json(
            &format!("{API_BASE}/users/{user_id}/tracks"),
            &[
                ("app_name", APP_NAME.to_string()),
                ("limit", "20".to_string()),
            ],
            &[],
            2,
        )?;
        Ok(parse_track_list(&body))
    }

    fn related_users(&self, user_id: &str) -> Result<Vec<AudiusUser>, SourceError> {
        if !is_audius_id(user_id) {
            return Err(SourceError::NotFound);
        }
        let body = self.http.get_json(
            &format!("{API_BASE}/users/{user_id}/related"),
            &[
                ("app_name", APP_NAME.to_string()),
                ("limit", "6".to_string()),
            ],
            &[],
            2,
        )?;
        Ok(parse_user_list(&body))
    }
}

/// A recommended track from the Audius catalog.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AudiusRelated {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub duration_ms: Option<i64>,
    pub genre: Option<String>,
    pub thumbnail_url: Option<String>,
    pub user_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct AudiusUser {
    id: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct AudiusTrack {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub user_id: Option<String>,
    pub duration_ms: Option<i64>,
    pub genre: Option<String>,
    pub thumbnail_url: Option<String>,
    pub streamable: bool,
}

fn stream_for(track: &AudiusTrack) -> ResolvedSource {
    ResolvedSource {
        url: format!("{API_BASE}/tracks/{}/stream?app_name={APP_NAME}", track.id),
        provider: "audius".to_string(),
        codec: "mp3".to_string(),
        bitrate_kbps: None,
        genre: track.genre.clone(),
    }
}

// Audius ids are short base58-ish tokens (observed 5-7 chars). Keeping the
// upper bound below 8 means 8-char JioSaavn ids and 11-char YouTube ids are
// never mistaken for Audius ids.
fn is_audius_id(value: &str) -> bool {
    let value = value.trim();
    (4..=7).contains(&value.len())
        && value
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}

/// True when `value` has the shape of an Audius track id.
pub fn looks_like_track_id(value: &str) -> bool {
    is_audius_id(value)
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
        .filter_map(parse_track)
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

fn parse_track_list(body: &Value) -> Vec<AudiusRelated> {
    body.get("data")
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(parse_track)
                .filter(|track| track.streamable)
                .map(|track| AudiusRelated {
                    id: track.id,
                    title: track.title,
                    artist: track.artist,
                    duration_ms: track.duration_ms,
                    genre: track.genre,
                    thumbnail_url: track.thumbnail_url,
                    user_id: track.user_id,
                })
                .collect()
        })
        .unwrap_or_default()
}

fn parse_user_list(body: &Value) -> Vec<AudiusUser> {
    body.get("data")
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(|raw| {
                    let id = raw.get("id").and_then(Value::as_str)?.trim();
                    if !is_audius_id(id) {
                        return None;
                    }
                    Some(AudiusUser {
                        id: id.to_string(),
                    })
                })
                .collect()
        })
        .unwrap_or_default()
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
    let user = raw.get("user");
    let artist = user
        .and_then(|user| user.get("name"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|name| !name.is_empty())
        .unwrap_or("Unknown Artist")
        .to_string();
    let user_id = user
        .and_then(|user| user.get("id"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|id| !id.is_empty())
        .map(str::to_string);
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
    let thumbnail_url = artwork_url(raw.get("artwork")).or_else(|| artwork_url(raw.get("cover_art")));
    // `policy: "SNIP"` marks 30-second previews, not full songs.
    let snipped = raw
        .get("policy")
        .and_then(Value::as_str)
        .is_some_and(|policy| policy.eq_ignore_ascii_case("SNIP"));
    let streamable = raw
        .get("is_streamable")
        .and_then(Value::as_bool)
        .unwrap_or(true)
        && !snipped;
    Some(AudiusTrack {
        id: id.to_string(),
        title: title.to_string(),
        artist,
        user_id,
        duration_ms,
        genre,
        thumbnail_url,
        streamable,
    })
}

fn artwork_url(value: Option<&Value>) -> Option<String> {
    let value = value?;
    let pick = |key: &str| {
        value
            .get(key)
            .and_then(Value::as_str)
            .filter(|url| url.starts_with("https://"))
            .map(str::to_string)
    };
    pick("480x480").or_else(|| pick("1000x1000")).or_else(|| pick("150x150"))
}

fn pick_recommendations(
    seed_id: Option<&str>,
    same_artist: Vec<AudiusRelated>,
    related: Vec<AudiusRelated>,
    discovered: Vec<AudiusRelated>,
    limit: usize,
) -> Vec<AudiusRelated> {
    let mut seen_ids = HashSet::new();
    let mut seen_titles = HashSet::new();
    if let Some(id) = seed_id {
        seen_ids.insert(id.to_string());
    }
    let mut queues = [
        prepare_pool(same_artist, &mut seen_ids, &mut seen_titles),
        prepare_pool(related, &mut seen_ids, &mut seen_titles),
        prepare_pool(discovered, &mut seen_ids, &mut seen_titles),
    ]
    .map(VecDeque::from);

    let mut out = Vec::new();
    let mut last_artist: Option<String> = None;
    let mut same_artist_run = 0usize;
    // Rotate queues so familiar tracks alternate with discovery.
    let mut cursor = 0usize;
    while out.len() < limit {
        let mut picked: Option<AudiusRelated> = None;
        let mut blocked: Vec<AudiusRelated> = Vec::new();
        for step in 0..queues.len() {
            let index = (cursor + step) % queues.len();
            let Some(front) = queues[index].front() else {
                continue;
            };
            let key = front.artist.trim().to_lowercase();
            let repeat = last_artist.as_deref() == Some(key.as_str());
            if repeat && same_artist_run >= 2 {
                blocked.push(queues[index].pop_front().unwrap());
                continue;
            }
            let item = queues[index].pop_front().unwrap();
            same_artist_run = if repeat { same_artist_run + 1 } else { 1 };
            last_artist = Some(key);
            cursor = (index + 1) % queues.len();
            picked = Some(item);
            break;
        }
        // Every queue front repeated the artist; emit one blocked candidate
        // and put the rest back so nothing is lost.
        if picked.is_none() {
            match blocked.first() {
                Some(item) => {
                    picked = Some(item.clone());
                    for extra in blocked.into_iter().skip(1) {
                        let idx = queues
                            .iter()
                            .position(|q| {
                                q.front().map(|f| f.id == extra.id).unwrap_or(false)
                            })
                            .unwrap_or(0);
                        queues[idx].push_front(extra);
                    }
                }
                None => break,
            }
        }
        out.push(picked.unwrap());
    }
    out
}

fn prepare_pool(
    pool: Vec<AudiusRelated>,
    seen_ids: &mut HashSet<String>,
    seen_titles: &mut HashSet<String>,
) -> Vec<AudiusRelated> {
    let mut groups: HashMap<String, VecDeque<AudiusRelated>> = HashMap::new();
    let mut order: Vec<String> = Vec::new();
    for item in pool {
        if !seen_ids.insert(item.id.clone()) {
            continue;
        }
        let title_key = item.title.trim().to_lowercase();
        if title_key.is_empty() || !seen_titles.insert(title_key) {
            continue;
        }
        let artist_key = item.artist.trim().to_lowercase();
        if !groups.contains_key(&artist_key) {
            order.push(artist_key.clone());
        }
        groups.entry(artist_key).or_default().push_back(item);
    }
    let mut queues: Vec<VecDeque<AudiusRelated>> = order
        .into_iter()
        .filter_map(|key| groups.remove(&key))
        .collect();
    let mut out = Vec::new();
    loop {
        let mut progressed = false;
        for queue in queues.iter_mut() {
            if let Some(item) = queue.pop_front() {
                out.push(item);
                progressed = true;
            }
        }
        if !progressed {
            break;
        }
    }
    out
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
                    "artwork": { "480x480": "https://img/a.jpg" },
                    "user": { "id": "u1", "name": "Ed Sheeran" }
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
        assert_eq!(
            ranked[0].1.thumbnail_url.as_deref(),
            Some("https://img/a.jpg")
        );
        assert_eq!(ranked[0].1.user_id.as_deref(), Some("u1"));
    }

    #[test]
    fn drops_non_streamable_and_bad_ids() {
        let body = json!({
            "data": [
                { "id": "ok1", "title": "Song", "user": { "name": "A" } },
                { "id": "bad id", "title": "Song", "user": { "name": "A" } },
                { "id": "ok2", "title": "Song", "is_streamable": false, "user": { "name": "A" } },
                { "id": "ok3", "title": "Song", "policy": "SNIP", "user": { "name": "A" } }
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

    #[test]
    fn stream_url_is_stable_api_endpoint() {
        let track = AudiusTrack {
            id: "abc123".into(),
            title: "Song".into(),
            artist: "Artist".into(),
            user_id: None,
            duration_ms: None,
            genre: Some("Electronic".into()),
            thumbnail_url: None,
            streamable: true,
        };
        let resolved = stream_for(&track);
        assert_eq!(
            resolved.url,
            "https://api.audius.co/v1/tracks/abc123/stream?app_name=TrK0"
        );
        assert_eq!(resolved.codec, "mp3");
        assert_eq!(resolved.genre.as_deref(), Some("Electronic"));
    }

    #[test]
    fn direct_id_validation_rejects_non_audius_shapes() {
        assert!(is_audius_id("KlEBy"));
        assert!(is_audius_id("6M5E9"));
        assert!(!is_audius_id(""));
        assert!(!is_audius_id("bad id"));
        assert!(!is_audius_id("../../etc"));
        assert!(!is_audius_id("dQw4w9WgXcQ")); // 11 chars: YouTube id
    }

    fn related(id: &str, title: &str, artist: &str) -> AudiusRelated {
        AudiusRelated {
            id: id.into(),
            title: title.into(),
            artist: artist.into(),
            duration_ms: Some(180_000),
            genre: None,
            thumbnail_url: None,
            user_id: None,
        }
    }

    #[test]
    fn recommendations_skip_seed_dedupe_and_rotate_artists() {
        let same = vec![
            related("seed1", "Seed Track", "Lofi Army"),
            related("same1", "Same One", "Lofi Army"),
            related("same2", "Same Two", "Lofi Army"),
            related("same3", "Same Three", "Lofi Army"),
            related("same4", "Same Two", "Lofi Army"),
        ];
        let rel = vec![
            related("rel1", "Related One", "Chillhop"),
            related("rel2", "Related Two", "Chillhop"),
            related("rel3", "Related Three", "Jazz Cat"),
        ];
        let disc = vec![related("disc1", "Discovery", "New Artist")];
        let picked = pick_recommendations(Some("seed1"), same, rel, disc, 7);
        assert_eq!(picked.len(), 7);
        assert!(picked.iter().all(|t| t.id != "seed1"));
        let ids: Vec<&str> = picked.iter().map(|t| t.id.as_str()).collect();
        assert!(ids.contains(&"rel1"));
        assert!(ids.contains(&"disc1"));
        assert_eq!(
            picked.iter().filter(|t| t.title == "Same Two").count(),
            1
        );
        // No artist three times in a row.
        for window in picked.windows(3) {
            assert!(
                !(window[0].artist == window[1].artist
                    && window[1].artist == window[2].artist),
                "three same-artist rows: {:?}",
                window.iter().map(|t| &t.artist).collect::<Vec<_>>()
            );
        }
    }
}
