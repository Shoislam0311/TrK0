//! High-level engine facade used by the UniFFI bridge.

use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use crate::cache::Cache;
use crate::error::{CoreError, CoreResult};
use crate::innertube::{
    parse_browse, parse_home, parse_search, validate_video_id, InnerTubeClient, SearchFilter,
};
use crate::models::{DownloadInfo, HomeFeed, OnlineCollection, SearchResults, StreamInfo};

const SEARCH_TTL_SECS: i64 = 10 * 60;
const HOME_TTL_SECS: i64 = 15 * 60;
const DEFAULT_STREAM_TTL_SECS: i64 = 60 * 60;
const MAX_SEARCH_LIMIT: usize = 100;
const MAX_HOME_SECTIONS: usize = 40;
const MAX_HOME_ITEMS: usize = 30;
/// Upper bound for a single downloaded track (200 MiB).
const MAX_DOWNLOAD_BYTES: u64 = 200 * 1024 * 1024;

/// Stateful TrK0 engine backed by SQLite cache and direct InnerTube calls.
pub struct Engine {
    client: InnerTubeClient,
    cache: Cache,
    language: String,
    region: String,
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
            self.language, self.region, filter.as_str(), normalized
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
        let max_sections = max_sections.unwrap_or(12).clamp(1, MAX_HOME_SECTIONS as u32) as usize;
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
        let cache_key = format!(
            "browse:{}:{}:{}",
            self.language, self.region, browse_id
        );

        if let Some(mut cached) = self.cache.get_json::<OnlineCollection>(&cache_key)? {
            cached.tracks.truncate(limit);
            return Ok(cached);
        }

        let response = self.client.browse(browse_id)?;
        let mut collection = parse_browse(browse_id, &response, limit)?;
        collection.tracks.truncate(limit);
        self.cache.put_json(&cache_key, &collection, SEARCH_TTL_SECS)?;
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

    /// Downloads a track's resolved stream to `dest_path` atomically.
    pub fn download_track(&self, track_id: &str, dest_path: &str) -> CoreResult<DownloadInfo> {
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

        let stream = self.resolve_stream(track_id)?;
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
            i64::try_from(bytes)
                .map_err(|_| CoreError::Io("download size overflow".into()))
        })();

        if result.is_err() {
            let _ = fs::remove_file(&partial);
        }

        let bytes = result?;
        Ok(DownloadInfo {
            track_id: track_id.to_string(),
            path: destination.to_string_lossy().into_owned(),
            bytes,
            source: stream.source,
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
        };
        results.tracks = vec![track.clone(), track];
        truncate_search_results(&mut results, 1);
        assert_eq!(results.tracks.len(), 1);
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
