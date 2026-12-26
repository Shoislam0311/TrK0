//! JioSaavn source: search, catalog resolution, and radio recommendations.
//!
//! Port of `reference/echo-saavn-320` (MIT): the same public `api.php`
//! endpoints, the same DES-ECB media-URL decryption, and the same quality tier
//! chain. No API key, no account, no proxy.
//!
//! Search results alone for international catalog music are mostly covers and
//! instrumentals, so resolution and recommendations also walk the official
//! catalog: artist profiles, their "Let's Play" playlists, top songs, albums,
//! album recommendations, and per-language trending charts. Every track
//! returned by [`SaavnClient::related_tracks`] is a JioSaavn catalog track and
//! resolves by id on the next playback request.
//!
//! The client is stateless. Match and URL caching lives in the engine layer.

use std::collections::{HashMap, HashSet, VecDeque};

use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine as _;
use des::cipher::generic_array::GenericArray;
use des::cipher::{BlockDecrypt, KeyInit};
use des::Des;
use serde_json::Value;

use crate::http::SourceHttp;
use crate::{
    content_words, decode_entities, pick_highest_quality, score_candidate, shared_words, words,
    QualityLink, ResolvedSource, SourceError,
};

/// Public JioSaavn web API endpoint.
const API_URL: &str = "https://www.jiosaavn.com/api.php";
/// DES-ECB key shared by every JioSaavn client (upstream constant, not a secret).
const MEDIA_KEY: &[u8; 8] = b"38346591";
/// Minimum metadata score accepted as "the same track" from search.
const MIN_SCORE: i32 = 15;
/// Minimum score for a match found inside an artist's own catalog.
const CATALOG_MIN_SCORE: i32 = 55;
/// Search page size; upstream accepts up to ~20.
const SEARCH_LIMIT: usize = 20;
/// Maximum recommendations returned by one call.
const MAX_RELATED: usize = 30;

/// Quality tiers of the JioSaavn download-URL chain.
const TIERS: [(&str, u32); 5] =
    [("_12", 12), ("_48", 48), ("_96", 96), ("_160", 160), ("_320", 320)];

/// Words that mark a different recording when absent from the requested title.
const VARIANT_MARKERS: &[&str] = &[
    "karaoke",
    "instrumental",
    "cover",
    "tribute",
    "remix",
    "mashup",
    "medley",
    "slowed",
    "nightcore",
    "sped",
    "8d",
    "lullaby",
    "piano",
    "music box",
    "reverb",
    "ringtone",
    "originally",
    "performed",
];

/// Stateless JioSaavn client.
#[derive(Clone)]
pub struct SaavnClient {
    http: SourceHttp,
}

impl SaavnClient {
    /// Builds a client with the default 6 s request timeout.
    pub fn new() -> Result<Self, SourceError> {
        Ok(Self {
            http: SourceHttp::default_client()?,
        })
    }

    /// Builds a client on a caller-supplied HTTP client (tests, custom timeouts).
    pub fn with_http(http: SourceHttp) -> Self {
        Self { http }
    }

    /// Finds the best matching track and returns its highest usable quality.
    ///
    /// `prefer_320` gates the 320 kbps tier: it is offered only when the
    /// upstream flags the track as 320-capable and the user asked for it.
    /// When the public search is polluted by covers/instrumentals, the
    /// artist's official catalog (top songs, Let's Play playlist, albums) is
    /// searched next.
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
        let mut best: Option<(i32, SongCandidate)> = None;
        match self.search(&query) {
            Ok(candidates) => {
                best = candidates
                    .into_iter()
                    .filter(|candidate| !is_variant_title(&candidate.title, title))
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
                    .max_by_key(|(score, _)| *score);
            }
            // A network failure is not a "no match"; do not start the
            // multi-request artist catalog crawl while the API is unreachable.
            Err(SourceError::Unavailable(reason)) => {
                return Err(SourceError::Unavailable(reason));
            }
            Err(_) => {}
        }

