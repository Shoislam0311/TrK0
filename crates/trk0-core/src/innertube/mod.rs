//! YouTube Music InnerTube API client and response parsers.

pub mod client;
pub mod parse;

pub use client::{validate_video_id, InnerTubeClient};
pub use parse::{
    parse_browse, parse_home, parse_related_tracks, parse_search, parse_stream,
    parse_stream_with_preference, SearchFilter,
};
