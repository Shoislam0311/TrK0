//! YouTube Music InnerTube API client and response parsers.

pub mod client;
pub mod parse;

pub use client::{validate_video_id, InnerTubeClient};
pub use parse::{
    account_logged_out, browse_section_more_links, browse_top_songs_link,
    home_continuation_token, is_artist_browse,
    parse_account, parse_browse, parse_browse_items, parse_home, parse_related, parse_search,
    BrowseMoreLink, SearchFilter,
};
