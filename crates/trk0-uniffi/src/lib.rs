//! UniFFI boundary for the TrK0 Rust engine.
//!
//! Generated Kotlin and Swift bindings are consumed by the thin React Native
//! module at `apps/mobile/modules/trk0-core` (Android) and the iOS Swift shell.
//! Keep this surface small, typed, and async-friendly.

use std::sync::Arc;

use trk0_core::{
    self as core, Album as CoreAlbum, Artist as CoreArtist, CoreError,
    DownloadInfo as CoreDownloadInfo, HomeFeed as CoreHomeFeed, HomeItem as CoreHomeItem,
    HomeSection as CoreHomeSection, OnlineCollection as CoreOnlineCollection,
    Playlist as CorePlaylist, SearchResults as CoreSearchResults, SourceHealth as CoreSourceHealth,
    StreamInfo as CoreStreamInfo, Track as CoreTrack, YoutubeAccount as CoreYoutubeAccount,
};

uniffi::setup_scaffolding!();

/// Bridge smoke-test: echoes a caller-provided string through the Rust engine.
#[uniffi::export]
pub fn echo(input: String) -> String {
    core::echo(&input)
}

/// Embeds lyrics in a downloaded audio file's primary lyrics tag.
#[uniffi::export]
pub fn embed_lyrics(path: String, lyrics: String) -> Result<(), EngineError> {
    core::embed_lyrics(&path, &lyrics).map_err(EngineError::from)
}

/// Returns the Rust engine version string.
#[uniffi::export]
pub fn engine_version() -> String {
    core::engine_version()
}

/// Returns the highest usable bitrate from a comma-separated `bitrate=url`
/// list, ignoring non-HTTPS entries. Used by bridge tests.
#[uniffi::export]
pub fn pick_highest_bitrate(links: Vec<String>) -> Option<u32> {
    let parsed: Vec<trk0_sources::QualityLink> = links
        .into_iter()
        .filter_map(|entry| {
            let (bitrate, url) = entry.split_once('=')?;
            Some(trk0_sources::QualityLink {
                bitrate_kbps: bitrate.trim().parse().ok()?,
                url: url.trim().to_string(),
            })
        })
        .collect();
    trk0_sources::pick_highest_quality(&parsed).map(|link| link.bitrate_kbps)
}

/// Error surfaced across the FFI boundary.
#[derive(Debug, Clone, uniffi::Error)]
#[uniffi(flat_error)]
pub enum EngineError {
    Network(String),
    Api(String),
    Parse(String),
    NotFound(String),
    Cache(String),
    InvalidInput(String),
    Io(String),
    Internal(String),
}

impl std::fmt::Display for EngineError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Network(message)
            | Self::Api(message)
            | Self::Parse(message)
            | Self::NotFound(message)
            | Self::Cache(message)
            | Self::InvalidInput(message)
            | Self::Io(message)
            | Self::Internal(message) => f.write_str(message),
        }
    }
}

