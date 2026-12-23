//! High-level engine facade used by the UniFFI bridge.

use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

use trk0_sources::lossless::{LosslessQuality, LosslessResolver, ProviderHealth};
use trk0_sources::relay::RelayServer;
use trk0_sources::saavn::SaavnClient;
use trk0_sources::SourceError;

use crate::cache::Cache;
use crate::error::{CoreError, CoreResult};
use crate::innertube::{
    parse_browse, parse_home, parse_related_tracks, parse_search, validate_video_id,
    InnerTubeClient, SearchFilter,
};
use crate::models::{
    DownloadInfo, HomeFeed, OnlineCollection, SearchResults, SourceHealth, StreamInfo, Track,
};

const SEARCH_TTL_SECS: i64 = 10 * 60;
const HOME_TTL_SECS: i64 = 15 * 60;
const DEFAULT_STREAM_TTL_SECS: i64 = 60 * 60;
/// Resolved direct-source streams are short-lived compared to YouTube URLs.
const SOURCE_STREAM_TTL_SECS: i64 = 240;
const RELATED_TTL_SECS: i64 = 10 * 60;
const MAX_SEARCH_LIMIT: usize = 100;
const MAX_HOME_SECTIONS: usize = 40;
const MAX_HOME_ITEMS: usize = 30;
const MAX_RELATED_LIMIT: u32 = 50;
/// Lossless stream hosts that throttle single connections, so playback must go
/// through the on-device loopback relay.
const RELAY_HOSTS: &[&str] = &["tracks.monochrome.st"];
/// Upper bound for a single downloaded track (200 MiB).
const MAX_DOWNLOAD_BYTES: u64 = 200 * 1024 * 1024;

