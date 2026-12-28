//! High-level engine facade used by the UniFFI bridge.

use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use std::sync::Mutex;
use trk0_sources::audius::AudiusClient;
use trk0_sources::saavn::SaavnClient;
use trk0_sources::soundcloud::SoundCloudClient;
use trk0_sources::SourceError;

use crate::cache::Cache;
use crate::error::{CoreError, CoreResult};
use crate::innertube::{
    account_logged_out, browse_section_more_links, browse_top_songs_link,
    home_continuation_token, is_artist_browse, parse_account, parse_browse, parse_browse_items,
    parse_home, parse_related, parse_search, validate_video_id, BrowseMoreLink, InnerTubeClient,
    SearchFilter,
};
use crate::models::{
    DownloadInfo, HomeFeed, HomeItem, OnlineCollection, SearchResults, SourceHealth, StreamInfo,
    Track, YoutubeAccount,
};

const SEARCH_TTL_SECS: i64 = 10 * 60;
const HOME_TTL_SECS: i64 = 15 * 60;
/// Resolved direct-source streams are short-lived compared to YouTube URLs.
const SOURCE_STREAM_TTL_SECS: i64 = 240;
const RELATED_TTL_SECS: i64 = 10 * 60;
const MAX_SEARCH_LIMIT: usize = 100;
const MAX_HOME_SECTIONS: usize = 40;
const MAX_HOME_ITEMS: usize = 30;
const MAX_RELATED_LIMIT: u32 = 50;
/// Upper bound for a single downloaded track (200 MiB).
const MAX_DOWNLOAD_BYTES: u64 = 200 * 1024 * 1024;
/// Upper bound for one HLS playlist body (1 MiB).
const MAX_HLS_PLAYLIST_BYTES: u64 = 1024 * 1024;

/// Normalizes a source id ("auto"/empty => None) and rejects unknown names.
fn parse_source_name(raw: &str) -> CoreResult<Option<String>> {
    let name = raw.trim().to_ascii_lowercase();
    if name.is_empty() || name == "auto" {
        return Ok(None);
    }
    match name.as_str() {
        "youtube" | "jiosaavn" | "audius" | "soundcloud" => Ok(Some(name)),
        other => Err(CoreError::InvalidInput(format!(
            "unknown audio source `{other}`"
        ))),
    }
}

/// Which audio sources may resolve streams and recommendations.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct EnabledSources {
    youtube: bool,
    jiosaavn: bool,
    audius: bool,
    soundcloud: bool,
}

impl EnabledSources {
    fn all() -> Self {
        Self {
            youtube: true,
            jiosaavn: true,
            audius: true,
            soundcloud: true,
        }
    }

    fn none() -> Self {
        Self {
            youtube: false,
            jiosaavn: false,
            audius: false,
            soundcloud: false,
        }
    }

    fn any(self) -> bool {
        self.youtube || self.jiosaavn || self.audius || self.soundcloud
    }

    fn is_enabled(self, name: &str) -> bool {
        match name {
            "youtube" => self.youtube,
            "jiosaavn" => self.jiosaavn,
            "audius" => self.audius,
            "soundcloud" => self.soundcloud,
            _ => false,
        }
    }

    fn names(self) -> Vec<String> {
        let mut names = Vec::new();
        if self.youtube {
            names.push("youtube".to_string());
        }
        if self.jiosaavn {
            names.push("jiosaavn".to_string());
        }
        if self.audius {
            names.push("audius".to_string());
        }
        if self.soundcloud {
            names.push("soundcloud".to_string());
        }
        names
    }
}

/// Stateful TrK0 engine backed by SQLite cache and direct InnerTube calls.
pub struct Engine {
    client: InnerTubeClient,
    cache: Cache,
    language: String,
    region: String,
    saavn: SaavnClient,
    audius: AudiusClient,
    soundcloud: SoundCloudClient,
    sources: Mutex<EnabledSources>,
    /// Global default source ("auto" = None). Per-track overrides are passed
    /// explicitly by callers to the `*_with_source` methods.
    preferred_source: Mutex<Option<String>>,
    /// Direct media downloader (no catalog/stream resolution credentials).
    media_http: reqwest::blocking::Client,
}

impl Engine {
    /// Opens an engine with its cache stored inside `data_dir`.
    pub fn open(data_dir: impl AsRef<Path>) -> CoreResult<Self> {
        Self::open_with_locale(data_dir, "en", "US")
    }

    /// Opens an engine with an explicit locale for API responses.
    pub fn open_with_locale(
        data_dir: impl AsRef<Path>,
        language: &str,
        region: &str,
    ) -> CoreResult<Self> {
        let data_dir = data_dir.as_ref();
        fs::create_dir_all(data_dir)
            .map_err(|e| CoreError::Io(format!("failed to create data directory: {e}")))?;
        let cache = Cache::open(&data_dir.join("trk0-cache.sqlite3"))?;
        let client = InnerTubeClient::new(language, region)?;
        let media_http = reqwest::blocking::Client::builder()
            .connect_timeout(std::time::Duration::from_secs(10))
            .redirect(reqwest::redirect::Policy::limited(5))
            .user_agent("TrK0/1.3.5")
            .build()
            .map_err(|e| CoreError::Network(format!("failed to build media client: {e}")))?;
        Ok(Self {
            client,
            cache,
            language: language.to_string(),
            region: region.to_string(),
            saavn: SaavnClient::new().map_err(source_error_to_core)?,
            audius: AudiusClient::new().map_err(source_error_to_core)?,
            soundcloud: SoundCloudClient::new().map_err(source_error_to_core)?,
            sources: Mutex::new(EnabledSources::all()),
            preferred_source: Mutex::new(None),
            media_http,
        })
    }

    /// Client version string currently in use (diagnostics).
    pub fn client_version(&self) -> &str {
        self.client.client_version()
    }

    /// Sets which audio sources may resolve streams and recommendations.
    /// Accepts any subset of `youtube`, `jiosaavn`, `audius`, `soundcloud`.
    /// Clears cached streams/recommendations when the set changes.
    pub fn set_enabled_sources(&self, names: &[String]) -> CoreResult<()> {
        let mut next = EnabledSources::none();
        for raw in names {
            match raw.trim().to_ascii_lowercase().as_str() {
                "youtube" => next.youtube = true,
                "jiosaavn" => next.jiosaavn = true,
                "audius" => next.audius = true,
                "soundcloud" => next.soundcloud = true,
                other => {
                    return Err(CoreError::InvalidInput(format!(
                        "unknown audio source `{other}`"
                    )))
                }
            }
        }
        let source_changed = {
            let mut guard = self
                .sources
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            let changed = *guard != next;
            *guard = next;
            changed
        };
        let preferred_reset = {
            let mut guard = self
                .preferred_source
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            if guard
                .as_deref()
                .is_some_and(|name| !next.is_enabled(name))
            {
                *guard = None;
                true
            } else {
                false
            }
        };
        if source_changed || preferred_reset {
            self.cache.clear()?;
        }
        Ok(())
    }