impl From<CoreError> for EngineError {
    fn from(error: CoreError) -> Self {
        match error {
            CoreError::Network(message) => Self::Network(message),
            CoreError::Http {
                status, message, ..
            } => Self::Api(format!("HTTP {status}: {message}")),
            CoreError::Api(message) => Self::Api(message),
            CoreError::Parse(message) => Self::Parse(message),
            CoreError::NotFound(message) => Self::NotFound(message),
            CoreError::Cache(message) => Self::Cache(message),
            CoreError::InvalidInput(message) => Self::InvalidInput(message),
            CoreError::Io(message) => Self::Io(message),
        }
    }
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct Track {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub album: Option<String>,
    pub duration_ms: Option<i64>,
    pub thumbnail_url: Option<String>,
    pub artist_id: Option<String>,
    pub album_id: Option<String>,
    pub genre: Option<String>,
}

impl From<CoreTrack> for Track {
    fn from(track: CoreTrack) -> Self {
        Self {
            id: track.id,
            title: track.title,
            artist: track.artist,
            album: track.album,
            duration_ms: track.duration_ms,
            thumbnail_url: track.thumbnail_url,
            artist_id: track.artist_id,
            album_id: track.album_id,
            genre: track.genre,
        }
    }
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct Album {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub year: Option<String>,
    pub thumbnail_url: Option<String>,
}

impl From<CoreAlbum> for Album {
    fn from(album: CoreAlbum) -> Self {
        Self {
            id: album.id,
            title: album.title,
            artist: album.artist,
            year: album.year,
            thumbnail_url: album.thumbnail_url,
        }
    }
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct Artist {
    pub id: String,
    pub name: String,
    pub subtitle: Option<String>,
    pub thumbnail_url: Option<String>,
}

impl From<CoreArtist> for Artist {
    fn from(artist: CoreArtist) -> Self {
        Self {
            id: artist.id,
            name: artist.name,
            subtitle: artist.subtitle,
            thumbnail_url: artist.thumbnail_url,
        }
    }
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct Playlist {
    pub id: String,
    pub title: String,
    pub author: Option<String>,
    pub track_count: Option<i64>,
    pub thumbnail_url: Option<String>,
}

impl From<CorePlaylist> for Playlist {
    fn from(playlist: CorePlaylist) -> Self {
        Self {
            id: playlist.id,
            title: playlist.title,
            author: playlist.author,
            track_count: playlist.track_count,
            thumbnail_url: playlist.thumbnail_url,
        }
    }
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct SearchResults {
    pub query: String,
    pub filter: String,
    pub tracks: Vec<Track>,
    pub albums: Vec<Album>,
    pub artists: Vec<Artist>,
    pub playlists: Vec<Playlist>,
}

impl From<CoreSearchResults> for SearchResults {
    fn from(results: CoreSearchResults) -> Self {
        Self {
            query: results.query,
            filter: results.filter,
            tracks: results.tracks.into_iter().map(Track::from).collect(),
            albums: results.albums.into_iter().map(Album::from).collect(),
            artists: results.artists.into_iter().map(Artist::from).collect(),
            playlists: results.playlists.into_iter().map(Playlist::from).collect(),
        }
    }
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct HomeItem {
    pub id: String,
    pub title: String,
    pub subtitle: String,
    pub thumbnail_url: Option<String>,
    pub kind: String,
    pub browse_id: Option<String>,
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct HomeSection {
    pub title: String,
    pub items: Vec<HomeItem>,
}

impl From<CoreHomeItem> for HomeItem {
    fn from(item: CoreHomeItem) -> Self {
        Self {
            id: item.id,
            title: item.title,
            subtitle: item.subtitle,
            thumbnail_url: item.thumbnail_url,
            kind: item.kind,
            browse_id: item.browse_id,
        }
    }
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct HomeFeed {
    pub sections: Vec<HomeSection>,
}

impl From<CoreHomeSection> for HomeSection {
    fn from(section: CoreHomeSection) -> Self {
        Self {
            title: section.title,
            items: section.items.into_iter().map(HomeItem::from).collect(),
        }
    }
}

impl From<CoreHomeFeed> for HomeFeed {
    fn from(feed: CoreHomeFeed) -> Self {
        Self {
            sections: feed.sections.into_iter().map(HomeSection::from).collect(),
        }
    }
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct OnlineCollection {
    pub id: String,
    pub title: String,
    pub subtitle: String,
    pub thumbnail_url: Option<String>,
    pub tracks: Vec<Track>,
    pub sections: Vec<HomeSection>,
}

impl From<CoreOnlineCollection> for OnlineCollection {
    fn from(collection: CoreOnlineCollection) -> Self {
        Self {
            id: collection.id,
            title: collection.title,
            subtitle: collection.subtitle,
            thumbnail_url: collection.thumbnail_url,
            tracks: collection.tracks.into_iter().map(Track::from).collect(),
            sections: collection
                .sections
                .into_iter()
                .map(HomeSection::from)
                .collect(),
        }
    }
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct StreamInfo {
    pub track_id: String,
    pub url: String,
    pub mime_type: String,
    pub bitrate_kbps: Option<i64>,
    pub expires_in_seconds: Option<i64>,
    pub source: String,
    pub genre: Option<String>,
}

impl From<CoreStreamInfo> for StreamInfo {
    fn from(info: CoreStreamInfo) -> Self {
        Self {
            track_id: info.track_id,
            url: info.url,
            mime_type: info.mime_type,
            bitrate_kbps: info.bitrate_kbps,
            expires_in_seconds: info.expires_in_seconds,
            source: info.source,
            genre: info.genre,
        }
    }
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct DownloadInfo {
    pub track_id: String,
    pub path: String,
    pub bytes: i64,
    pub source: String,
}

impl From<CoreDownloadInfo> for DownloadInfo {
    fn from(info: CoreDownloadInfo) -> Self {
        Self {
            track_id: info.track_id,
            path: info.path,
            bytes: info.bytes,
            source: info.source,
        }
    }
}

/// Health snapshot for one built-in audio source provider.
#[derive(Debug, Clone, uniffi::Record)]
pub struct SourceHealth {
    pub name: String,
    /// `320kbps` for JioSaavn, `public` for Audius.
    pub kind: String,
    pub available: bool,
    pub failures: i64,
    pub last_error: Option<String>,
}

impl From<CoreSourceHealth> for SourceHealth {
    fn from(health: CoreSourceHealth) -> Self {
        Self {
            name: health.name,
            kind: health.kind,
            available: health.available,
            failures: health.failures,
            last_error: health.last_error,
        }
    }
}

/// Public profile of the signed-in YouTube Music account.
#[derive(Debug, Clone, uniffi::Record)]
pub struct YoutubeAccount {
    pub name: String,
    pub handle: Option<String>,
    pub avatar_url: Option<String>,
}

impl From<CoreYoutubeAccount> for YoutubeAccount {
    fn from(account: CoreYoutubeAccount) -> Self {
        Self {
            name: account.name,
            handle: account.handle,
            avatar_url: account.avatar_url,
        }
    }
}

/// Stateful TrK0 engine exposed to Kotlin/Swift.
#[derive(uniffi::Object)]
pub struct Engine {
    inner: core::Engine,
}

#[uniffi::export]
impl Engine {
    /// Opens the engine with its cache stored in `data_dir`.
    #[uniffi::constructor]
    pub fn new(
        data_dir: String,
        language: Option<String>,
        region: Option<String>,
    ) -> Result<Arc<Self>, EngineError> {
        let language = language.unwrap_or_else(|| "en".to_string());
        let region = region.unwrap_or_else(|| "US".to_string());
        let inner = core::Engine::open_with_locale(&data_dir, &language, &region)?;
        Ok(Arc::new(Self { inner }))
    }

    /// Client version string (diagnostics).
    pub fn client_version(&self) -> String {
        self.inner.client_version().to_string()
    }

    pub fn search(
        &self,
        query: String,
        filter: Option<String>,
        limit: Option<u32>,
    ) -> Result<SearchResults, EngineError> {
        let results = self.inner.search(&query, filter.as_deref(), limit)?;
        Ok(SearchResults::from(results))
    }

    pub fn home(
        &self,
        max_sections: Option<u32>,
        max_items: Option<u32>,
    ) -> Result<HomeFeed, EngineError> {
        let feed = self.inner.home(max_sections, max_items)?;
        Ok(HomeFeed::from(feed))
    }

    pub fn browse(
        &self,
        browse_id: String,
        limit: Option<u32>,
    ) -> Result<OnlineCollection, EngineError> {
        let collection = self.inner.browse(&browse_id, limit)?;
        Ok(OnlineCollection::from(collection))
    }

    /// Resolves the best stream from the built-in sources (JioSaavn, then Audius).
    pub fn resolve_best_stream(
        &self,
        track_id: String,
        title: String,
        artist: String,
        duration_ms: Option<i64>,
        prefer_lossless: bool,
        prefer_320: bool,
    ) -> Result<StreamInfo, EngineError> {
        let stream = self.inner.resolve_best_stream(
            &track_id,
            &title,
            &artist,
            duration_ms,
            prefer_lossless,
            prefer_320,
        )?;
        Ok(StreamInfo::from(stream))
    }

    /// Sets the global default audio source (None/"auto" = automatic).
    pub fn set_preferred_source(&self, source: Option<String>) -> Result<(), EngineError> {
        self.inner.set_preferred_source(source.as_deref())?;
        Ok(())
    }

    /// Global default audio source, or None when automatic.
    pub fn preferred_source(&self) -> Option<String> {
        self.inner.preferred_source()
    }

    /// Resolves the best stream with an optional per-track source override.
    #[allow(clippy::too_many_arguments)]
    pub fn resolve_best_stream_with_source(
        &self,
        track_id: String,
        title: String,
        artist: String,
        duration_ms: Option<i64>,
        prefer_lossless: bool,
        prefer_320: bool,
        source: Option<String>,
    ) -> Result<StreamInfo, EngineError> {
        let stream = self.inner.resolve_best_stream_with_source(
            &track_id,
            &title,
            &artist,
            duration_ms,
            prefer_lossless,
            prefer_320,
            source.as_deref(),
        )?;
        Ok(StreamInfo::from(stream))
    }

    /// Download-capable stream resolution with a per-track source override.
    #[allow(clippy::too_many_arguments)]
    pub fn resolve_download_stream_with_source(
        &self,
        track_id: String,
        title: String,
        artist: String,
        duration_ms: Option<i64>,
        prefer_lossless: bool,
        prefer_320: bool,
        source: Option<String>,
    ) -> Result<StreamInfo, EngineError> {
        let stream = self.inner.resolve_download_stream_with_source(
            &track_id,
            &title,
            &artist,
            duration_ms,
            prefer_lossless,
            prefer_320,
            source.as_deref(),
        )?;
        Ok(StreamInfo::from(stream))
    }

    /// Best stream for downloads from the built-in catalogs so
    /// the file can carry embedded lyrics.
    pub fn resolve_download_stream(
        &self,
        track_id: String,
        title: String,
        artist: String,
        duration_ms: Option<i64>,
        prefer_lossless: bool,
        prefer_320: bool,
    ) -> Result<StreamInfo, EngineError> {
        let stream = self.inner.resolve_download_stream(
            &track_id,
            &title,
            &artist,
            duration_ms,
            prefer_lossless,
            prefer_320,
        )?;
        Ok(StreamInfo::from(stream))
    }

    /// Built-in source health (YouTube, JioSaavn, Audius, SoundCloud).
    pub fn source_health(&self) -> Vec<SourceHealth> {
        self.inner
            .source_health()
            .into_iter()
            .map(SourceHealth::from)
            .collect()
    }

    /// Recommended queue tracks from YouTube Music radio and the enabled
    /// built-in catalogs.
    pub fn related_tracks(
        &self,
        track_id: String,
        title: String,
        artist: String,
        language: Option<String>,
        limit: Option<u32>,
    ) -> Result<Vec<Track>, EngineError> {
        let tracks = self
            .inner
            .related_tracks(&track_id, &title, &artist, language.as_deref(), limit)?;
        Ok(tracks.into_iter().map(Track::from).collect())
    }

    /// Stores a signed-in YouTube Music cookie (SAPISID + account cookies).
    pub fn set_youtube_session(
        &self,
        cookie: String,
        visitor_data: Option<String>,
        data_sync_id: Option<String>,
    ) -> Result<(), EngineError> {
        self.inner.set_youtube_session(
            &cookie,
            visitor_data.as_deref(),
            data_sync_id.as_deref(),
        )?;
        Ok(())
    }

    /// Signs out of YouTube Music.
    pub fn clear_youtube_session(&self) -> Result<(), EngineError> {
        self.inner.clear_youtube_session()?;
        Ok(())
    }

    /// Whether a signed-in YouTube Music session is configured.
    pub fn has_youtube_session(&self) -> bool {
        self.inner.has_youtube_session()
    }

    /// Fetches YouTube Music lyrics (timed LRC or plain text) for a video id.
    pub fn youtube_lyrics(&self, video_id: String) -> Result<Option<String>, EngineError> {
        Ok(self.inner.youtube_lyrics(&video_id)?)
    }

    /// Returns the signed-in YouTube Music profile (name, handle, avatar URL).
    pub fn youtube_account(&self) -> Result<YoutubeAccount, EngineError> {
        Ok(YoutubeAccount::from(self.inner.youtube_account()?))
    }

    /// Sets which audio sources may resolve streams and recommendations.
    pub fn set_enabled_sources(&self, sources: Vec<String>) -> Result<(), EngineError> {
        self.inner.set_enabled_sources(&sources)?;
        Ok(())
    }

    /// Enabled audio source identifiers in canonical order.
    pub fn enabled_sources(&self) -> Vec<String> {
        self.inner.enabled_sources()
    }

    /// Clears cached stream URLs for a track so a retry resolves fresh.
    pub fn invalidate_stream_cache(&self, track_id: String) -> Result<(), EngineError> {
        self.inner.invalidate_stream_cache(&track_id)?;
        Ok(())
    }

    /// Downloads using the best available built-in source (JioSaavn / Audius).
    #[allow(clippy::too_many_arguments)]
    pub fn download_best_track(
        &self,
        track_id: String,
        title: String,
        artist: String,
        duration_ms: Option<i64>,
        prefer_lossless: bool,
        prefer_320: bool,
        dest_path: String,
    ) -> Result<DownloadInfo, EngineError> {
        let info = self.inner.download_best_track(
            &track_id,
            &title,
            &artist,
            duration_ms,
            prefer_lossless,
            prefer_320,
            &dest_path,
        )?;
        Ok(DownloadInfo::from(info))
    }

    /// Like `download_best_track`, with a per-track source override.
    #[allow(clippy::too_many_arguments)]
    pub fn download_best_track_with_source(
        &self,
        track_id: String,
        title: String,
        artist: String,
        duration_ms: Option<i64>,
        prefer_lossless: bool,
        prefer_320: bool,
        dest_path: String,
        source: Option<String>,
    ) -> Result<DownloadInfo, EngineError> {
        let info = self.inner.download_best_track_with_source(
            &track_id,
            &title,
            &artist,
            duration_ms,
            prefer_lossless,
            prefer_320,
            &dest_path,
            source.as_deref(),
        )?;
        Ok(DownloadInfo::from(info))
    }

    pub fn clear_cache(&self) -> Result<(), EngineError> {
        self.inner.clear_cache()?;
        Ok(())
    }

    pub fn prune_cache(&self) -> Result<(), EngineError> {
        self.inner.prune_cache()?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn echo_roundtrip_through_bridge() {
        assert_eq!(echo("bridge".into()), "trk0-core: bridge");
    }

    #[test]
    fn highest_bitrate_via_bridge() {
        let links = vec![
            "96=https://cdn/96".to_string(),
            "320=https://cdn/320".to_string(),
            "999=http://insecure/999".to_string(),
        ];
        assert_eq!(pick_highest_bitrate(links), Some(320));
    }

    #[test]
    fn engine_constructor_reports_invalid_input() {
        let dir = std::env::temp_dir().join(format!(
            "trk0-ffi-test-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let engine = Engine::new(dir.to_string_lossy().into_owned(), None, None).unwrap();
        assert!(matches!(
            engine.search("   ".into(), None, None),
            Err(EngineError::InvalidInput(_))
        ));
        engine.clear_cache().unwrap();
        let _ = std::fs::remove_dir_all(dir);
    }
}
