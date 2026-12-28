//! Plain data models returned by the engine and cached locally.

use serde::{Deserialize, Serialize};

/// A playable music track from YouTube Music.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Track {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub album: Option<String>,
    pub duration_ms: Option<i64>,
    pub thumbnail_url: Option<String>,
    pub artist_id: Option<String>,
    pub album_id: Option<String>,
    /// Language/genre label from the resolving source (JioSaavn language).
    #[serde(default)]
    pub genre: Option<String>,
}

/// An album result.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Album {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub year: Option<String>,
    pub thumbnail_url: Option<String>,
}

/// An artist result.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Artist {
    pub id: String,
    pub name: String,
    pub subtitle: Option<String>,
    pub thumbnail_url: Option<String>,
}

/// A playlist result.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Playlist {
    pub id: String,
    pub title: String,
    pub author: Option<String>,
    pub track_count: Option<i64>,
    pub thumbnail_url: Option<String>,
}

/// Combined search response. Only the list matching the requested filter is
/// populated for filtered searches; an empty filter may populate several.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SearchResults {
    pub query: String,
    pub filter: String,
    pub tracks: Vec<Track>,
    pub albums: Vec<Album>,
    pub artists: Vec<Artist>,
    pub playlists: Vec<Playlist>,
}

/// An opened album, artist, or playlist from YouTube Music.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OnlineCollection {
    pub id: String,
    pub title: String,
    pub subtitle: String,
    pub thumbnail_url: Option<String>,
    pub tracks: Vec<Track>,
    /// Extra shelves on artist/album pages (albums, singles, playlists, ...).
    #[serde(default)]
    pub sections: Vec<HomeSection>,
}

/// Home feed response.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HomeFeed {
    pub sections: Vec<HomeSection>,
}

/// One titled row of the home feed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HomeSection {
    pub title: String,
    pub items: Vec<HomeItem>,
}

/// A generic item in a home feed carousel (playlist, album, artist, track...).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HomeItem {
    pub id: String,
    pub title: String,
    pub subtitle: String,
    pub thumbnail_url: Option<String>,
    /// `track`, `album`, `artist`, `playlist`, or `browse`.
    pub kind: String,
    pub browse_id: Option<String>,
}

/// A resolved direct audio stream.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct StreamInfo {
    pub track_id: String,
    pub url: String,
    pub mime_type: String,
    pub bitrate_kbps: Option<i64>,
    /// Remaining validity of the stream URL from the time it was resolved.
    pub expires_in_seconds: Option<i64>,
    pub source: String,
    /// Language/genre label reported by the source that resolved this stream.
    #[serde(default)]
    pub genre: Option<String>,
}

/// Health snapshot for one built-in audio source provider.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SourceHealth {
    pub name: String,
    /// `320kbps` for JioSaavn, `public` for Audius.
    pub kind: String,
    pub available: bool,
    pub failures: i64,
    pub last_error: Option<String>,
}

/// Public profile of the signed-in YouTube Music account.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct YoutubeAccount {
    pub name: String,
    pub handle: Option<String>,
    pub avatar_url: Option<String>,
}

/// Result of downloading a track to local storage.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DownloadInfo {
    pub track_id: String,
    pub path: String,
    pub bytes: i64,
    pub source: String,
}