/// Stateful TrK0 engine backed by SQLite cache and direct InnerTube calls.
pub struct Engine {
    client: InnerTubeClient,
    cache: Cache,
    language: String,
    region: String,
    saavn: SaavnClient,
    sources: LosslessResolver,
    /// Started on the first throttled-host stream request, never at open time.
    relay: Mutex<Option<Arc<RelayServer>>>,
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
        Ok(Self {
            client,
            cache,
            language: language.to_string(),
            region: region.to_string(),
            saavn: SaavnClient::new().map_err(source_error_to_core)?,
            sources: LosslessResolver::new().map_err(source_error_to_core)?,
            relay: Mutex::new(None),
        })
    }

    /// Client version string currently in use (diagnostics).
    pub fn client_version(&self) -> &str {
        self.client.client_version()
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
        let cache_key = format!("home:{}:{}", self.language, self.region);

        if let Some(mut cached) = self.cache.get_json::<HomeFeed>(&cache_key)? {
            truncate_home_feed(&mut cached, max_sections, max_items);
            return Ok(cached);
        }

        let response = self.client.home()?;
        let mut feed = parse_home(&response, MAX_HOME_SECTIONS, MAX_HOME_ITEMS)?;
        truncate_home_feed(&mut feed, max_sections, max_items);
        self.cache.put_json(&cache_key, &feed, HOME_TTL_SECS)?;
        Ok(feed)
    }

    /// Loads an album, artist, or playlist and its playable tracks.
    pub fn browse(&self, browse_id: &str, limit: Option<u32>) -> CoreResult<OnlineCollection> {
        let browse_id = browse_id.trim();
        if browse_id.is_empty() || browse_id.len() > 128 {
            return Err(CoreError::InvalidInput("invalid browse id".into()));
        }
        let limit = limit.unwrap_or(100).clamp(1, 500) as usize;
        let cache_key = format!("browse:{}:{}:{}", self.language, self.region, browse_id);

        if let Some(mut cached) = self.cache.get_json::<OnlineCollection>(&cache_key)? {
            cached.tracks.truncate(limit);
            return Ok(cached);
        }

        let response = self.client.browse(browse_id)?;
        let mut collection = parse_browse(browse_id, &response, limit)?;
        collection.tracks.truncate(limit);
        self.cache
            .put_json(&cache_key, &collection, SEARCH_TTL_SECS)?;
        Ok(collection)
    }

    /// Resolves the best direct audio stream for a track id.
    pub fn resolve_stream(&self, track_id: &str) -> CoreResult<StreamInfo> {
        let track_id = track_id.trim();
        validate_video_id(track_id)?;

        if let Some(cached) = self.cache.get_stream(track_id)? {
            return Ok(cached);
        }

        let stream = self.client.resolve_stream(track_id)?;
        let ttl = stream_ttl(&stream);
        self.cache.put_stream(&stream, ttl)?;
        Ok(stream)
    }

    /// Resolves the best available stream: lossless providers, then JioSaavn
    /// 320 kbps, then the InnerTube fallback. Direct-source results are cached
    /// per mode/locale for [`SOURCE_STREAM_TTL_SECS`].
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
    ) -> CoreResult<StreamInfo> {
        let track_id = track_id.trim();
        validate_video_id(track_id)?;

        let mode = match (prefer_lossless, prefer_320) {
            (true, true) => "lossless+320",
            (true, false) => "lossless",
            (false, true) => "320",
            (false, false) => "fallback",
        };
        let format = if prefer_mp4 { ":mp4" } else { "" };
        let cache_key = format!(
            "source:{mode}{format}:{}:{}:{track_id}",
            self.language, self.region
        );
        if let Some(cached) = self.cache.get_json::<StreamInfo>(&cache_key)? {
            return Ok(cached);
        }

        let duration_ms = duration_ms.filter(|ms| *ms > 0);
        let mut errors: Vec<String> = Vec::new();

        if prefer_lossless && !title.trim().is_empty() {
            match self
                .sources
                .resolve_best(title, artist, duration_ms, LosslessQuality::Lossless)
            {
                Ok(resolved) => {
                    let stream = self.lossless_stream(track_id, resolved)?;
                    self.cache
                        .put_json(&cache_key, &stream, SOURCE_STREAM_TTL_SECS)?;
                    return Ok(stream);
                }
                Err(err) => errors.push(format!("lossless: {err}")),
            }
        }

        // Built-in JioSaavn is always attempted (InnerTube's anonymous player
        // is frequently bot-gated); `prefer_320` only picks the 320-tier cap.
        if !title.trim().is_empty() {
            match self
                .saavn
                .resolve_by_metadata(title, artist, duration_ms, prefer_320)
            {
                Ok(resolved) => {
                    let stream = StreamInfo {
                        track_id: track_id.to_string(),
                        url: resolved.url,
                        mime_type: "audio/mp4".to_string(),
                        bitrate_kbps: resolved.bitrate_kbps.map(i64::from),
                        expires_in_seconds: Some(SOURCE_STREAM_TTL_SECS),
                        source: "jiosaavn".to_string(),
                        genre: resolved.genre,
                    };
                    self.cache
                        .put_json(&cache_key, &stream, SOURCE_STREAM_TTL_SECS)?;
                    return Ok(stream);
                }
                Err(err) => errors.push(format!("jiosaavn: {err}")),
            }
        }

        let fallback = if prefer_mp4 {
            self.client.resolve_stream_with_preference(track_id, true)
        } else {
            self.resolve_stream(track_id)
        };
        match fallback {
            Ok(stream) => {
                self.cache
                    .put_json(&cache_key, &stream, SOURCE_STREAM_TTL_SECS)?;
                Ok(stream)
            }
            Err(err) => {
                if errors.is_empty() {
                    Err(err)
                } else {
                    Err(CoreError::Api(format!(
                        "no stream for `{track_id}` ({}; innertube: {err})",
                        errors.join("; ")
                    )))
                }
            }
        }
    }

    /// Snapshot of the built-in direct sources and lossless provider health.
    pub fn source_health(&self) -> Vec<SourceHealth> {
        let mut health = Vec::new();
        health.extend(
            self.sources
                .health()
                .into_iter()
                .map(source_health_from_provider),
        );
        // JioSaavn has no breaker; report it as the always-attempted 320 source.
        health.push(SourceHealth {
            name: "jiosaavn".to_string(),
            kind: "320kbps".to_string(),
            available: true,
            failures: 0,
            last_error: None,
        });
        health
    }

    /// Loads related tracks (autoplay radio) for a track id, caching the list.
    pub fn related_tracks(&self, video_id: &str, limit: Option<u32>) -> CoreResult<Vec<Track>> {
        let video_id = video_id.trim();
        validate_video_id(video_id)?;
        let limit = limit.unwrap_or(20).clamp(1, MAX_RELATED_LIMIT) as usize;
        let cache_key = format!(
            "related:{}:{}:{video_id}:{limit}",
            self.language, self.region
        );
        if let Some(cached) = self.cache.get_json::<Vec<Track>>(&cache_key)? {
            return Ok(cached);
        }

        let response = self.client.next(video_id)?;
        let tracks = parse_related_tracks(video_id, &response, limit);
        self.cache.put_json(&cache_key, &tracks, RELATED_TTL_SECS)?;
        Ok(tracks)
    }

    /// Routes throttled lossless hosts through the on-device loopback relay.
    fn lossless_stream(
        &self,
        track_id: &str,
        resolved: trk0_sources::lossless::ResolvedLossless,
    ) -> CoreResult<StreamInfo> {
        let url = if needs_relay(&resolved.url) {
            self.relay_url(&resolved.url)?
        } else {
            resolved.url
        };
        let format = resolved.format.as_deref().unwrap_or_default();
        Ok(StreamInfo {
            track_id: track_id.to_string(),
            url,
            mime_type: mime_for_format(format).to_string(),
            bitrate_kbps: resolved.bitrate_kbps.map(i64::from),
            expires_in_seconds: Some(SOURCE_STREAM_TTL_SECS),
            source: format!("lossless:{}", resolved.provider),
            genre: None,
        })
    }

    fn relay_url(&self, target: &str) -> CoreResult<String> {
        let mut guard = self
            .relay
            .lock()
            .map_err(|_| CoreError::Api("relay lock poisoned".into()))?;
        if guard.is_none() {
            let server = RelayServer::start().map_err(source_error_to_core)?;
            *guard = Some(server);
        }
        let server = guard
            .as_ref()
            .ok_or_else(|| CoreError::Api("relay did not start".into()))?;
        Ok(server.relay_url(target))
    }

    /// Downloads a track's resolved stream to `dest_path` atomically.
    pub fn download_track(&self, track_id: &str, dest_path: &str) -> CoreResult<DownloadInfo> {
        let stream = self.resolve_stream(track_id.trim())?;
        self.download_stream(track_id, &stream, dest_path)
    }

    /// Downloads using the best available source (lossless / JioSaavn / InnerTube).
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
        let stream = self.resolve_download_stream(
            track_id,
            title,
            artist,
            duration_ms,
            prefer_lossless,
            prefer_320,
        )?;
        self.download_stream(track_id, &stream, dest_path)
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

        let result = (|| -> CoreResult<i64> {
            let mut response = self.client.get_media_stream(&stream.url)?;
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
        })();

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