        let candidate = match best {
            Some((_, candidate)) => candidate,
            None => self
                .find_in_artist_catalog(title, artist, duration_ms)
                .ok_or(SourceError::NotFound)?,
        };
        self.resolve_candidate(&candidate, prefer_320)
    }

    /// Resolves a JioSaavn song id directly (exact match, no metadata search).
    pub fn resolve_by_id(
        &self,
        song_id: &str,
        prefer_320: bool,
    ) -> Result<ResolvedSource, SourceError> {
        let song_id = song_id.trim();
        if song_id.is_empty()
            || song_id.len() > 64
            || !song_id
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
        {
            return Err(SourceError::NotFound);
        }
        let song = self.song_details(song_id)?.ok_or(SourceError::NotFound)?;
        self.resolve_candidate(&song, prefer_320)
    }

    /// Finds tracks to follow the seed track in the queue: album mates, more
    /// songs by the same artist, similar artists, recommended albums, and the
    /// language's trending chart. Mirrors how Spotify/YouTube Music build a
    /// radio: familiarity first, then discovery, mixed so one artist never
    /// dominates the queue.
    pub fn related_tracks(
        &self,
        track_id: &str,
        title: &str,
        artist: &str,
        language: Option<&str>,
        limit: usize,
    ) -> Result<Vec<SaavnTrack>, SourceError> {
        let limit = limit.clamp(1, MAX_RELATED);
        let title = title.trim();
        let primary_artist = primary_artist_name(artist);
        if title.is_empty() && primary_artist.is_empty() && !is_saavn_song_id(track_id) {
            return Err(SourceError::NotFound);
        }

        // 1. Resolve the seed in the JioSaavn catalog (exact id, search, or
        //    the artist's own catalog).
        let (seed, mut profile) =
            self.resolve_seed_and_profile(track_id, title, artist, None, true);
        let seed_artist = if primary_artist.is_empty() {
            artist.trim().to_string()
        } else {
            primary_artist.clone()
        };
        let seed_artist_words = words(&seed_artist);

        // 2. Load the artist profile: top songs, Let's Play playlist, albums,
        //    similar artists. The requested artist wins over the seed's first
        //    credited artist (which is often the music director for film songs).
        if profile.is_none() {
            for name in artist_lookup_names(artist) {
                if let Some(artist_id) = self.find_artist_id(&name) {
                    if let Some(found) = self.artist_profile(&artist_id) {
                        profile = Some(found);
                        break;
                    }
                }
            }
        }
        if profile.is_none() {
            if let Some(seed) = &seed {
                for artist_id in seed.artist_ids.iter().take(2) {
                    if let Some(found) = self.artist_profile(artist_id) {
                        profile = Some(found);
                        break;
                    }
                }
            }
        }

        let seed_language = seed
            .as_ref()
            .and_then(|song| song.genre.clone())
            .or_else(|| {
                language
                    .map(str::trim)
                    .filter(|value| !value.is_empty())
                    .map(str::to_string)
            })
            .or_else(|| profile.as_ref().and_then(|p| p.language.clone()));

        let seed_title = seed
            .as_ref()
            .map(|song| song.title.clone())
            .filter(|value| !value.trim().is_empty())
            .unwrap_or_else(|| title.to_string());
        let variant_reference = if title.is_empty() {
            seed_title.as_str()
        } else {
            title
        };
        let mut seed_title_keys = vec![title_key(&seed_title)];
        if !title.is_empty() {
            seed_title_keys.push(title_key(title));
        }

        let mut fresh: Vec<Scored> = Vec::new();
        let mut explore: Vec<Scored> = Vec::new();

        // 3a. Album mates (same album, official).
        if let Some(album_id) = seed.as_ref().and_then(|song| song.album_id.clone()) {
            if let Ok(tracks) = self.album_tracks(&album_id) {
                fresh.extend(score_pool(
                    tracks,
                    70,
                    variant_reference,
                    &seed_artist_words,
                    seed_language.as_deref(),
                ));
            }
        }

        // 3b. Same artist: top songs, then the dedicated Let's Play playlist.
        if let Some(profile) = profile.as_ref() {
            let mut artist_tracks = profile.top_songs.clone();
            if artist_tracks.len() < 12 {
                for playlist_id in profile.playlist_ids.iter().take(2) {
                    if let Ok(tracks) = self.playlist_tracks(playlist_id) {
                        artist_tracks.extend(tracks);
                    }
                    if artist_tracks.len() >= 20 {
                        break;
                    }
                }
            }
            fresh.extend(score_pool(
                artist_tracks,
                60,
                variant_reference,
                &seed_artist_words,
                seed_language.as_deref(),
            ));
        }

        // 3c. Similar artists: their top songs, or their Let's Play playlist
        //     when the profile has no top songs.
        if let Some(profile) = profile.as_ref() {
            let similar_target = if limit > 12 { 2 } else { 1 };
            let mut similar_loaded = 0;
            let mut similar_tracks = Vec::new();
            for similar in profile.similar.iter() {
                if similar_loaded >= similar_target || similar_tracks.len() >= limit * 2 {
                    break;
                }
                let Some(similar_profile) = self.artist_profile(&similar.id) else {
                    continue;
                };
                similar_loaded += 1;
                if !similar_profile.top_songs.is_empty() {
                    similar_tracks.extend(similar_profile.top_songs.into_iter().take(12));
                } else if let Some(playlist_id) = similar_profile.playlist_ids.first() {
                    if let Ok(tracks) = self.playlist_tracks(playlist_id) {
                        similar_tracks.extend(tracks.into_iter().take(12));
                    }
                }
            }
            explore.extend(score_pool(
                similar_tracks,
                45,
                variant_reference,
                &seed_artist_words,
                seed_language.as_deref(),
            ));
        }

        // 3d. Album recommendations when the queue still lacks discovery.
        if fresh.len() + explore.len() < limit * 2 {
            if let Some(album_id) = seed.as_ref().and_then(|song| song.album_id.clone()) {
                if let Ok(albums) = self.album_reco(&album_id) {
                    for album in albums.iter().take(2) {
                        if let Ok(tracks) = self.album_tracks(&album.id) {
                            explore.extend(score_pool(
                                tracks.into_iter().take(8).collect(),
                                30,
                                variant_reference,
                                &seed_artist_words,
                                seed_language.as_deref(),
                            ));
                        }
                    }
                }
            }
        }

        // 3e. Trending chart for the language as the last catalog fallback,
        //     only once the seed matched something in the catalog (never
        //     return random chart songs for an unknown track).
        if (fresh.len() > 0 || explore.len() > 0) && fresh.len() + explore.len() < limit {
            if let Some(language) = seed_language.as_deref() {
                if let Ok(tracks) = self.trending(language) {
                    explore.extend(score_pool(
                        tracks,
                        18,
                        variant_reference,
                        &seed_artist_words,
                        seed_language.as_deref(),
                    ));
                }
            }
        }

        let seed_id = seed.as_ref().map(|song| song.id.clone());
        let picked = pick_recommendations(
            &seed_title_keys,
            seed_id.as_deref(),
            fresh,
            explore,
            limit,
        );
        if picked.is_empty() {
            return Err(SourceError::NotFound);
        }
        Ok(picked)
    }

    /// Resolves a parsed song to its best tier.
    fn resolve_candidate(
        &self,
        song: &SongCandidate,
        prefer_320: bool,
    ) -> Result<ResolvedSource, SourceError> {
        let encrypted = match song.encrypted_media_url.clone() {
            Some(encrypted) if !encrypted.is_empty() => encrypted,
            _ => self.details_media_url(&song.id)?,
        };
        let decrypted = decrypt_media_url(&encrypted)?;
        let links = quality_links(&decrypted, song.supports_320, prefer_320);
        let chosen = pick_highest_quality(&links).ok_or(SourceError::NotFound)?;
        Ok(ResolvedSource {
            url: chosen.url.clone(),
            provider: "jiosaavn".to_string(),
            codec: "aac".to_string(),
            bitrate_kbps: Some(chosen.bitrate_kbps),
            genre: song.genre.clone(),
        })
    }

    /// Finds the seed track (by JioSaavn id, search, or the artist's official
    /// catalog) and returns the artist profile when loading the catalog
    /// already fetched it, so recommendation building does not fetch it twice.
    fn resolve_seed_and_profile(
        &self,
        track_id: &str,
        title: &str,
        artist: &str,
        duration_ms: Option<i64>,
        allow_search: bool,
    ) -> (Option<SongCandidate>, Option<ArtistProfile>) {
        if is_saavn_song_id(track_id) {
            if let Ok(Some(song)) = self.song_details(track_id) {
                if !song.title.trim().is_empty() {
                    return (Some(song), None);
                }
            }
        }
        if allow_search && !title.is_empty() {
            let query = if artist.is_empty() {
                title.to_string()
            } else {
                format!("{title} {artist}")
            };
            if let Ok(candidates) = self.search(&query) {
                if let Some((_, song)) = candidates
                    .into_iter()
                    .filter(|candidate| !is_variant_title(&candidate.title, title))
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
                {
                    return (Some(song), None);
                }
            }
        }
        if title.is_empty() {
            return (None, None);
        }
        for name in artist_lookup_names(artist) {
            let Some(artist_id) = self.find_artist_id(&name) else {
                continue;
            };
            let Some(profile) = self.artist_profile(&artist_id) else {
                continue;
            };
            if let Some(song) = self.best_from_profile(&profile, title, artist, duration_ms) {
                return (Some(song), Some(profile));
            }
        }
        (None, None)
    }

    /// Looks for `title` by `artist` inside the artist's official catalog.
    fn find_in_artist_catalog(
        &self,
        title: &str,
        artist: &str,
        duration_ms: Option<i64>,
    ) -> Option<SongCandidate> {
        self.resolve_seed_and_profile("", title, artist, duration_ms, false)
            .0
    }

    /// Best match from an artist profile: top songs, Let's Play playlists, then
    /// albums/singles.
    fn best_from_profile(
        &self,
        profile: &ArtistProfile,
        title: &str,
        artist: &str,
        duration_ms: Option<i64>,
    ) -> Option<SongCandidate> {
        if let Some(song) = best_catalog_match(&profile.top_songs, title, artist, duration_ms) {
            return Some(song);
        }
        for playlist_id in profile.playlist_ids.iter().take(2) {
            if let Ok(tracks) = self.playlist_tracks(playlist_id) {
                if let Some(song) = best_catalog_match(&tracks, title, artist, duration_ms) {
                    return Some(song);
                }
            }
        }
        for album_id in profile
            .album_ids
            .iter()
            .chain(profile.single_ids.iter())
            .take(3)
        {
            if let Ok(tracks) = self.album_tracks(album_id) {
                if let Some(song) = best_catalog_match(&tracks, title, artist, duration_ms) {
                    return Some(song);
                }
            }
        }
        None
    }

    /// Resolves an artist name to a JioSaavn artist id (exact match preferred).
    fn find_artist_id(&self, artist: &str) -> Option<String> {
        let query = artist.trim();
        if query.len() < 2 {
            return None;
        }
        let body = self
            .call(
                "search.getArtistResults",
                &[
                    ("q", query.to_string()),
                    ("p", "1".to_string()),
                    ("n", "5".to_string()),
                ],
            )
            .ok()?;
        let wanted = normalize_name(query);
        let results = parse_artist_search(&body);
        results
            .iter()
            .find(|entry| normalize_name(&entry.name) == wanted)
            .or_else(|| {
                results.iter().find(|entry| {
                    let name = normalize_name(&entry.name);
                    wanted.len() >= 3 && (name.contains(&wanted) || wanted.contains(&name))
                })
            })
            .map(|entry| entry.id.clone())
    }

    /// Loads an artist page (top songs, playlists, albums, similar artists).
    fn artist_profile(&self, artist_id: &str) -> Option<ArtistProfile> {
        let artist_id = artist_id.trim();
        if artist_id.is_empty() || artist_id.len() > 32 {
            return None;
        }
        let body = self
            .call(
                "artist.getArtistPageDetails",
                &[("artistId", artist_id.to_string())],
            )
            .ok()?;
        parse_artist_profile(&body)
    }

    fn playlist_tracks(&self, playlist_id: &str) -> Result<Vec<SongCandidate>, SourceError> {
        let body = self.call("playlist.getDetails", &[("listid", playlist_id.to_string())])?;
        Ok(parse_song_list(body.get("list")))
    }

    fn album_tracks(&self, album_id: &str) -> Result<Vec<SongCandidate>, SourceError> {
        let body = self.call("content.getAlbumDetails", &[("albumid", album_id.to_string())])?;
        Ok(parse_song_list(body.get("list")))
    }

    fn album_reco(&self, album_id: &str) -> Result<Vec<AlbumRef>, SourceError> {
        let body = self.call("reco.getAlbumReco", &[("albumid", album_id.to_string())])?;
        Ok(parse_album_refs(&body))
    }

    fn trending(&self, language: &str) -> Result<Vec<SongCandidate>, SourceError> {
        let language = language.trim();
        if language.is_empty() {
            return Err(SourceError::NotFound);
        }
        let body = self.call(
            "content.getTrending",
            &[
                ("entity_type", "song".to_string()),
                ("entity_language", language.to_string()),
            ],
        )?;
        let tracks = parse_song_list(Some(&body));
        if tracks.is_empty() {
            return Err(SourceError::NotFound);
        }
        Ok(tracks)
    }

    /// `song.getDetails` for a single id.
    fn song_details(&self, song_id: &str) -> Result<Option<SongCandidate>, SourceError> {
        let body = self.call("song.getDetails", &[("pids", song_id.to_string())])?;
        Ok(parse_song_details(&body))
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
        self.song_details(song_id)?
            .and_then(|song| song.encrypted_media_url)
            .filter(|url| !url.is_empty())
            .ok_or(SourceError::NotFound)
    }

    fn call(
        &self,
        name: &str,
        extra: &[(&'static str, String)],
    ) -> Result<Value, SourceError> {
        let params = api_params(name, extra);
        self.http.get_json(API_URL, &params, &[], 2)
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

/// One recommended track from the JioSaavn catalog.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SaavnTrack {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub album: Option<String>,
    pub duration_ms: Option<i64>,
    pub thumbnail_url: Option<String>,
    pub genre: Option<String>,
    pub score: i32,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct ArtistRef {
    id: String,
    name: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct AlbumRef {
    id: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct ArtistProfile {
    language: Option<String>,
    top_songs: Vec<SongCandidate>,
    album_ids: Vec<String>,
    single_ids: Vec<String>,
    playlist_ids: Vec<String>,
    similar: Vec<ArtistRef>,
}

/// Languages JioSaavn tags tracks with (also used to decide whether a seed
/// "genre" value can be treated as a language).
const KNOWN_LANGUAGES: &[&str] = &[
    "hindi", "english", "punjabi", "tamil", "telugu", "bengali", "marathi",
    "gujarati", "kannada", "malayalam", "odia", "oriya", "assamese", "urdu",
    "bhojpuri", "rajasthani", "haryanvi", "kashmiri", "sindhi", "sanskrit",
    "nepali", "spanish", "portuguese", "french", "german", "japanese",
    "korean", "chinese", "arabic", "russian", "italian", "indian",
];

fn is_language_token(value: &str) -> bool {
    let value = value.trim().to_ascii_lowercase();
    !value.is_empty() && KNOWN_LANGUAGES.contains(&value.as_str())
}

fn primary_artist_name(artist: &str) -> String {
    artist
        .split([',', ';'])
        .map(str::trim)
        .find(|part| !part.is_empty())
        .unwrap_or("")
        .to_string()
}

/// Names to try when looking up an artist: the primary credit, then the full
/// credit string if it differs.
fn artist_lookup_names(artist: &str) -> Vec<String> {
    let primary = primary_artist_name(artist);
    let full = artist.trim();
    let mut names = Vec::new();
    if !primary.is_empty() {
        names.push(primary);
    }
    if !full.is_empty()
        && full.len() <= 80
        && names.first().map(String::as_str) != Some(full)
        && names.len() < 2
    {
        names.push(full.to_string());
    }
    names
}

fn normalize_name(text: &str) -> String {
    words(text).join(" ")
}

/// One parsed JioSaavn song entry (search, details, playlist, album, chart).
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct SongCandidate {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub album: Option<String>,
    pub album_id: Option<String>,
    pub duration_ms: Option<i64>,
    pub image: Option<String>,
    pub supports_320: bool,
    pub encrypted_media_url: Option<String>,
    pub genre: Option<String>,
    pub artist_ids: Vec<String>,
}

/// Parses a `search.getResults` body into candidates.
pub(crate) fn parse_search(body: &Value) -> Result<Vec<SongCandidate>, SourceError> {
    let results = body
        .get("results")
        .and_then(Value::as_array)
        .ok_or_else(|| SourceError::InvalidResponse("search results missing".into()))?;
    Ok(parse_song_list(Some(body.get("results").unwrap_or(&Value::Null))))
        .map(|songs| {
            let _ = results;
            songs
        })
}

/// Parses a `song.getDetails` body and returns its first song.
pub(crate) fn parse_song_details(body: &Value) -> Option<SongCandidate> {
    body.get("songs")
        .and_then(Value::as_array)
        .and_then(|songs| songs.first())
        .and_then(parse_song)
}

fn parse_song_list(value: Option<&Value>) -> Vec<SongCandidate> {
    value
        .and_then(Value::as_array)
        .map(|items| items.iter().filter_map(parse_song).collect())
        .unwrap_or_default()
}

fn parse_artist_search(body: &Value) -> Vec<ArtistRef> {
    body.get("results")
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(|item| {
                    let id = item.get("id").and_then(id_string)?;
                    let name = item.get("name").and_then(Value::as_str)?.trim();
                    if name.is_empty() {
                        return None;
                    }
                    Some(ArtistRef {
                        id,
                        name: decode_entities(name),
                    })
                })
                .collect()
        })
        .unwrap_or_default()
}

fn parse_album_refs(body: &Value) -> Vec<AlbumRef> {
    body.as_array()
        .map(|items| {
            items
                .iter()
                .filter_map(|item| {
                    item.get("id").and_then(id_string).map(|id| AlbumRef { id })
                })
                .take(16)
                .collect()
        })
        .unwrap_or_default()
}

fn parse_artist_profile(body: &Value) -> Option<ArtistProfile> {
    let id = body
        .get("artistId")
        .and_then(id_string)
        .or_else(|| body.get("id").and_then(id_string))?;
    let language = body
        .get("dominantLanguage")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty() && !value.eq_ignore_ascii_case("unknown"))
        .map(str::to_string);
    let top_songs = parse_song_list(body.get("topSongs"));
    let playlist_ids = collect_ids(body.get("dedicated_artist_playlist"), 2);
    let album_ids = collect_ids(body.get("topAlbums"), 2);
    let single_ids = collect_ids(body.get("singles"), 2);

    let mut similar = Vec::new();
    let mut seen = HashSet::new();
    if let Some(items) = body.get("similarArtists").and_then(Value::as_array) {
        for item in items {
            push_artist_ref(item, &id, &mut seen, &mut similar);
            let nested = match item.get("similar") {
                Some(Value::String(raw)) => serde_json::from_str::<Value>(raw).ok(),
                Some(other) => Some(other.clone()),
                None => None,
            };
            if let Some(Value::Array(entries)) = nested {
                for entry in &entries {
                    push_artist_ref(entry, &id, &mut seen, &mut similar);
                    if similar.len() >= 6 {
                        break;
                    }
                }
            }
            if similar.len() >= 6 {
                break;
            }
        }
    }

    Some(ArtistProfile {
        language,
        top_songs,
        album_ids,
        single_ids,
        playlist_ids,
        similar,
    })
}

fn push_artist_ref(
    value: &Value,
    self_id: &str,
    seen: &mut HashSet<String>,
    out: &mut Vec<ArtistRef>,
) {
    if out.len() >= 6 {
        return;
    }
    let Some(id) = value
        .get("id")
        .and_then(id_string)
        .or_else(|| value.get("_id").and_then(id_string))
    else {
        return;
    };
    if id == self_id || !seen.insert(id.clone()) {
        return;
    }
    let name = value
        .get("name")
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or_default();
    if name.is_empty() {
        return;
    }
    out.push(ArtistRef {
        id,
        name: decode_entities(name),
    });
}

fn collect_ids(value: Option<&Value>, limit: usize) -> Vec<String> {
    value
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(|item| item.get("id").and_then(id_string))
                .take(limit)
                .collect()
        })
        .unwrap_or_default()
}