    /// Sets the global default audio source (`None` / `"auto"` = automatic
    /// priority order, otherwise a single enabled source).
    pub fn set_preferred_source(&self, source: Option<&str>) -> CoreResult<()> {
        let normalized = match source {
            Some(raw) => parse_source_name(raw)?,
            None => None,
        };
        if let Some(name) = normalized.as_deref() {
            if !self.sources_snapshot().is_enabled(name) {
                return Err(CoreError::InvalidInput(format!(
                    "audio source `{name}` is disabled"
                )));
            }
        }
        let changed = {
            let mut guard = self
                .preferred_source
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            let changed = *guard != normalized;
            *guard = normalized;
            changed
        };
        if changed {
            self.cache.clear()?;
        }
        Ok(())
    }

    /// Global default audio source, or `None` when set to automatic.
    pub fn preferred_source(&self) -> Option<String> {
        self.preferred_source
            .lock()
            .map(|guard| guard.clone())
            .unwrap_or_else(|poisoned| poisoned.into_inner().clone())
    }

    fn effective_source(
        &self,
        source_override: Option<&str>,
        sources: EnabledSources,
    ) -> CoreResult<Option<String>> {
        if let Some(raw) = source_override {
            // Explicit "auto" falls through to the global default.
            if let Some(name) = parse_source_name(raw)? {
                if !sources.is_enabled(&name) {
                    return Err(CoreError::InvalidInput(format!(
                        "audio source `{name}` is disabled"
                    )));
                }
                return Ok(Some(name));
            }
        }
        Ok(self
            .preferred_source()
            .filter(|name| sources.is_enabled(name)))
    }

    /// Enabled audio source identifiers in canonical order.
    pub fn enabled_sources(&self) -> Vec<String> {
        self.sources_snapshot().names()
    }

    fn sources_snapshot(&self) -> EnabledSources {
        self.sources
            .lock()
            .map(|guard| *guard)
            .unwrap_or_else(|poisoned| *poisoned.into_inner())
    }

    /// Searches YouTube Music, caching the parsed results.
    pub fn search(
        &self,
        query: &str,
        filter: Option<&str>,
        limit: Option<u32>,
    ) -> CoreResult<SearchResults> {
        let query = query.trim();
        if query.is_empty() {
            return Err(CoreError::InvalidInput("search query is empty".into()));
        }
        if query.chars().count() > 512 {
            return Err(CoreError::InvalidInput(
                "search query is too long (max 512 characters)".into(),
            ));
        }
        let filter = SearchFilter::parse(filter)?;
        let limit = limit.unwrap_or(20).clamp(1, MAX_SEARCH_LIMIT as u32) as usize;
        let normalized = query.to_lowercase();
        let cache_key = format!(
            "search:{}:{}:{}:{}",
            self.language,
            self.region,
            filter.as_str(),
            normalized
        );

        if let Some(mut cached) = self.cache.get_json::<SearchResults>(&cache_key)? {
            truncate_search_results(&mut cached, limit);
            return Ok(cached);
        }

        let response = self.client.search(query, filter)?;
        let mut results = parse_search(query, filter, &response, MAX_SEARCH_LIMIT)?;
        truncate_search_results(&mut results, limit);
        self.cache.put_json(&cache_key, &results, SEARCH_TTL_SECS)?;
        Ok(results)
    }

    /// Loads the YouTube Music home feed, caching the parsed response.
    pub fn home(&self, max_sections: Option<u32>, max_items: Option<u32>) -> CoreResult<HomeFeed> {
        let max_sections = max_sections
            .unwrap_or(12)
            .clamp(1, MAX_HOME_SECTIONS as u32) as usize;
        let max_items = max_items.unwrap_or(12).clamp(1, MAX_HOME_ITEMS as u32) as usize;
        let auth_tag = if self.client.has_youtube_auth() {
            "auth"
        } else {
            "anon"
        };
        let cache_key = format!("home:{}:{}:{auth_tag}", self.language, self.region);

        if let Some(mut cached) = self.cache.get_json::<HomeFeed>(&cache_key)? {
            truncate_home_feed(&mut cached, max_sections, max_items);
            return Ok(cached);
        }

        let response = self.client.home()?;
        let mut feed = parse_home(&response, MAX_HOME_SECTIONS, MAX_HOME_ITEMS)?;
        // YouTube Music returns only ~3 shelves per home page. Follow the
        // continuation token so the feed is actually full (12 shelves default)
        // instead of three rows; stop early once the requested size is met.
        let target_sections = max_sections.max(12).min(MAX_HOME_SECTIONS);
        let mut seen: std::collections::HashSet<(String, String)> = feed
            .sections
            .iter()
            .flat_map(|section| {
                section
                    .items
                    .iter()
                    .map(|item| (item.kind.clone(), item.id.clone()))
            })
            .collect();
        let mut token = home_continuation_token(&response);
        let mut pages = 0;
        while let Some(next) = token.take() {
            if pages >= 4 || feed.sections.len() >= target_sections {
                break;
            }
            match self.client.home_continuation(&next) {
                Ok(more) => {
                    let mut extra = parse_home(&more, MAX_HOME_SECTIONS, MAX_HOME_ITEMS)?;
                    for section in &mut extra.sections {
                        section.items.retain(|item| {
                            seen.insert((item.kind.clone(), item.id.clone()))
                        });
                    }
                    extra.sections.retain(|section| !section.items.is_empty());
                    feed.sections.extend(extra.sections);
                    token = home_continuation_token(&more);
                    pages += 1;
                }
                Err(_) => break,
            }
        }
        self.cache.put_json(&cache_key, &feed, HOME_TTL_SECS)?;
        truncate_home_feed(&mut feed, max_sections, max_items);
        Ok(feed)
    }

    /// Loads an album, artist, or playlist and its playable tracks. Artist
    /// pages expand their top-songs "Show all" playlist and every shelf's
    /// "More" endpoint (albums, singles, videos, live sets) so the page shows
    /// the full catalog instead of only the first ~10 items.
    pub fn browse(&self, browse_id: &str, limit: Option<u32>) -> CoreResult<OnlineCollection> {
        let browse_id = browse_id.trim();
        if browse_id.is_empty() || browse_id.len() > 128 {
            return Err(CoreError::InvalidInput("invalid browse id".into()));
        }
        let limit = limit.unwrap_or(500).clamp(1, 500) as usize;
        let cache_key = format!("browse:v2:{}:{}:{}", self.language, self.region, browse_id);

        if let Some(mut cached) = self.cache.get_json::<OnlineCollection>(&cache_key)? {
            cached.tracks.truncate(limit);
            return Ok(cached);
        }

        let response = self.client.browse(browse_id)?;
        let artist_page = is_artist_browse(&response);
        let mut collection = parse_browse(browse_id, &response, limit)?;
        if artist_page {
            if let Some(link) = browse_top_songs_link(&response) {
                if let Ok(tracks) = self.fetch_browse_tracks(&link, limit) {
                    if tracks.len() > collection.tracks.len() {
                        collection.tracks = tracks;
                    }
                }
            }
            for link in browse_section_more_links(&response) {
                let Some(section) = collection
                    .sections
                    .iter_mut()
                    .find(|section| section.title == link.title)
                else {
                    continue;
                };
                if let Ok(items) = self.fetch_browse_items(&link, limit) {
                    if items.len() > section.items.len() {
                        section.items = items;
                    }
                }
            }
            // The full songs list now lives in the main track list.
            collection
                .sections
                .retain(|section| !section.title.eq_ignore_ascii_case("top songs"));
        }
        collection.tracks.truncate(limit);
        self.cache
            .put_json(&cache_key, &collection, SEARCH_TTL_SECS)?;
        Ok(collection)
    }