fn source_health_from_provider(provider: ProviderHealth) -> SourceHealth {
    SourceHealth {
        name: provider.name,
        kind: "lossless".to_string(),
        available: provider.available,
        failures: i64::from(provider.failures),
        last_error: provider.last_error,
    }
}

/// True when the URL's host is a throttle-limited lossless host.
fn needs_relay(url: &str) -> bool {
    let host = url
        .split_once("://")
        .map(|(_, rest)| rest)
        .unwrap_or(url)
        .split('/')
        .next()
        .unwrap_or_default();
    let host = host
        .split(':')
        .next()
        .unwrap_or_default()
        .to_ascii_lowercase();
    RELAY_HOSTS
        .iter()
        .any(|candidate| host.ends_with(candidate))
}

fn mime_for_format(format: &str) -> &'static str {
    let format = format.to_ascii_lowercase();
    if format.contains("flac") {
        "audio/flac"
    } else if format.contains("mp3") {
        "audio/mpeg"
    } else if format.contains("m4a") || format.contains("aac") {
        "audio/mp4"
    } else {
        "application/octet-stream"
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

fn stream_ttl(stream: &StreamInfo) -> i64 {
    stream
        .expires_in_seconds
        .map(|seconds| (seconds - 60).max(30))
        .unwrap_or(DEFAULT_STREAM_TTL_SECS)
        .min(5 * 60 * 60)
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
        assert!(matches!(
            engine.resolve_stream("../bad id"),
            Err(CoreError::InvalidInput(_))
        ));
        assert!(matches!(
            engine.download_track("dQw4w9WgXcQ", " "),
            Err(CoreError::InvalidInput(_))
        ));
        assert!(matches!(
            engine.download_track("bad id", "/tmp/x"),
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
    fn source_health_lists_jiosaavn_and_lossless_providers() {
        let dir = temp_dir("health");
        let engine = Engine::open(&dir).unwrap();

        let health = engine.source_health();
        let saavn = health
            .iter()
            .find(|entry| entry.name == "jiosaavn")
            .expect("jiosaavn entry");
        assert_eq!(saavn.kind, "320kbps");
        assert!(saavn.available);
        assert_eq!(saavn.failures, 0);
        assert!(saavn.last_error.is_none());

        for provider in [
            "qobuzdl",
            "lastbabe",
            "monochrome",
            "deezer",
            "eljohnzc",
            "instable",
        ] {
            let entry = health
                .iter()
                .find(|entry| entry.name == provider)
                .unwrap_or_else(|| panic!("missing provider {provider}"));
            assert_eq!(entry.kind, "lossless");
            assert!(entry.failures >= 0);
        }

        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn related_tracks_rejects_invalid_input() {
        let dir = temp_dir("related-invalid");
        let engine = Engine::open(&dir).unwrap();

        assert!(matches!(
            engine.related_tracks("../bad id", None),
            Err(CoreError::InvalidInput(_))
        ));
        assert!(matches!(
            engine.related_tracks("   ", Some(5)),
            Err(CoreError::InvalidInput(_))
        ));

        let _ = fs::remove_dir_all(dir);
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
    fn maps_relay_hosts_and_mime_types() {
        assert!(needs_relay("https://tracks.monochrome.st/track/1"));
        assert!(needs_relay("https://tracks.monochrome.st:443/track/1?x=1"));
        assert!(!needs_relay("https://cdn.jiosaavn.com/a.mp4"));
        assert!(!needs_relay("https://example.test/tracks.monochrome.st/x"));

        assert_eq!(mime_for_format("flac"), "audio/flac");
        assert_eq!(mime_for_format("FLAC"), "audio/flac");
        assert_eq!(mime_for_format("mp3-320"), "audio/mpeg");
        assert_eq!(mime_for_format("audio/m4a"), "audio/mp4");
        assert_eq!(mime_for_format("aac"), "audio/mp4");
        assert_eq!(mime_for_format("ogg"), "application/octet-stream");
    }

    #[test]
    fn computes_stream_ttl_bounds() {
        let mut stream = StreamInfo {
            track_id: "a".into(),
            url: "https://example.test".into(),
            mime_type: "audio/webm".into(),
            bitrate_kbps: Some(160),
            expires_in_seconds: Some(3600),
            source: "innertube:VISIONOS".into(),
            genre: None,
        };
        assert_eq!(stream_ttl(&stream), 3540);
        stream.expires_in_seconds = Some(10);
        assert_eq!(stream_ttl(&stream), 30);
        stream.expires_in_seconds = Some(100_000);
        assert_eq!(stream_ttl(&stream), 5 * 60 * 60);
        stream.expires_in_seconds = None;
        assert_eq!(stream_ttl(&stream), DEFAULT_STREAM_TTL_SECS);
    }
}
