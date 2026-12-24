//! JioSaavn 320 kbps source.
//!
//! Port of `reference/echo-saavn-320` (MIT): the same public `api.php`
//! endpoints, the same DES-ECB media-URL decryption, and the same quality tier
//! chain. No API key, no account, no proxy.
//!
//! Flow: search by `title + artist` → score candidates against the requested
//! metadata → fetch `encrypted_media_url` (from the search hit, or
//! `song.getDetails` when the search payload omits it) → decrypt → pick the
//! highest usable tier.
//!
//! The client is stateless. Match and URL caching lives in the engine layer.

use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine as _;
use des::cipher::generic_array::GenericArray;
use des::cipher::{BlockDecrypt, KeyInit};
use des::Des;
use serde_json::Value;

use crate::http::SourceHttp;
use crate::{
    decode_entities, pick_highest_quality, score_candidate, QualityLink, ResolvedSource, SourceError,
};

/// Public JioSaavn web API endpoint.
const API_URL: &str = "https://www.jiosaavn.com/api.php";
/// DES-ECB key shared by every JioSaavn client (upstream constant, not a secret).
const MEDIA_KEY: &[u8; 8] = b"38346591";
/// Minimum metadata score accepted as "the same track".
const MIN_SCORE: i32 = 15;
/// Search page size; upstream accepts up to ~20.
const SEARCH_LIMIT: usize = 20;

/// Quality tiers of the JioSaavn download-URL chain.
const TIERS: [(&str, u32); 5] =
    [("_12", 12), ("_48", 48), ("_96", 96), ("_160", 160), ("_320", 320)];

/// Stateless JioSaavn client.
#[derive(Clone)]
pub struct SaavnClient {
    http: SourceHttp,
}

impl SaavnClient {
    /// Builds a client with the default 6 s request timeout.
    pub fn new() -> Result<Self, SourceError> {
        Ok(Self { http: SourceHttp::default_client()? })
    }

    /// Builds a client on a caller-supplied HTTP client (tests, custom timeouts).
    pub fn with_http(http: SourceHttp) -> Self {
        Self { http }
    }

    /// Finds the best matching track and returns its highest usable quality.
    ///
    /// `prefer_320` gates the 320 kbps tier: it is offered only when the
    /// upstream flags the track as 320-capable and the user asked for it.
    pub fn resolve_by_metadata(
        &self,
        title: &str,
        artist: &str,
        duration_ms: Option<i64>,
        prefer_320: bool,
    ) -> Result<ResolvedSource, SourceError> {
        if title.trim().is_empty() {
            return Err(SourceError::NotFound);
        }
        let query = if artist.trim().is_empty() {
            title.trim().to_string()
        } else {
            format!("{} {}", title.trim(), artist.trim())
        };
        let candidates = self.search(&query)?;
        let best = candidates
            .into_iter()
            .map(|candidate| {
                let score = score_candidate(
                    title,
                    artist,
                    duration_ms,
                    &candidate.title,
                    &candidate.artist,
                    candidate.duration_ms,
                );
                (score, candidate)
            })
            .filter(|(score, _)| *score >= MIN_SCORE)
            .max_by_key(|(score, _)| *score)
            .map(|(_, candidate)| candidate)
            .ok_or(SourceError::NotFound)?;

        let encrypted = match best.encrypted_media_url {
            Some(encrypted) if !encrypted.is_empty() => encrypted,
            _ => self.details_media_url(&best.id)?,
        };
        let decrypted = decrypt_media_url(&encrypted)?;
        let links = quality_links(&decrypted, best.supports_320, prefer_320);
        let chosen = pick_highest_quality(&links).ok_or(SourceError::NotFound)?;
        Ok(ResolvedSource {
            url: chosen.url.clone(),
            provider: "jiosaavn".to_string(),
            codec: "aac".to_string(),
            bitrate_kbps: Some(chosen.bitrate_kbps),
            genre: best.genre.clone(),
        })
    }

    /// Runs `search.getResults` and parses the song hits.
    fn search(&self, query: &str) -> Result<Vec<SongCandidate>, SourceError> {
        let params = api_params(
            "search.getResults",
            &[
                ("q", query.to_string()),
                ("p", "1".to_string()),
                ("n", SEARCH_LIMIT.to_string()),
            ],
        );
        let body = self.http.get_json(API_URL, &params, &[], 2)?;
        let songs = parse_search(&body)?;
        if songs.is_empty() {
            return Err(SourceError::NotFound);
        }
        Ok(songs)
    }

    /// `song.getDetails` fallback for hits without `encrypted_media_url`.
    fn details_media_url(&self, song_id: &str) -> Result<String, SourceError> {
        let params = api_params("song.getDetails", &[("pids", song_id.to_string())]);
        let body = self.http.get_json(API_URL, &params, &[], 2)?;
        parse_song_details(&body)
            .and_then(|song| song.encrypted_media_url)
            .filter(|url| !url.is_empty())
            .ok_or(SourceError::NotFound)
    }
}