    fn fetch_browse_tracks(
        &self,
        link: &BrowseMoreLink,
        limit: usize,
    ) -> CoreResult<Vec<Track>> {
        let mut tracks = Vec::new();
        let mut seen: std::collections::HashSet<String> = std::collections::HashSet::new();
        let mut response = self
            .client
            .browse_with_params(&link.browse_id, link.params.as_deref())?;
        for page in 0..10 {
            let parsed = parse_browse(&link.browse_id, &response, limit)?;
            for track in parsed.tracks {
                if seen.insert(track.id.clone()) {
                    tracks.push(track);
                    if tracks.len() >= limit {
                        return Ok(tracks);
                    }
                }
            }
            if page == 9 {
                break;
            }
            let Some(token) = home_continuation_token(&response) else {
                break;
            };
            match self.client.browse_continuation(&token) {
                Ok(more) => response = more,
                Err(_) => break,
            }
        }
        Ok(tracks)
    }

    fn fetch_browse_items(
        &self,
        link: &BrowseMoreLink,
        limit: usize,
    ) -> CoreResult<Vec<HomeItem>> {
        let limit = limit.clamp(1, 500);
        let mut items = Vec::new();
        let mut seen: std::collections::HashSet<(String, String)> =
            std::collections::HashSet::new();
        let mut response = self
            .client
            .browse_with_params(&link.browse_id, link.params.as_deref())?;
        for page in 0..10 {
            for item in parse_browse_items(&response, limit) {
                if seen.insert((item.kind.clone(), item.id.clone())) {
                    items.push(item);
                    if items.len() >= limit {
                        return Ok(items);
                    }
                }
            }
            if page == 9 {
                break;
            }
            let Some(token) = home_continuation_token(&response) else {
                break;
            };
            match self.client.browse_continuation(&token) {
                Ok(more) => response = more,
                Err(_) => break,
            }
        }
        Ok(items)
    }

    /// Resolves the best available stream for an online track. A signed-in
    /// YouTube Music session is tried first via InnerTube `/player`; then the
    /// built-in catalogs (JioSaavn, Audius, SoundCloud); anonymous requests
    /// fall back to InnerTube last. `prefer_lossless` is retained for FFI
    /// compatibility and ignored; `prefer_320` picks the 320-tier cap on
    /// JioSaavn.
    pub fn resolve_best_stream(
        &self,
        track_id: &str,
        title: &str,
        artist: &str,
        duration_ms: Option<i64>,
        prefer_lossless: bool,
        prefer_320: bool,
    ) -> CoreResult<StreamInfo> {
        self.resolve_best_stream_with_preference(
            track_id,
            title,
            artist,
            duration_ms,
            prefer_lossless,
            prefer_320,
            false,
            None,
        )
    }

    /// Resolves a stream with an optional per-track source override (`None` or
    /// `"auto"` uses the global default; a source id forces that source).
    #[allow(clippy::too_many_arguments)]
    pub fn resolve_best_stream_with_source(
        &self,
        track_id: &str,
        title: &str,
        artist: &str,
        duration_ms: Option<i64>,
        prefer_lossless: bool,
        prefer_320: bool,
        source: Option<&str>,
    ) -> CoreResult<StreamInfo> {
        self.resolve_best_stream_with_preference(
            track_id,
            title,
            artist,
            duration_ms,
            prefer_lossless,
            prefer_320,
            false,
            source,
        )
    }

    /// Like [`Engine::resolve_best_stream`], but prefers MP4/AAC when falling
    /// back to InnerTube so downloaded files can carry embedded lyrics.
    #[allow(clippy::too_many_arguments)]
    pub fn resolve_download_stream(
        &self,
        track_id: &str,
        title: &str,
        artist: &str,
        duration_ms: Option<i64>,
        prefer_lossless: bool,
        prefer_320: bool,
    ) -> CoreResult<StreamInfo> {
        self.resolve_best_stream_with_preference(
            track_id,
            title,
            artist,
            duration_ms,
            prefer_lossless,
            prefer_320,
            true,
            None,
        )
    }

    /// Download-capable stream resolution with a per-track source override.
    #[allow(clippy::too_many_arguments)]
    pub fn resolve_download_stream_with_source(
        &self,
        track_id: &str,
        title: &str,
        artist: &str,
        duration_ms: Option<i64>,
        prefer_lossless: bool,
        prefer_320: bool,
        source: Option<&str>,
    ) -> CoreResult<StreamInfo> {
        self.resolve_best_stream_with_preference(
            track_id,
            title,
            artist,
            duration_ms,
            prefer_lossless,
            prefer_320,
            true,
            source,
        )
    }

