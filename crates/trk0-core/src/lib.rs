//! TrK0 shared engine.
//!
//! M2: YouTube Music InnerTube client (search, home, browse, signed-in
//! `/player` resolution, lyrics), SQLite cache, and atomic track downloads.
//! Higher-level features (library sync, stats, scrobbling) land in later
//! milestones.

pub mod cache;
pub mod engine;
pub mod error;
pub mod http;
pub mod innertube;
pub mod models;
pub mod tags;

pub use engine::Engine;
pub use error::{CoreError, CoreResult};
pub use models::{
    Album, Artist, DownloadInfo, HomeFeed, HomeItem, HomeSection, OnlineCollection, Playlist,
    SearchResults, SourceHealth, StreamInfo, Track, YoutubeAccount,
};
pub use tags::embed_lyrics;

pub const ENGINE_NAME: &str = "trk0-core";

/// Returns the engine crate version.
pub fn engine_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

/// Bridge smoke-test call: returns a predictable response.
pub fn echo(input: &str) -> String {
    format!("{ENGINE_NAME}: {input}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn echo_prefixes_input() {
        assert_eq!(echo("hello"), "trk0-core: hello");
    }

    #[test]
    fn version_is_not_empty() {
        assert!(!engine_version().is_empty());
    }
}