fn api_params(call: &str, extra: &[(&'static str, String)]) -> Vec<(&'static str, String)> {
    let mut params: Vec<(&'static str, String)> = vec![
        ("__call", call.to_string()),
        ("_format", "json".to_string()),
        ("_marker", "0".to_string()),
        ("api_version", "4".to_string()),
        ("ctx", "web6dot0".to_string()),
    ];
    params.extend(extra.iter().cloned());
    params
}

/// One parsed search hit.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct SongCandidate {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub album: Option<String>,
    pub duration_ms: Option<i64>,
    pub image: Option<String>,
    pub supports_320: bool,
    pub encrypted_media_url: Option<String>,
    pub genre: Option<String>,
}

/// Parses a `search.getResults` body into candidates.
pub(crate) fn parse_search(body: &Value) -> Result<Vec<SongCandidate>, SourceError> {
    let results = body
        .get("results")
        .and_then(Value::as_array)
        .ok_or_else(|| SourceError::InvalidResponse("search results missing".into()))?;
    Ok(results.iter().filter_map(parse_song).collect())
}

/// Parses a `song.getDetails` body and returns its first song.
pub(crate) fn parse_song_details(body: &Value) -> Option<SongCandidate> {
    body.get("songs")
        .and_then(Value::as_array)
        .and_then(|songs| songs.first())
        .and_then(parse_song)
}

fn parse_song(song: &Value) -> Option<SongCandidate> {
    let id = song.get("id").and_then(Value::as_str)?.trim();
    if id.is_empty() {
        return None;
    }
    let title = text_field(song, "title").unwrap_or_default();
    if title.trim().is_empty() {
        return None;
    }
    let more = song.get("more_info");
    let artist = artist_from(more, song);
    let album = more
        .and_then(|info| info.get("album"))
        .and_then(Value::as_str)
        .filter(|album| !album.trim().is_empty())
        .map(decode_entities);
    let duration_ms = more
        .and_then(|info| info.get("duration"))
        .and_then(Value::as_str)
        .and_then(|value| value.trim().parse::<i64>().ok())
        .map(|seconds| seconds * 1000);
    let image = song.get("image").and_then(Value::as_str).map(upgrade_image);
    let supports_320 = more
        .and_then(|info| info.get("320kbps"))
        .and_then(Value::as_str)
        .is_some_and(|flag| flag.eq_ignore_ascii_case("true"));
    let encrypted_media_url = more
        .and_then(|info| info.get("encrypted_media_url"))
        .and_then(Value::as_str)
        .filter(|url| !url.trim().is_empty())
        .map(str::to_string);
    let genre = song
        .get("language")
        .and_then(Value::as_str)
        .or_else(|| more.and_then(|info| info.get("language")).and_then(Value::as_str))
        .map(str::trim)
        .filter(|language| !language.is_empty())
        .map(str::to_string);
    Some(SongCandidate {
        id: id.to_string(),
        title: decode_entities(&title),
        artist,
        album,
        duration_ms,
        image,
        supports_320,
        encrypted_media_url,
        genre,
    })
}

fn text_field(value: &Value, key: &str) -> Option<String> {
    value.get(key).and_then(Value::as_str).map(str::to_string)
}

/// Artist from `artistMap.primary_artists`, legacy fields, or subtitle.
fn artist_from(more: Option<&Value>, song: &Value) -> String {
    if let Some(info) = more {
        // Current JioSaavn responses expose credited artists here.
        for key in ["primary_artists", "singers"] {
            if let Some(value) = info.get(key).and_then(Value::as_str) {
                let trimmed = value.trim();
                if !trimmed.is_empty() {
                    return decode_entities(trimmed);
                }
            }
        }
        if let Some(names) = info
            .get("artistMap")
            .and_then(|map| map.get("primary_artists"))
            .and_then(Value::as_array)
        {
            let joined: Vec<String> = names
                .iter()
                .filter_map(|artist| artist.get("name").and_then(Value::as_str))
                .map(str::trim)
                .filter(|name| !name.is_empty())
                .map(decode_entities)
                .collect();
            if !joined.is_empty() {
                return joined.join(", ");
            }
        }
        if let Some(names) = info.get("artists").and_then(Value::as_array) {
            let joined: Vec<String> = names
                .iter()
                .filter(|artist| {
                    matches!(
                        artist.get("role").and_then(Value::as_str),
                        Some("primary_artists" | "singer" | "singer(s)" | "music")
                    )
                })
                .filter_map(|artist| artist.get("name").and_then(Value::as_str))
                .map(str::trim)
                .filter(|name| !name.is_empty())
                .map(decode_entities)
                .collect();
            if !joined.is_empty() {
                return joined.join(", ");
            }
        }
    }
    if let Some(subtitle) = song.get("subtitle").and_then(Value::as_str) {
        // Live search responses use "Artist - Album" while some older/detail
        // responses use "Album - Artist". Use the known album name to decide.
        if let Some((left, right)) = subtitle.split_once(" - ") {
            let album = more
                .and_then(|info| info.get("album"))
                .and_then(Value::as_str)
                .map(|value| decode_entities(value.trim()))
                .unwrap_or_default();
            let left = decode_entities(left.trim());
            let right = decode_entities(right.trim());
            // Live responses are "Artist - Album"; a few detail payloads use
            // "Album - Artist". Default to the left side and flip only when
            // the left side matches the known album name.
            let chosen = if !album.is_empty() && left == album && right != album {
                right
            } else {
                left
            };
            if !chosen.is_empty() {
                return chosen;
            }
        }
    }
    String::new()
}

/// Upgrades a JioSaavn artwork URL to 500×500 over HTTPS.
fn upgrade_image(image: &str) -> String {
    image
        .replacen("150x150", "500x500", 1)
        .replacen("50x50", "500x500", 1)
        .replacen("http://", "https://", 1)
}

/// Decrypts `more_info.encrypted_media_url` (DES-ECB, key `38346591`).
///
/// The base64 payload is a whole number of 8-byte blocks; the plaintext is
/// zero/unpadded ASCII, so trailing NULs and whitespace are trimmed.
pub(crate) fn decrypt_media_url(encrypted: &str) -> Result<String, SourceError> {
    let data = BASE64
        .decode(encrypted.trim())
        .map_err(|_| SourceError::InvalidResponse("media URL is not base64".into()))?;
    if data.is_empty() || data.len() % 8 != 0 {
        return Err(SourceError::InvalidResponse("media URL block size".into()));
    }
    let cipher = Des::new_from_slice(MEDIA_KEY)
        .map_err(|_| SourceError::Unavailable("DES key rejected".into()))?;
    let mut buffer = data;
    for block in buffer.chunks_exact_mut(8) {
        cipher.decrypt_block(GenericArray::from_mut_slice(block));
    }
    let text = String::from_utf8_lossy(&buffer);
    Ok(text.trim_end_matches(&['\0', ' ', '\n', '\r'][..]).to_string())
}

/// Builds the tier chain for a decrypted media URL.
///
/// The 320 kbps tier is offered only when upstream flags the track as
/// 320-capable *and* the caller prefers 320; everything else caps at 160.
pub(crate) fn quality_links(decrypted: &str, supports_320: bool, prefer_320: bool) -> Vec<QualityLink> {
    let allow_320 = supports_320 && prefer_320;
    TIERS
        .iter()
        .filter(|(id, _)| *id != "_320" || allow_320)
        .map(|(id, kbps)| QualityLink {
            bitrate_kbps: *kbps,
            url: decrypted.replacen("_96", id, 1),
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Produced offline with the upstream key: the plaintext
    /// `https://aac.saavncdn.com/000/abcdEFGH1234_96.mp4`.
    const ENCRYPTED: &str = "ID2ieOjCrwfgWvL5sXl4B1ImC5QfbsDyXtO9QwbkAG9fEiutJA1D3fw7/rakEhmL";
    const PLAINTEXT: &str = "https://aac.saavncdn.com/000/abcdEFGH1234_96.mp4";

    const SEARCH_FIXTURE: &str = r#"{
      "total": 2,
      "start": 1,
      "results": [
        {
          "id": "abc123",
          "title": "Tum Hi Ho &amp; More",
          "subtitle": "Aashiqui 2 - Arijit Singh",
          "image": "http://c.saavncdn.com/000/cover-150x150.jpg",
          "language": "hindi",
          "more_info": {
            "album": "Aashiqui 2",
            "primary_artists": "Arijit Singh",
            "singers": "Arijit Singh, Mithoon",
            "duration": "261",
            "320kbps": "true",
            "encrypted_media_url": "ID2ieOjCrwfgWvL5sXl4B1ImC5QfbsDyXtO9QwbkAG9fEiutJA1D3fw7/rakEhmL"
          }
        },
        {
          "id": "def456",
          "title": "Sun Raha Hai",
          "subtitle": "Aashiqui 2 - Shreya Ghoshal",
          "image": "https://c.saavncdn.com/111/cover-50x50.jpg",
          "more_info": {
            "album": "Aashiqui 2",
            "singers": "Shreya Ghoshal",
            "duration": "291",
            "320kbps": "false"
          }
        }
      ]
    }"#;

    const DETAILS_FIXTURE: &str = r#"{
      "songs": [
        {
          "id": "ghi789",
          "title": "Kesariya",
          "more_info": {
            "album": "Brahmastra",
            "primary_artists": "Arijit Singh",
            "duration": "268",
            "320kbps": "true",
            "encrypted_media_url": "ID2ieOjCrwfgWvL5sXl4B1ImC5QfbsDyXtO9QwbkAG9fEiutJA1D3fw7/rakEhmL"
          }
        }
      ]
    }"#;

    #[test]
    fn decrypts_known_vector() {
        assert_eq!(decrypt_media_url(ENCRYPTED).unwrap(), PLAINTEXT);
    }

    #[test]
    fn rejects_non_block_payload() {
        let bad = BASE64.encode(b"123456789");
        assert!(matches!(
            decrypt_media_url(&bad),
            Err(SourceError::InvalidResponse(_))
        ));
        assert!(decrypt_media_url("!!!not base64!!!").is_err());
    }

    #[test]
    fn parser_reads_search_hits() {
        let body: Value = serde_json::from_str(SEARCH_FIXTURE).unwrap();
        let songs = parse_search(&body).unwrap();
        assert_eq!(songs.len(), 2);
        let first = &songs[0];
        assert_eq!(first.id, "abc123");
        assert_eq!(first.title, "Tum Hi Ho & More");
        assert_eq!(first.artist, "Arijit Singh");
        assert_eq!(first.album.as_deref(), Some("Aashiqui 2"));
        assert_eq!(first.duration_ms, Some(261_000));
        assert_eq!(first.image.as_deref(), Some("https://c.saavncdn.com/000/cover-500x500.jpg"));
        assert!(first.supports_320);
        assert!(first.encrypted_media_url.is_some());
        assert_eq!(first.genre.as_deref(), Some("hindi"));
        assert_eq!(songs[1].genre, None);
        assert!(!songs[1].supports_320);
        assert_eq!(songs[1].encrypted_media_url, None);
        assert_eq!(songs[1].image.as_deref(), Some("https://c.saavncdn.com/111/cover-500x500.jpg"));
    }

    #[test]
    fn parser_reads_song_details() {
        let body: Value = serde_json::from_str(DETAILS_FIXTURE).unwrap();
        let song = parse_song_details(&body).unwrap();
        assert_eq!(song.id, "ghi789");
        assert_eq!(song.title, "Kesariya");
        assert_eq!(song.artist, "Arijit Singh");
        assert!(song.supports_320);
    }

    #[test]
    fn falls_back_to_subtitle_artist() {
        // JioSaavn subtitles are "Artist - Album"; the left side is the artist.
        let body: Value = serde_json::from_str(
            r#"{"results":[{"id":"x","title":"Song","subtitle":"Some Artist - Album","more_info":{}}]}"#,
        )
        .unwrap();
        let songs = parse_search(&body).unwrap();
        assert_eq!(songs[0].artist, "Some Artist");
    }

    #[test]
    fn flips_album_artist_subtitle_using_known_album() {
        let body: Value = serde_json::from_str(
            r#"{"results":[{"id":"x","title":"Song","subtitle":"Aashiqui 2 - Arijit Singh","more_info":{"album":"Aashiqui 2"}}]}"#,
        )
        .unwrap();
        let songs = parse_search(&body).unwrap();
        assert_eq!(songs[0].artist, "Arijit Singh");
    }

    #[test]
    fn prefers_artist_map_over_subtitle() {
        let body: Value = serde_json::from_str(
            r#"{"results":[{"id":"x","title":"Song","subtitle":"Album - Wrong","more_info":{"artistMap":{"primary_artists":[{"name":"Ed Sheeran"}]}}}]}"#,
        )
        .unwrap();
        let songs = parse_search(&body).unwrap();
        assert_eq!(songs[0].artist, "Ed Sheeran");
    }

    #[test]
    fn tier_chain_caps_at_160_without_320() {
        let capped = quality_links(PLAINTEXT, true, false);
        assert_eq!(capped.iter().map(|l| l.bitrate_kbps).collect::<Vec<_>>(), vec![12, 48, 96, 160]);

        let flagged = quality_links(PLAINTEXT, false, true);
        assert_eq!(flagged.len(), 4, "flag off must not expose 320");

        let full = quality_links(PLAINTEXT, true, true);
        assert_eq!(full.len(), 5);
        let best = pick_highest_quality(&full).unwrap();
        assert_eq!(best.bitrate_kbps, 320);
        assert_eq!(best.url, "https://aac.saavncdn.com/000/abcdEFGH1234_320.mp4");
        assert_eq!(full[0].url, "https://aac.saavncdn.com/000/abcdEFGH1234_12.mp4");
    }

    #[test]
    fn empty_title_is_not_found() {
        let client = SaavnClient::with_http(SourceHttp::default_client().unwrap());
        assert_eq!(
            client.resolve_by_metadata("  ", "x", None, true),
            Err(SourceError::NotFound)
        );
    }
}