    #[allow(clippy::too_many_arguments)]
    fn resolve_best_stream_with_preference(
        &self,
        track_id: &str,
        title: &str,
        artist: &str,
        duration_ms: Option<i64>,
        prefer_lossless: bool,
        prefer_320: bool,
        prefer_mp4: bool,
        source_override: Option<&str>,
    ) -> CoreResult<StreamInfo> {
        let track_id = track_id.trim();
        validate_video_id(track_id)?;
        let sources = self.sources_snapshot();
        if !sources.any() {
            return Err(CoreError::NotFound("no audio sources enabled".into()));
        }
        let forced = self.effective_source(source_override, sources)?;
        let allow = |name: &str| {
            sources.is_enabled(name) && forced.as_deref().map_or(true, |f| f == name)
        };

        let _ = prefer_lossless;
        let mode = if prefer_320 { "320" } else { "fallback" };
        let duration_ms = duration_ms.filter(|ms| *ms > 0);
        let format = if prefer_mp4 { ":mp4" } else { "" };
        let source_tag = forced.as_deref().unwrap_or("auto");
        // v5: include the effective source and a metadata fingerprint so a
        // match resolved from another source or stale metadata is never reused.
        let fingerprint = format!(
            "{}|{}|{}",
            title.trim().to_lowercase(),
            artist.trim().to_lowercase(),
            duration_ms.unwrap_or(0)
        );
        let fingerprint_hash = {
            use std::collections::hash_map::DefaultHasher;
            use std::hash::{Hash, Hasher};
            let mut hasher = DefaultHasher::new();
            fingerprint.hash(&mut hasher);
            hasher.finish()
        };
        let cache_key = format!(
            "source:v5:{source_tag}:{mode}{format}:{}:{}:{track_id}:{fingerprint_hash}",
            self.language, self.region
        );
        if let Some(cached) = self.cache.get_json::<StreamInfo>(&cache_key)? {
            return Ok(cached);
        }

        let mut errors: Vec<String> = Vec::new();

        // Signed-in YouTube Music playback comes first so the exact YouTube
        // recording is preferred over catalog covers.
        if allow("youtube") && self.client.has_youtube_auth() {
            match self.client.resolve_youtube_stream(track_id, prefer_mp4) {
                Ok(stream) => {
                    self.cache
                        .put_json(&cache_key, &stream, SOURCE_STREAM_TTL_SECS)?;
                    return Ok(stream);
                }
                Err(err) => errors.push(format!("youtube: {err}")),
            }
        }

        // SoundCloud ids are all-digit and can collide with the 8-char
        // JioSaavn and short Audius id shapes, so try SoundCloud first for
        // numeric ids. A miss falls through to the other exact-id lookups.
        if allow("soundcloud") && trk0_sources::soundcloud::looks_like_track_id(track_id) {
            if let Ok(resolved) = self.soundcloud.resolve_by_id(track_id) {
                return self.cache_resolved_stream(cache_key, track_id, resolved);
            }
        }
        // Exact ids first: JioSaavn song ids and Audius track ids resolve
        // without metadata search (which is polluted by covers for global
        // catalog music). JioSaavn ids are 8 chars; Audius ids are 4-10.
        if allow("jiosaavn") && trk0_sources::saavn::looks_like_song_id(track_id) {
            if let Ok(resolved) = self.saavn.resolve_by_id(track_id, prefer_320) {
                return self.cache_resolved_stream(cache_key, track_id, resolved);
            }
        }
        if allow("audius") && trk0_sources::audius::looks_like_track_id(track_id) {
            if let Ok(resolved) = self.audius.resolve_by_id(track_id) {
                return self.cache_resolved_stream(cache_key, track_id, resolved);
            }
        }

        // Built-in JioSaavn: metadata search, then the artist's official
        // catalog; `prefer_320` only picks the 320-tier cap.
        if allow("jiosaavn") && !title.trim().is_empty() {
            match self
                .saavn
                .resolve_by_metadata(title, artist, duration_ms, prefer_320)
            {
                Ok(resolved) => return self.cache_resolved_stream(cache_key, track_id, resolved),
                Err(err) => errors.push(format!("jiosaavn: {err}")),
            }
        }

        // Audius is a public, tokenless catalog for independent/electronic
        // tracks that JioSaavn doesn't carry.
        if allow("audius") && !title.trim().is_empty() {
            match self.audius.resolve_by_metadata(title, artist, duration_ms) {
                Ok(resolved) => return self.cache_resolved_stream(cache_key, track_id, resolved),
                Err(err) => errors.push(format!("audius: {err}")),
            }
        }

        // SoundCloud's public catalog covers uploads, indie and regional music
        // that the licensed catalogs miss. HLS streams play natively.
        if allow("soundcloud") && !title.trim().is_empty() {
            match self.soundcloud.resolve_by_metadata(title, artist, duration_ms) {
                Ok(resolved) => return self.cache_resolved_stream(cache_key, track_id, resolved),
                Err(err) => errors.push(format!("soundcloud: {err}")),
            }
        }

        // Without a signed-in session, try anonymous YouTube Music last so a
        // network that is not bot-gated still gets the full library.
        if allow("youtube") && !self.client.has_youtube_auth() {
            match self.client.resolve_youtube_stream(track_id, prefer_mp4) {
                Ok(stream) => {
                    self.cache
                        .put_json(&cache_key, &stream, SOURCE_STREAM_TTL_SECS)?;
                    return Ok(stream);
                }
                Err(err) => errors.push(format!("youtube: {err}")),
            }
        }

        let detail = if errors.is_empty() {
            "no built-in source matched".to_string()
        } else {
            errors.join("; ")
        };
        Err(CoreError::NotFound(format!(
            "no stream for `{track_id}` ({detail})"
        )))
    }

    fn cache_resolved_stream(
        &self,
        cache_key: String,
        track_id: &str,
        resolved: trk0_sources::ResolvedSource,
    ) -> CoreResult<StreamInfo> {
        // Progressive SoundCloud streams are MP3; HLS/AAC and JioSaavn are MP4.
        let mime_type = if resolved.codec.eq_ignore_ascii_case("mp3") {
            "audio/mpeg"
        } else {
            "audio/mp4"
        };
        let stream = StreamInfo {
            track_id: track_id.to_string(),
            url: resolved.url,
            mime_type: mime_type.to_string(),
            bitrate_kbps: resolved.bitrate_kbps.map(i64::from),
            expires_in_seconds: Some(SOURCE_STREAM_TTL_SECS),
            source: resolved.provider,
            genre: resolved.genre,
        };
        self.cache
            .put_json(&cache_key, &stream, SOURCE_STREAM_TTL_SECS)?;
        Ok(stream)
    }

    /// Snapshot of the built-in direct sources.
    pub fn source_health(&self) -> Vec<SourceHealth> {
        let signed_in = self.client.has_youtube_auth();
        let youtube = |account: bool| SourceHealth {
            name: "youtube".to_string(),
            kind: if account { "account" } else { "optional" }.to_string(),
            available: true,
            failures: 0,
            last_error: None,
        };
        let mut sources = Vec::with_capacity(4);
        if signed_in {
            sources.push(youtube(true));
        }
        sources.push(SourceHealth {
            name: "jiosaavn".to_string(),
            kind: "320kbps".to_string(),
            available: true,
            failures: 0,
            last_error: None,
        });
        sources.push(SourceHealth {
            name: "audius".to_string(),
            kind: "public".to_string(),
            available: true,
            failures: 0,
            last_error: None,
        });
        sources.push(SourceHealth {
            name: "soundcloud".to_string(),
            kind: "public".to_string(),
            available: true,
            failures: 0,
            last_error: None,
        });
        if !signed_in {
            sources.push(youtube(false));
        }
        sources
    }