fn parse_song(song: &Value) -> Option<SongCandidate> {
    let id = song.get("id").and_then(id_string)?;
    let id = id.trim();
    if id.is_empty() {
        return None;
    }
    let raw_title = text_field(song, "title").unwrap_or_default();
    let title = decode_entities(&raw_title);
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
    let album_id = more
        .and_then(|info| info.get("album_id"))
        .and_then(id_string);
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
    let artist_ids = more
        .and_then(|info| info.get("artistMap"))
        .and_then(|map| map.get("primary_artists"))
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(|artist| artist.get("id").and_then(id_string))
                .collect()
        })
        .unwrap_or_default();
    Some(SongCandidate {
        id: id.to_string(),
        title,
        artist,
        album,
        album_id,
        duration_ms,
        image,
        supports_320,
        encrypted_media_url,
        genre,
        artist_ids,
    })
}

fn id_string(value: &Value) -> Option<String> {
    match value {
        Value::String(text) => {
            let trimmed = text.trim();
            if trimmed.is_empty() {
                None
            } else {
                Some(trimmed.to_string())
            }
        }
        Value::Number(number) => Some(number.to_string()),
        _ => None,
    }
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
pub(crate) fn quality_links(
    decrypted: &str,
    supports_320: bool,
    prefer_320: bool,
) -> Vec<QualityLink> {
    let allow_320 = supports_320 && prefer_320;
    // Only rewrite a known tier suffix; never fabricate higher tiers for a
    // URL that does not carry one (e.g. an old `_12` link).
    let Some((prefix, suffix)) = split_tier_suffix(decrypted) else {
        return vec![QualityLink {
            bitrate_kbps: 0,
            url: decrypted.to_string(),
        }];
    };
    TIERS
        .iter()
        .filter(|(id, _)| *id != "_320" || allow_320)
        .map(|(id, kbps)| QualityLink {
            bitrate_kbps: *kbps,
            url: format!("{prefix}{id}{suffix}"),
        })
        .collect()
}

/// Splits `.../track_96.mp4` into (`.../track`, `.mp4`) when a known tier
/// marker is present.
fn split_tier_suffix(url: &str) -> Option<(&str, &str)> {
    for (id, _) in TIERS {
        if let Some(index) = url.rfind(id) {
            let after = index + id.len();
            return Some((&url[..index], &url[after..]));
        }
    }
    None
}

/// True when `value` has the shape of a JioSaavn song id (8 chars).
pub fn looks_like_song_id(value: &str) -> bool {
    is_saavn_song_id(value)
}

fn is_saavn_song_id(value: &str) -> bool {
    let value = value.trim();
    value.len() == 8
        && value
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

/// True when `candidate` adds a variant marker (cover, karaoke, remix, ...)
/// that the requested title does not have.
fn is_variant_title(candidate: &str, requested: &str) -> bool {
    let candidate_words = words(candidate);
    if candidate_words.is_empty() {
        return true;
    }
    let requested_words = words(requested);
    for marker in VARIANT_MARKERS {
        let marker_words: Vec<&str> = marker.split(' ').collect();
        let in_candidate = if marker_words.len() == 1 {
            candidate_words.iter().any(|word| word == marker_words[0])
        } else {
            format!(" {} ", candidate_words.join(" ")).contains(&format!(" {} ", marker))
        };
        if !in_candidate {
            continue;
        }
        let in_requested = if marker_words.len() == 1 {
            requested_words.iter().any(|word| word == marker_words[0])
        } else {
            format!(" {} ", requested_words.join(" ")).contains(&format!(" {} ", marker))
        };
        if !in_requested {
            return true;
        }
    }
    false
}

fn title_key(title: &str) -> String {
    let all = words(title);
    let core = content_words(&all);
    let chosen = if core.is_empty() { all } else { core };
    chosen.join(" ")
}

fn best_catalog_match(
    candidates: &[SongCandidate],
    title: &str,
    artist: &str,
    duration_ms: Option<i64>,
) -> Option<SongCandidate> {
    candidates
        .iter()
        .filter(|candidate| !is_variant_title(&candidate.title, title))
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
        .filter(|(score, _)| *score >= CATALOG_MIN_SCORE)
        .max_by_key(|(score, candidate)| (*score, candidate.supports_320))
        .map(|(_, candidate)| candidate.clone())
}

#[derive(Debug, Clone)]
struct Scored {
    track: SaavnTrack,
    weight: i32,
    artist_key: String,
}

fn score_pool(
    candidates: Vec<SongCandidate>,
    weight: i32,
    seed_title: &str,
    seed_artist_words: &[String],
    seed_language: Option<&str>,
) -> Vec<Scored> {
    candidates
        .iter()
        .filter_map(|candidate| {
            score_recommendation(candidate, weight, seed_title, seed_artist_words, seed_language)
        })
        .collect()
}

fn score_recommendation(
    candidate: &SongCandidate,
    weight: i32,
    seed_title: &str,
    seed_artist_words: &[String],
    seed_language: Option<&str>,
) -> Option<Scored> {
    let title = candidate.title.trim();
    let artist = candidate.artist.trim();
    if title.is_empty() || artist.is_empty() {
        return None;
    }
    if is_variant_title(title, seed_title) {
        return None;
    }
    if candidate
        .genre
        .as_deref()
        .is_some_and(|genre| genre.eq_ignore_ascii_case("instrumental"))
    {
        return None;
    }
    if let Some(ms) = candidate.duration_ms {
        if !(20_000..=20 * 60_000).contains(&ms) {
            return None;
        }
    }
    let mut score = weight;
    // JioSaavn's `genre` field is actually the track language. Only apply the
    // same-language radio filter when the seed language is a language token
    // (a YouTube/Audius genre like "Electronic" must not drop everything).
    if let Some(language) = seed_language.filter(|value| is_language_token(value)) {
        match candidate.genre.as_deref() {
            Some(value) if value.eq_ignore_ascii_case(language) => score += 12,
            // A different language is not the same radio; drop it.
            Some(_) => return None,
            None => {}
        }
    }
    if candidate.supports_320 {
        score += 4;
    }
    if shared_words(seed_artist_words, &words(artist)) > 0 {
        score += 8;
    }
    Some(Scored {
        track: SaavnTrack {
            id: candidate.id.clone(),
            title: title.to_string(),
            artist: artist.to_string(),
            album: candidate.album.clone(),
            duration_ms: candidate.duration_ms,
            thumbnail_url: candidate.image.clone(),
            genre: candidate.genre.clone(),
            score,
        },
        weight,
        artist_key: normalize_name(artist),
    })
}

fn pick_recommendations(
    seed_title_keys: &[String],
    seed_id: Option<&str>,
    fresh: Vec<Scored>,
    explore: Vec<Scored>,
    limit: usize,
) -> Vec<SaavnTrack> {
    let mut seen_ids = HashSet::new();
    if let Some(id) = seed_id.filter(|id| !id.is_empty()) {
        seen_ids.insert(id.to_string());
    }
    let mut seen_titles = HashSet::new();
    for key in seed_title_keys {
        if !key.is_empty() {
            seen_titles.insert(key.clone());
        }
    }

    let mut fresh: VecDeque<Scored> =
        interleave_by_artist(prepare_pool(fresh, &mut seen_ids, &mut seen_titles)).into();
    let mut explore: VecDeque<Scored> =
        interleave_by_artist(prepare_pool(explore, &mut seen_ids, &mut seen_titles)).into();

    let mut out = Vec::new();
    let mut last_artists: Vec<String> = Vec::new();
    while out.len() < limit {
        // Familiarity first (album mates + same artist), then alternate with
        // discovery so the queue feels like a radio, not an artist playlist.
        let prefer_fresh = out.len() < 2 || out.len() % 2 == 1;
        let next = if prefer_fresh {
            take_next(&mut fresh, &last_artists).or_else(|| take_next(&mut explore, &last_artists))
        } else {
            take_next(&mut explore, &last_artists).or_else(|| take_next(&mut fresh, &last_artists))
        };
        let Some(item) = next else {
            break;
        };
        last_artists.push(item.artist_key.clone());
        if last_artists.len() > 2 {
            last_artists.remove(0);
        }
        out.push(item.track);
    }
    out
}

fn prepare_pool(
    mut pool: Vec<Scored>,
    seen_ids: &mut HashSet<String>,
    seen_titles: &mut HashSet<String>,
) -> Vec<Scored> {
    pool.sort_by(|a, b| {
        b.weight
            .cmp(&a.weight)
            .then(b.track.score.cmp(&a.track.score))
            .then_with(|| {
                a.track
                    .title
                    .to_lowercase()
                    .cmp(&b.track.title.to_lowercase())
            })
    });
    let mut out = Vec::new();
    for item in pool {
        if !seen_ids.insert(item.track.id.clone()) {
            continue;
        }
        let key = title_key(&item.track.title);
        if key.is_empty() || !seen_titles.insert(key) {
            continue;
        }
        out.push(item);
    }
    out
}

fn interleave_by_artist(pool: Vec<Scored>) -> Vec<Scored> {
    let mut order: Vec<String> = Vec::new();
    let mut groups: HashMap<String, Vec<Scored>> = HashMap::new();
    for item in pool {
        if !groups.contains_key(&item.artist_key) {
            order.push(item.artist_key.clone());
        }
        groups.entry(item.artist_key.clone()).or_default().push(item);
    }
    let mut queues: Vec<VecDeque<Scored>> = order
        .into_iter()
        .filter_map(|key| groups.remove(&key))
        .map(VecDeque::from)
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

fn take_next(pool: &mut VecDeque<Scored>, last_artists: &[String]) -> Option<Scored> {
    if pool.is_empty() {
        return None;
    }
    if last_artists.len() >= 2
        && last_artists[last_artists.len() - 2] == last_artists[last_artists.len() - 1]
    {
        let blocked = &last_artists[last_artists.len() - 1];
        if let Some(index) = pool.iter().position(|item| item.artist_key != *blocked) {
            return pool.remove(index);
        }
    }
    pool.pop_front()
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
          "id": "abc12345",
          "title": "Tum Hi Ho &amp; More",
          "subtitle": "Aashiqui 2 - Arijit Singh",
          "image": "http://c.saavncdn.com/000/cover-150x150.jpg",
          "language": "hindi",
          "more_info": {
            "album": "Aashiqui 2",
            "album_id": "1139549",
            "primary_artists": "Arijit Singh",
            "singers": "Arijit Singh, Mithoon",
            "artistMap": { "primary_artists": [{ "id": "459320", "name": "Arijit Singh" }] },
            "duration": "261",
            "320kbps": "true",
            "encrypted_media_url": "ID2ieOjCrwfgWvL5sXl4B1ImC5QfbsDyXtO9QwbkAG9fEiutJA1D3fw7/rakEhmL"
          }
        },
        {
          "id": "def45678",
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
          "id": "ghi78901",
          "title": "Kesariya",
          "more_info": {
            "album": "Brahmastra",
            "album_id": "81718905",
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
        assert_eq!(first.id, "abc12345");
        assert_eq!(first.title, "Tum Hi Ho & More");
        assert_eq!(first.artist, "Arijit Singh");
        assert_eq!(first.album.as_deref(), Some("Aashiqui 2"));
        assert_eq!(first.album_id.as_deref(), Some("1139549"));
        assert_eq!(first.artist_ids, vec!["459320".to_string()]);
        assert_eq!(first.duration_ms, Some(261_000));
        assert_eq!(
            first.image.as_deref(),
            Some("https://c.saavncdn.com/000/cover-500x500.jpg")
        );
        assert!(first.supports_320);
        assert!(first.encrypted_media_url.is_some());
        assert_eq!(first.genre.as_deref(), Some("hindi"));
        assert_eq!(songs[1].genre, None);
        assert!(!songs[1].supports_320);
        assert_eq!(songs[1].encrypted_media_url, None);
        assert_eq!(
            songs[1].image.as_deref(),
            Some("https://c.saavncdn.com/111/cover-500x500.jpg")
        );
    }

    #[test]
    fn parser_reads_song_details() {
        let body: Value = serde_json::from_str(DETAILS_FIXTURE).unwrap();
        let song = parse_song_details(&body).unwrap();
        assert_eq!(song.id, "ghi78901");
        assert_eq!(song.title, "Kesariya");
        assert_eq!(song.artist, "Arijit Singh");
        assert_eq!(song.album_id.as_deref(), Some("81718905"));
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
        assert_eq!(
            capped.iter().map(|l| l.bitrate_kbps).collect::<Vec<_>>(),
            vec![12, 48, 96, 160]
        );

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
    fn quality_links_never_fabricate_higher_tiers() {
        // A decrypted URL without a known tier suffix stays as-is.
        let links = quality_links("https://aac.saavncdn.com/000/abcdef.mp4", true, true);
        assert_eq!(links.len(), 1);
        assert_eq!(links[0].bitrate_kbps, 0);
        assert_eq!(links[0].url, "https://aac.saavncdn.com/000/abcdef.mp4");
        // A `_12` URL is rewritten to the allowed tiers, not assumed `_96`.
        let links = quality_links("https://aac.saavncdn.com/000/abcdef_12.mp4", true, false);
        assert_eq!(links.iter().map(|l| l.bitrate_kbps).collect::<Vec<_>>(), vec![12, 48, 96, 160]);
        assert!(links.iter().all(|l| l.url.ends_with(".mp4")));
        assert_eq!(links[3].url, "https://aac.saavncdn.com/000/abcdef_160.mp4");
    }

    #[test]
    fn language_filter_ignores_non_language_genres() {
        assert!(is_language_token("hindi"));
        assert!(is_language_token("English"));
        assert!(!is_language_token("Electronic"));
        assert!(!is_language_token("Hip-Hop/Rap"));
        assert!(!is_language_token(""));
    }

    #[test]
    fn empty_title_is_not_found() {
        let client = SaavnClient::with_http(SourceHttp::default_client().unwrap());
        assert_eq!(
            client.resolve_by_metadata("  ", "x", None, true),
            Err(SourceError::NotFound)
        );
    }

    #[test]
    fn direct_id_rejects_invalid_values_without_network() {
        let client = SaavnClient::with_http(SourceHttp::default_client().unwrap());
        assert_eq!(client.resolve_by_id("bad id", true), Err(SourceError::NotFound));
        assert_eq!(client.resolve_by_id("", true), Err(SourceError::NotFound));
        assert_eq!(
            client.resolve_by_id(&"a".repeat(65), true),
            Err(SourceError::NotFound)
        );
    }

    #[test]
    fn variant_titles_are_classified_against_the_request() {
        assert!(is_variant_title("Blinding Lights (Slowed)", "Blinding Lights"));
        assert!(is_variant_title("Shape of You (Cover)", "Shape of You"));
        assert!(is_variant_title(
            "Believer (Originally Performed By Imagine Dragons) (Karaoke Version)",
            "Believer"
        ));
        assert!(is_variant_title("Kesariya (Instrumental)", "Kesariya"));
        assert!(!is_variant_title("Kesariya", "Kesariya"));
        assert!(!is_variant_title(
            "Kesariya (From \"Brahmastra\")",
            "Kesariya"
        ));
        assert!(!is_variant_title(
            "Shape of You (Major Lazer Remix)",
            "Shape of You (Major Lazer Remix)"
        ));
        assert!(!is_variant_title("Tu Hain Toh Main Hoon", "Tu Hain Toh Main Hoon"));
    }

    #[test]
    fn primary_artist_keeps_band_names_intact() {
        assert_eq!(primary_artist_name("Arijit Singh, Mithoon"), "Arijit Singh");
        assert_eq!(primary_artist_name("A; B"), "A");
        assert_eq!(primary_artist_name("Simon & Garfunkel"), "Simon & Garfunkel");
        assert_eq!(primary_artist_name("  "), "");
        assert_eq!(
            artist_lookup_names("Arijit Singh, Mithoon"),
            vec!["Arijit Singh".to_string(), "Arijit Singh, Mithoon".to_string()]
        );
    }

    #[test]
    fn parses_artist_profile_with_playlists_and_nested_similar() {
        let body: Value = serde_json::from_str(
            r#"{
              "artistId": "881158",
              "name": "Jubin Nautiyal",
              "dominantLanguage": "hindi",
              "topSongs": [
                {
                  "id": "song0001",
                  "title": "Top Hit",
                  "more_info": {
                    "album": "Album A",
                    "album_id": "111",
                    "duration": "200",
                    "320kbps": "true",
                    "artistMap": { "primary_artists": [{ "id": "881158", "name": "Jubin Nautiyal" }] }
                  }
                }
              ],
              "topAlbums": [{ "id": "al1" }, { "id": "al2" }, { "id": "al3" }],
              "singles": [{ "id": "sg1" }, { "id": "sg2" }],
              "dedicated_artist_playlist": [{ "id": "pl1" }, { "id": "pl2" }, { "id": "pl3" }],
              "similarArtists": [
                {
                  "id": "674886",
                  "name": "Sanam Puri",
                  "similar": "[{\"id\":\"489731\",\"name\":\"Ayushmann Khurrana\"},{\"id\":\"881158\",\"name\":\"Jubin Nautiyal\"}]"
                },
                { "id": "484852", "name": "Ankit Tiwari", "similar": "" },
                { "id": "674886", "name": "Sanam Puri" }
              ]
            }"#,
        )
        .unwrap();
        let profile = parse_artist_profile(&body).unwrap();
        assert_eq!(profile.language.as_deref(), Some("hindi"));
        assert_eq!(profile.top_songs.len(), 1);
        assert_eq!(profile.playlist_ids, vec!["pl1", "pl2"]);
        assert_eq!(profile.album_ids, vec!["al1", "al2"]);
        assert_eq!(profile.single_ids, vec!["sg1", "sg2"]);
        let similar_ids: Vec<&str> = profile.similar.iter().map(|a| a.id.as_str()).collect();
        assert_eq!(similar_ids, vec!["674886", "489731", "484852"]);
    }

    #[test]
    fn parses_album_recommendations_and_list_payloads() {
        let reco: Value = serde_json::from_str(
            r#"[{"id":"1139549","title":"Aashiqui 2"},{"id":"10660301","title":"Raabta"}]"#,
        )
        .unwrap();
        let albums = parse_album_refs(&reco);
        assert_eq!(albums.len(), 2);
        assert_eq!(albums[0].id, "1139549");
        assert_eq!(albums[1].id, "10660301");

        let body: Value = serde_json::from_str(SEARCH_FIXTURE).unwrap();
        let list = parse_song_list(body.get("results"));
        assert_eq!(list.len(), 2);
    }

    fn candidate(id: &str, title: &str, artist: &str) -> SongCandidate {
        SongCandidate {
            id: id.to_string(),
            title: title.to_string(),
            artist: artist.to_string(),
            album: Some("Album".to_string()),
            album_id: Some("album1".to_string()),
            duration_ms: Some(210_000),
            image: None,
            supports_320: true,
            encrypted_media_url: Some(ENCRYPTED.to_string()),
            genre: Some("hindi".to_string()),
            artist_ids: vec![],
        }
    }

    #[test]
    fn recommendation_selection_dedupes_and_interleaves() {
        let seed_artist = words("Seed Artist");
        let fresh: Vec<Scored> = [
            candidate("seed0001", "Seed Song", "Seed Artist"),
            candidate("fresh001", "Seed Song (Karaoke)", "Seed Artist"),
            candidate("fresh002", "First Follow-up", "Seed Artist"),
            candidate("fresh003", "First Follow-up", "Seed Artist"),
            candidate("fresh004", "Second Follow-up", "Seed Artist"),
            candidate("fresh005", "Third Follow-up", "Seed Artist"),
            candidate("fresh006", "Fourth Follow-up", "Seed Artist"),
        ]
        .iter()
        .flat_map(|item| {
            score_recommendation(item, 60, "Seed Song", &seed_artist, Some("hindi"))
        })
        .collect();
        let explore: Vec<Scored> = [
            candidate("expl0001", "Similar One", "Other Artist"),
            candidate("expl0002", "Similar Two", "Other Artist"),
            candidate("expl0003", "Another Three", "Third Artist"),
            candidate("expl0004", "Another Four", "Third Artist"),
        ]
        .iter()
        .flat_map(|item| {
            score_recommendation(item, 45, "Seed Song", &seed_artist, Some("hindi"))
        })
        .collect();

        let picked = pick_recommendations(
            &[title_key("Seed Song")],
            Some("seed0001"),
            fresh,
            explore,
            6,
        );
        assert_eq!(picked.len(), 6);
        assert!(picked.iter().all(|track| track.id != "seed0001"));
        assert!(picked.iter().all(|track| !track.title.contains("Karaoke")));
        assert!(picked.iter().any(|track| track.artist == "Third Artist"));
        assert!(picked.iter().any(|track| track.artist == "Other Artist"));

        // Familiarity first, then alternate with discovery: two same-artist
        // tracks, a discovery track, a same-artist track, a discovery track,
        // then the remaining same-artist track.
        let artists: Vec<&str> = picked.iter().map(|t| t.artist.as_str()).collect();
        assert_eq!(
            artists,
            vec![
                "Seed Artist",
                "Seed Artist",
                "Third Artist",
                "Seed Artist",
                "Other Artist",
                "Seed Artist"
            ]
        );

        // Title duplicates are removed even when ids differ.
        let titles: Vec<&str> = picked.iter().map(|t| t.title.as_str()).collect();
        assert_eq!(
            titles
                .iter()
                .filter(|title| **title == "First Follow-up")
                .count(),
            1
        );
        assert!(titles.contains(&"First Follow-up"));
        assert!(titles.contains(&"Second Follow-up"));
        assert!(titles.contains(&"Third Follow-up"));
        assert!(titles.contains(&"Fourth Follow-up"));

        // No artist appears three times in a row.
        for window in picked.windows(3) {
            assert!(
                !(window[0].artist == window[1].artist
                    && window[1].artist == window[2].artist),
                "three same-artist tracks in a row: {:?}",
                window.iter().map(|t| &t.artist).collect::<Vec<_>>()
            );
        }
    }
}
