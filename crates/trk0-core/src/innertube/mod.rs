//! YouTube Music InnerTube API client and response parsers.

pub mod client;
pub mod parse;

pub use client::{validate_video_id, InnerTubeClient};
pub use parse::{home_continuation_token, parse_browse, parse_home, parse_search, SearchFilter};