    /// Loads recommended tracks for the current queue, caching the list.
    /// YouTube Music's auto-radio (`RDAMVM…`) is used first when the YouTube
    /// source is enabled; enabled built-in catalogs top up or stand in when
    /// YouTube is disabled or returns too few tracks.
    pub fn related_tracks(
        &self,
        track_id: &str,
        title: &str,
        artist: &str,
        language: Option<&str>,
        limit: Option<u32>,
    ) -> CoreResult<Vec<Track>> {
        let track_id = track_id.trim();
        validate_video_id(track_id)?;
        let sources = self.sources_snapshot();
        if !sources.any() {
            return Err(CoreError::NotFound("no audio sources enabled".into()));
        }
        let limit = limit.unwrap_or(20).clamp(1, MAX_RELATED_LIMIT) as usize;
        let build_limit = MAX_RELATED_LIMIT as usize;
        // When a default audio source is forced (non-Auto), recommendations
        // must stay playable through that source: YouTube default uses only
        // YouTube Music radio; a catalog default uses only that catalog radio.
        let preferred = self.preferred_source().filter(|name| sources.is_enabled(name));
        let prefer_youtube_radio = sources.youtube
            && preferred.as_deref().map_or(true, |name| name == "youtube");
        // Cache the full recommendation list once; requests with different
        // limits share it and truncate on read. v5 includes the preferred source.
        let cache_key = format!(
            "related:v5:{}:{}:{}:{}:{}:{}",
            preferred.as_deref().unwrap_or("auto"),
            self.language,
            self.region,
            track_id,
            title.trim().to_lowercase(),
            artist.trim().to_lowercase()
        );
        if let Some(mut cached) = self.cache.get_json::<Vec<Track>>(&cache_key)? {
            cached.truncate(limit);
            return Ok(cached);
        }

        let mut tracks: Vec<Track> = Vec::new();
        let mut seen: std::collections::HashSet<String> = std::collections::HashSet::new();
        let mut errors: Vec<String> = Vec::new();

        // YouTube Music radio first: tailored to the exact seed video id with
        // playable metadata (video id, artist, duration, artwork).
        if prefer_youtube_radio {
            match self.client.related(track_id) {
                Ok(response) => match parse_related(&response, track_id, build_limit) {
                    Ok(found) => {
                        for item in found {
                            if !seen.insert(item.title.trim().to_lowercase()) {
                                continue;
                            }
                            tracks.push(item);
                            if tracks.len() >= build_limit {
                                break;
                            }
                        }
                    }
                    Err(err) => errors.push(format!("youtube: {err}")),
                },
                Err(err) => errors.push(format!("youtube: {err}")),
            }
        }

        // Enabled catalog graphs top up the queue (or serve it fully when
        // YouTube is switched off). Audius goes first for Audius seed ids,
        // SoundCloud for numeric ids, otherwise JioSaavn.
        let audius_first = trk0_sources::audius::looks_like_track_id(track_id);
        let soundcloud_first = trk0_sources::soundcloud::looks_like_track_id(track_id);
        let catalog_order: [&str; 3] = if soundcloud_first {
            ["soundcloud", "jiosaavn", "audius"]
        } else if audius_first {
            ["audius", "jiosaavn", "soundcloud"]
        } else {
            ["jiosaavn", "audius", "soundcloud"]
        };
        for source in catalog_order {
            let enabled = match source {
                "jiosaavn" => sources.jiosaavn,
                "audius" => sources.audius,
                "soundcloud" => sources.soundcloud,
                _ => false,
            };
            // A forced default source restricts recommendations to that source.
            if let Some(pref) = preferred.as_deref() {
                if pref == "youtube" || pref != source {
                    continue;
                }
            }
            // YouTube radio returns ~49 rows, so do not pay for catalog
            // radio requests when it already covers the requested limit.
            if tracks.len() >= build_limit
                || (prefer_youtube_radio && tracks.len() >= limit)
            {
                break;
            }
            if !enabled {
                continue;
            }
            match source {
                "jiosaavn" => {
                    match self
                        .saavn
                        .related_tracks(track_id, title, artist, language, build_limit)
                    {
                        Ok(found) => {
                            for item in found {
                                if tracks.len() >= build_limit {
                                    break;
                                }
                                if !seen.insert(item.title.trim().to_lowercase()) {
                                    continue;
                                }
                                tracks.push(Track {
                                    id: item.id,
                                    title: item.title,
                                    artist: item.artist,
                                    album: item.album,
                                    duration_ms: item.duration_ms,
                                    thumbnail_url: item.thumbnail_url,
                                    artist_id: None,
                                    album_id: None,
                                    genre: item.genre,
                                });
                            }
                        }
                        Err(err) => errors.push(format!("jiosaavn: {err}")),
                    }
                }
                "audius" => {
                    match self.audius.related_tracks(
                        track_id,
                        artist,
                        build_limit.saturating_sub(tracks.len()),
                    ) {
                        Ok(found) => {
                            for item in found {
                                if tracks.len() >= build_limit {
                                    break;
                                }
                                if !seen.insert(item.title.trim().to_lowercase()) {
                                    continue;
                                }
                                tracks.push(Track {
                                    id: item.id,
                                    title: item.title,
                                    artist: item.artist,
                                    album: None,
                                    duration_ms: item.duration_ms,
                                    thumbnail_url: item.thumbnail_url,
                                    artist_id: None,
                                    album_id: None,
                                    genre: item.genre,
                                });
                            }
                        }
                        Err(err) => errors.push(format!("audius: {err}")),
                    }
                }
                _ => match self.soundcloud.related_tracks(
                    track_id,
                    title,
                    artist,
                    build_limit.saturating_sub(tracks.len()),
                ) {
                    Ok(found) => {
                        for item in found {
                            if tracks.len() >= build_limit {
                                break;
                            }
                            if !seen.insert(item.title.trim().to_lowercase()) {
                                continue;
                            }
                            tracks.push(Track {
                                id: item.id,
                                title: item.title,
                                artist: item.artist,
                                album: None,
                                duration_ms: item.duration_ms,
                                thumbnail_url: item.thumbnail_url,
                                artist_id: None,
                                album_id: None,
                                genre: item.genre,
                            });
                        }
                    }
                    Err(err) => errors.push(format!("soundcloud: {err}")),
                },
            }
        }

        if tracks.is_empty() {
            let detail = if errors.is_empty() {
                "no recommendation source matched".to_string()
            } else {
                errors.join("; ")
            };
            return Err(CoreError::NotFound(format!(
                "no recommendations for `{track_id}` ({detail})"
            )));
        }
        tracks.truncate(build_limit);
        self.cache.put_json(&cache_key, &tracks, RELATED_TTL_SECS)?;
        tracks.truncate(limit);
        Ok(tracks)
    }

    /// Invalidates a cached stream for `track_id` so a retry re-resolves it.
    pub fn invalidate_stream_cache(&self, track_id: &str) -> CoreResult<()> {
        let track_id = track_id.trim();
        if track_id.is_empty() {
            return Ok(());
        }
        self.cache.delete_stream(track_id)?;
        // Escape LIKE wildcards so an id can never widen the delete pattern.
        let escaped = track_id
            .replace('\\', "\\\\")
            .replace('%', "\\%")
            .replace('_', "\\_");
        self.cache.delete_json_like(&format!("source:%:{escaped}:%"))?;
        Ok(())
    }

    /// Downloads using the best available built-in source (JioSaavn / Audius /
    /// SoundCloud). SoundCloud HLS streams are assembled into one MP4 file.
    #[allow(clippy::too_many_arguments)]
    pub fn download_best_track(
        &self,
        track_id: &str,
        title: &str,
        artist: &str,
        duration_ms: Option<i64>,
        prefer_lossless: bool,
        prefer_320: bool,
        dest_path: &str,
    ) -> CoreResult<DownloadInfo> {
        self.download_best_track_with_source(
            track_id,
            title,
            artist,
            duration_ms,
            prefer_lossless,
            prefer_320,
            dest_path,
            None,
        )
    }

    /// Like [`Engine::download_best_track`], with a per-track source override.
    #[allow(clippy::too_many_arguments)]
    pub fn download_best_track_with_source(
        &self,
        track_id: &str,
        title: &str,
        artist: &str,
        duration_ms: Option<i64>,
        prefer_lossless: bool,
        prefer_320: bool,
        dest_path: &str,
        source: Option<&str>,
    ) -> CoreResult<DownloadInfo> {
        let stream = self.resolve_download_stream_with_source(
            track_id,
            title,
            artist,
            duration_ms,
            prefer_lossless,
            prefer_320,
            source,
        )?;
        self.download_stream(track_id, &stream, dest_path)
    }

    /// Fetches the media URL, retrying once on transient failures (network
    /// drop, 429, 5xx) so a flaky mobile connection does not fail a download.
    fn fetch_download_response(&self, url: &str) -> CoreResult<reqwest::blocking::Response> {
        let mut last_error: Option<CoreError> = None;
        for attempt in 0..2 {
            if attempt > 0 {
                std::thread::sleep(std::time::Duration::from_millis(400));
            }
            match self.media_http.get(url).send() {
                Ok(response) if response.status().is_success() => return Ok(response),
                Ok(response) => {
                    let status = response.status().as_u16();
                    let retryable = status == 429 || (500..600).contains(&status);
                    let error = CoreError::Http {
                        status,
                        retryable,
                        message: format!("media download returned HTTP {status}"),
                    };
                    if !retryable {
                        return Err(error);
                    }
                    last_error = Some(error);
                }
                Err(err) => last_error = Some(CoreError::Network(err.to_string())),
            }
        }
        Err(last_error.unwrap_or_else(|| CoreError::Network("media download failed".into())))
    }

    /// Fetches a text body (HLS playlist) with the same retry policy as media.
    fn fetch_download_text(&self, url: &str) -> CoreResult<String> {
        let mut last_error: Option<CoreError> = None;
        for attempt in 0..2 {
            if attempt > 0 {
                std::thread::sleep(std::time::Duration::from_millis(400));
            }
            match self.media_http.get(url).send() {
                Ok(mut response) if response.status().is_success() => {
                    let mut buffer = Vec::new();
                    response
                        .by_ref()
                        .take(MAX_HLS_PLAYLIST_BYTES + 1)
                        .read_to_end(&mut buffer)
                        .map_err(|e| CoreError::Io(format!("failed to read playlist: {e}")))?;
                    if buffer.len() as u64 > MAX_HLS_PLAYLIST_BYTES {
                        return Err(CoreError::Io("HLS playlist is too large".into()));
                    }
                    return Ok(String::from_utf8_lossy(&buffer).into_owned());
                }
                Ok(response) => {
                    let status = response.status().as_u16();
                    let retryable = status == 429 || (500..600).contains(&status);
                    let error = CoreError::Http {
                        status,
                        retryable,
                        message: format!("HLS playlist returned HTTP {status}"),
                    };
                    if !retryable {
                        return Err(error);
                    }
                    last_error = Some(error);
                }
                Err(err) => last_error = Some(CoreError::Network(err.to_string())),
            }
        }
        Err(last_error.unwrap_or_else(|| CoreError::Network("HLS playlist failed".into())))
    }

    /// Downloads an HLS track by concatenating its init segment and media
    /// segments into one fragmented MP4 (`init.mp4` + `data*.m4s`). The
    /// player and the lyrics tagger both accept the result.
    fn download_hls_stream(
        &self,
        playlist_url: &str,
        partial: &Path,
        destination: &Path,
    ) -> CoreResult<i64> {
        let text = self.fetch_download_text(playlist_url)?;
        let playlist = match trk0_sources::soundcloud::parse_hls_playlist(&text) {
            Some(playlist) => playlist,
            None => {
                let variant = trk0_sources::soundcloud::parse_hls_variant(&text)
                    .ok_or_else(|| CoreError::Io("HLS playlist has no segments".into()))?;
                let variant_text = self.fetch_download_text(&variant)?;
                trk0_sources::soundcloud::parse_hls_playlist(&variant_text)
                    .ok_or_else(|| CoreError::Io("HLS variant playlist has no segments".into()))?
            }
        };

        let mut urls = Vec::with_capacity(playlist.segments.len() + 1);
        if let Some(init_url) = playlist.init_url {
            urls.push(init_url);
        }
        urls.extend(playlist.segments);

        let mut file = File::create(partial)
            .map_err(|e| CoreError::Io(format!("failed to create download file: {e}")))?;
        let mut total: u64 = 0;
        for url in urls {
            let mut response = self.fetch_download_response(&url)?;
            let remaining = MAX_DOWNLOAD_BYTES.saturating_sub(total);
            let mut limited = (&mut response).take(remaining + 1);
            let copied = std::io::copy(&mut limited, &mut file)
                .map_err(|e| CoreError::Io(format!("download failed: {e}")))?;
            total = total.saturating_add(copied);
            if total > MAX_DOWNLOAD_BYTES {
                return Err(CoreError::Io(format!(
                    "download exceeded {} bytes",
                    MAX_DOWNLOAD_BYTES
                )));
            }
        }
        if total == 0 {
            return Err(CoreError::Io("download produced an empty file".into()));
        }
        file.flush()
            .map_err(|e| CoreError::Io(format!("failed to flush download: {e}")))?;
        file.sync_all()
            .map_err(|e| CoreError::Io(format!("failed to sync download: {e}")))?;
        drop(file);
        fs::rename(partial, destination)
            .map_err(|e| CoreError::Io(format!("failed to finalize download: {e}")))?;
        i64::try_from(total).map_err(|_| CoreError::Io("download size overflow".into()))
    }

    fn download_stream(
        &self,
        track_id: &str,
        stream: &StreamInfo,
        dest_path: &str,
    ) -> CoreResult<DownloadInfo> {
        let track_id = track_id.trim();
        validate_video_id(track_id)?;
        if dest_path.trim().is_empty() {
            return Err(CoreError::InvalidInput("destination path is empty".into()));
        }

        let destination = PathBuf::from(dest_path);
        if let Some(parent) = destination.parent() {
            if !parent.as_os_str().is_empty() {
                fs::create_dir_all(parent).map_err(|e| {
                    CoreError::Io(format!("failed to create download directory: {e}"))
                })?;
            }
        }

        let partial = partial_path(&destination);
        let _ = fs::remove_file(&partial);

        let is_hls = stream
            .url
            .split('?')
            .next()
            .map(|path| path.ends_with(".m3u8"))
            .unwrap_or(false);
        let result = if is_hls {
            self.download_hls_stream(&stream.url, &partial, &destination)
        } else {
            (|| -> CoreResult<i64> {
            if !stream.url.starts_with("https://") {
                return Err(CoreError::InvalidInput(
                    "media URLs must use https".into(),
                ));
            }
            let mut response = self.fetch_download_response(&stream.url)?;
            let expected = response.content_length();
            if let Some(expected) = expected {
                if expected > MAX_DOWNLOAD_BYTES {
                    return Err(CoreError::Io(format!(
                        "download too large ({expected} bytes)"
                    )));
                }
            }

            let mut file = File::create(&partial)
                .map_err(|e| CoreError::Io(format!("failed to create download file: {e}")))?;
            let mut limited = (&mut response).take(MAX_DOWNLOAD_BYTES + 1);
            let bytes = std::io::copy(&mut limited, &mut file)
                .map_err(|e| CoreError::Io(format!("download failed: {e}")))?;
            if bytes > MAX_DOWNLOAD_BYTES {
                return Err(CoreError::Io(format!(
                    "download exceeded {} bytes",
                    MAX_DOWNLOAD_BYTES
                )));
            }
            file.flush()
                .map_err(|e| CoreError::Io(format!("failed to flush download: {e}")))?;
            file.sync_all()
                .map_err(|e| CoreError::Io(format!("failed to sync download: {e}")))?;
            drop(file);

            if let Some(expected) = expected {
                if bytes != expected {
                    return Err(CoreError::Io(format!(
                        "incomplete download: got {bytes} bytes, expected {expected}"
                    )));
                }
            }
            if bytes == 0 {
                return Err(CoreError::Io("download produced an empty file".into()));
            }
            fs::rename(&partial, &destination)
                .map_err(|e| CoreError::Io(format!("failed to finalize download: {e}")))?;
            i64::try_from(bytes).map_err(|_| CoreError::Io("download size overflow".into()))
            })()
        };

        if result.is_err() {
            let _ = fs::remove_file(&partial);
        }

        let bytes = result?;
        Ok(DownloadInfo {
            track_id: track_id.to_string(),
            path: destination.to_string_lossy().into_owned(),
            bytes,
            source: stream.source.clone(),
        })
    }

    /// Stores a signed-in YouTube Music cookie and clears cached responses so
    /// the personalized home feed and YouTube playback take effect immediately.
    pub fn set_youtube_session(
        &self,
        cookie: &str,
        visitor_data: Option<&str>,
        data_sync_id: Option<&str>,
    ) -> CoreResult<()> {
        self.client
            .set_youtube_auth(cookie, visitor_data, data_sync_id)?;
        self.cache.clear()
    }

    /// Signs out of YouTube Music and clears cached responses.
    pub fn clear_youtube_session(&self) -> CoreResult<()> {
        self.client.clear_youtube_auth();
        self.cache.clear()
    }

    /// Whether a signed-in YouTube Music session is configured.
    pub fn has_youtube_session(&self) -> bool {
        self.client.has_youtube_auth()
    }

    /// Fetches YouTube Music timed (LRC) or plain lyrics for a video id.
    pub fn youtube_lyrics(&self, video_id: &str) -> CoreResult<Option<String>> {
        self.client.lyrics(video_id)
    }

    /// Returns the signed-in YouTube Music profile (name, handle, avatar URL).
    pub fn youtube_account(&self) -> CoreResult<YoutubeAccount> {
        if !self.client.has_youtube_auth() {
            return Err(CoreError::NotFound("not signed in to YouTube Music".into()));
        }
        let response = self.client.account()?;
        if let Some(account) = parse_account(&response) {
            return Ok(account);
        }
        if account_logged_out(&response) {
            return Err(CoreError::NotFound("YouTube session expired".into()));
        }
        Err(CoreError::Parse("YouTube account profile missing".into()))
    }

    /// Clears all cached search/home/stream entries.
    pub fn clear_cache(&self) -> CoreResult<()> {
        self.cache.clear()
    }

    /// Removes expired cache entries.
    pub fn prune_cache(&self) -> CoreResult<()> {
        self.cache.prune_expired()
    }

    /// Returns the current epoch seconds (tests/diagnostics).
    pub fn now_epoch_secs() -> i64 {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs() as i64)
            .unwrap_or(0)
    }
}

fn source_error_to_core(error: SourceError) -> CoreError {
    match error {
        SourceError::NotFound => CoreError::NotFound("no matching source track".into()),
        SourceError::Unavailable(message) => CoreError::Api(message),
        SourceError::InvalidResponse(message) => CoreError::Parse(message),
    }
}

fn truncate_search_results(results: &mut SearchResults, limit: usize) {
    results.tracks.truncate(limit);
    results.albums.truncate(limit);
    results.artists.truncate(limit);
    results.playlists.truncate(limit);
}

fn truncate_home_feed(feed: &mut HomeFeed, max_sections: usize, max_items: usize) {
    feed.sections.truncate(max_sections);
    for section in &mut feed.sections {
        section.items.truncate(max_items);
    }
}


fn partial_path(destination: &Path) -> PathBuf {
    let mut os = destination.as_os_str().to_os_string();
    os.push(".part");
    PathBuf::from(os)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "trk0-engine-test-{}-{}",
            name,
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn rejects_invalid_inputs_without_network() {
        let dir = temp_dir("validation");
        let engine = Engine::open(&dir).unwrap();

        assert!(matches!(
            engine.search("   ", None, None),
            Err(CoreError::InvalidInput(_))
        ));
        assert!(matches!(
            engine.search("x", Some("bogus"), None),
            Err(CoreError::InvalidInput(_))
        ));

        engine.clear_cache().unwrap();
        engine.prune_cache().unwrap();
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn truncates_lists_predictably() {
        let mut results = SearchResults {
            query: "q".into(),
            filter: "songs".into(),
            tracks: vec![],
            albums: vec![],
            artists: vec![],
            playlists: vec![],
        };
        let track = crate::models::Track {
            id: "a".into(),
            title: "t".into(),
            artist: "a".into(),
            album: None,
            duration_ms: None,
            thumbnail_url: None,
            artist_id: None,
            album_id: None,
            genre: None,
        };
        results.tracks = vec![track.clone(), track];
        truncate_search_results(&mut results, 1);
        assert_eq!(results.tracks.len(), 1);
    }

    #[test]
    fn source_health_lists_builtin_sources() {
        let dir = temp_dir("health");
        let engine = Engine::open(&dir).unwrap();

        let health = engine.source_health();
        assert_eq!(health.len(), 4);
        let youtube = health
            .iter()
            .find(|entry| entry.name == "youtube")
            .expect("youtube entry");
        assert_eq!(youtube.kind, "optional");
        assert_eq!(
            health.last().map(|entry| entry.name.as_str()),
            Some("youtube")
        );
        let saavn = health
            .iter()
            .find(|entry| entry.name == "jiosaavn")
            .expect("jiosaavn entry");
        assert_eq!(saavn.kind, "320kbps");
        assert!(saavn.available);
        let audius = health
            .iter()
            .find(|entry| entry.name == "audius")
            .expect("audius entry");
        assert_eq!(audius.kind, "public");
        assert!(audius.available);
        let soundcloud = health
            .iter()
            .find(|entry| entry.name == "soundcloud")
            .expect("soundcloud entry");
        assert_eq!(soundcloud.kind, "public");
        assert!(soundcloud.available);

        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn related_tracks_rejects_invalid_input() {
        let dir = temp_dir("related-invalid");
        let engine = Engine::open(&dir).unwrap();

        assert!(matches!(
            engine.related_tracks("../bad id", "Title", "Artist", None, None),
            Err(CoreError::InvalidInput(_))
        ));
        assert!(matches!(
            engine.related_tracks("   ", "Title", "Artist", None, Some(5)),
            Err(CoreError::InvalidInput(_))
        ));

        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn caches_resolved_streams_and_invalidates_them() {
        let dir = temp_dir("stream-cache");
        let engine = Engine::open(&dir).unwrap();
        let resolved = trk0_sources::ResolvedSource {
            url: "https://cdn.example/audio.mp4".into(),
            provider: "jiosaavn".into(),
            codec: "aac".into(),
            bitrate_kbps: Some(320),
            genre: Some("hindi".into()),
        };
        let key = "source:v5:auto:320:en:US:track123:42".to_string();
        let stream = engine
            .cache_resolved_stream(key.clone(), "track123", resolved)
            .unwrap();
        assert_eq!(stream.source, "jiosaavn");
        assert_eq!(stream.mime_type, "audio/mp4");
        assert_eq!(stream.bitrate_kbps, Some(320));
        assert_eq!(stream.genre.as_deref(), Some("hindi"));
        assert_eq!(stream.expires_in_seconds, Some(SOURCE_STREAM_TTL_SECS));
        assert!(engine
            .cache
            .get_json::<StreamInfo>(&key)
            .unwrap()
            .is_some());

        let mp3 = trk0_sources::ResolvedSource {
            url: "https://cdn.example/audio.mp3".into(),
            provider: "soundcloud".into(),
            codec: "mp3".into(),
            bitrate_kbps: Some(128),
            genre: None,
        };
        let mp3_stream = engine
            .cache_resolved_stream("source:v5:auto:fallback:en:US:track124:0".into(), "track124", mp3)
            .unwrap();
        assert_eq!(mp3_stream.mime_type, "audio/mpeg");

        engine.invalidate_stream_cache("track123").unwrap();
        assert!(engine
            .cache
            .get_json::<StreamInfo>(&key)
            .unwrap()
            .is_none());
        // Empty ids are a no-op, not an error.
        engine.invalidate_stream_cache("  ").unwrap();
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn id_shape_predicates_do_not_overlap() {
        assert!(trk0_sources::saavn::looks_like_song_id("fW-Mxsnu"));
        assert!(!trk0_sources::saavn::looks_like_song_id("6M5E9"));
        assert!(trk0_sources::audius::looks_like_track_id("6M5E9"));
        assert!(!trk0_sources::audius::looks_like_track_id("fW-Mxsnu"));
        assert!(!trk0_sources::audius::looks_like_track_id("dQw4w9WgXcQ"));
        assert!(trk0_sources::soundcloud::looks_like_track_id("803700937"));
        assert!(!trk0_sources::soundcloud::looks_like_track_id("fW-Mxsnu"));
    }

    #[test]
    fn resolve_best_stream_rejects_invalid_input() {
        let dir = temp_dir("best-invalid");
        let engine = Engine::open(&dir).unwrap();

        assert!(matches!(
            engine.resolve_best_stream("bad id", "Title", "Artist", None, true, true),
            Err(CoreError::InvalidInput(_))
        ));
        assert!(matches!(
            engine.resolve_best_stream("", "Title", "Artist", Some(1000), false, true),
            Err(CoreError::InvalidInput(_))
        ));
        assert!(matches!(
            engine.resolve_download_stream("bad id", "Title", "Artist", None, true, true),
            Err(CoreError::InvalidInput(_))
        ));

        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn source_toggles_gate_audio_and_recommendations() {
        let dir = temp_dir("source-toggles");
        let engine = Engine::open(&dir).unwrap();

        assert_eq!(
            engine.enabled_sources(),
            vec!["youtube", "jiosaavn", "audius", "soundcloud"]
        );
        engine
            .set_enabled_sources(&["JioSaavn".into(), "soundcloud".into()])
            .unwrap();
        assert_eq!(engine.enabled_sources(), vec!["jiosaavn", "soundcloud"]);
        assert!(engine.set_enabled_sources(&["bogus".into()]).is_err());
        assert_eq!(engine.enabled_sources(), vec!["jiosaavn", "soundcloud"]);

        engine.set_enabled_sources(&[]).unwrap();
        assert!(engine.enabled_sources().is_empty());
        assert!(matches!(
            engine.resolve_best_stream("dQw4w9WgXcQ", "Title", "Artist", None, false, false),
            Err(CoreError::NotFound(_))
        ));
        assert!(matches!(
            engine.related_tracks("dQw4w9WgXcQ", "Title", "Artist", None, Some(5)),
            Err(CoreError::NotFound(_))
        ));
        assert!(engine.youtube_account().is_err());

        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn preferred_and_per_track_sources_validate_and_gate() {
        let dir = temp_dir("preferred-sources");
        let engine = Engine::open(&dir).unwrap();

        engine.set_preferred_source(Some("jiosaavn")).unwrap();
        assert_eq!(engine.preferred_source().as_deref(), Some("jiosaavn"));
        assert!(engine.set_preferred_source(Some("bogus")).is_err());
        engine.set_preferred_source(None).unwrap();
        assert_eq!(engine.preferred_source(), None);

        engine
            .set_enabled_sources(&["youtube".into(), "audius".into()])
            .unwrap();
        assert!(engine.set_preferred_source(Some("jiosaavn")).is_err());
        engine.set_preferred_source(Some("audius")).unwrap();
        let sources = engine.sources_snapshot();
        assert_eq!(
            engine.effective_source(None, sources).unwrap().as_deref(),
            Some("audius")
        );
        assert_eq!(
            engine
                .effective_source(Some("auto"), sources)
                .unwrap()
                .as_deref(),
            Some("audius")
        );
        assert_eq!(
            engine
                .effective_source(Some("youtube"), sources)
                .unwrap()
                .as_deref(),
            Some("youtube")
        );
        assert!(matches!(
            engine.effective_source(Some("jiosaavn"), sources),
            Err(CoreError::InvalidInput(_))
        ));
        // Disabling the preferred source resets the default to automatic.
        engine.set_enabled_sources(&["youtube".into()]).unwrap();
        assert_eq!(engine.preferred_source(), None);

        let _ = fs::remove_dir_all(dir);
    }
}
