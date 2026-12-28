//! Parsers for InnerTube `/search`, `/browse` and `/next` responses.
//!
//! YouTube Music responses are deeply nested and use many renderer types. The
//! parsers below are intentionally tolerant: they locate known renderer keys
//! anywhere in the response tree, extract text from either `runs` or
//! `simpleText`, and skip malformed entries instead of failing a whole
//! response. Structural errors (HTTP/API failures, non-playable tracks) still
//! surface as typed engine errors.

use serde_json::Value;

use crate::error::{CoreError, CoreResult};
use crate::models::{
    Album, Artist, HomeFeed, HomeItem, HomeSection, OnlineCollection, Playlist, SearchResults,
    Track,
};

const MAX_SEARCH_ITEMS: usize = 200;
const MAX_SECTIONS: usize = 60;

/// Search filter selected by the caller.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SearchFilter {
    All,
    Songs,
    Albums,
    Artists,
    Playlists,
}

impl SearchFilter {
    /// Parses a user/FFI supplied filter string. Empty or unknown values fall
    /// back to `Songs`.
    pub fn parse(value: Option<&str>) -> CoreResult<Self> {
        match value
            .unwrap_or("songs")
            .trim()
            .to_ascii_lowercase()
            .as_str()
        {
            "" | "songs" | "song" | "tracks" | "track" => Ok(Self::Songs),
            "all" => Ok(Self::All),
            "albums" | "album" => Ok(Self::Albums),
            "artists" | "artist" => Ok(Self::Artists),
            "playlists" | "playlist" => Ok(Self::Playlists),
            other => Err(CoreError::InvalidInput(format!(
                "unknown search filter `{other}`"
            ))),
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::All => "all",
            Self::Songs => "songs",
            Self::Albums => "albums",
            Self::Artists => "artists",
            Self::Playlists => "playlists",
        }
    }

    /// Protobuf-encoded InnerTube search params for this filter.
    pub fn params(self) -> Option<&'static str> {
        match self {
            Self::All => None,
            Self::Songs => Some("EgWKAQIIAWoKEAkQBRAKEAMQBA=="),
            Self::Albums => Some("EgWKAQIYAWoKEAkQBRAKEAMQBA=="),
            Self::Artists => Some("EgWKAQIgAWoKEAkQBRAKEAMQBA=="),
            Self::Playlists => Some("EgWKAQIoAWoKEAkQBRAKEAMQBA=="),
        }
    }
}

/// Parses a search response into typed results.
pub fn parse_search(
    query: &str,
    filter: SearchFilter,
    response: &Value,
    limit: usize,
) -> CoreResult<SearchResults> {
    check_api_error(response)?;

    let limit = limit.clamp(1, 100);
    let mut renderers = Vec::new();
    collect_renderers(
        response,
        "musicResponsiveListItemRenderer",
        &mut renderers,
        MAX_SEARCH_ITEMS,
    );

    let mut results = SearchResults {
        query: query.to_string(),
        filter: filter.as_str().to_string(),
        tracks: Vec::new(),
        albums: Vec::new(),
        artists: Vec::new(),
        playlists: Vec::new(),
    };

    for renderer in renderers {
        match filter {
            SearchFilter::Songs => {
                if results.tracks.len() >= limit {
                    break;
                }
                if let Some(track) = parse_track(renderer) {
                    results.tracks.push(track);
                }
            }
            SearchFilter::Albums => {
                if results.albums.len() >= limit {
                    break;
                }
                if let Some(album) = parse_album(renderer) {
                    results.albums.push(album);
                }
            }
            SearchFilter::Artists => {
                if results.artists.len() >= limit {
                    break;
                }
                if let Some(artist) = parse_artist(renderer) {
                    results.artists.push(artist);
                }
            }
            SearchFilter::Playlists => {
                if results.playlists.len() >= limit {
                    break;
                }
                if let Some(playlist) = parse_playlist(renderer) {
                    results.playlists.push(playlist);
                }
            }
            SearchFilter::All => {
                if let Some(track) = parse_track(renderer) {
                    if results.tracks.len() < limit {
                        results.tracks.push(track);
                    }
                } else if let Some(album) = parse_album(renderer) {
                    if results.albums.len() < limit {
                        results.albums.push(album);
                    }
                } else if let Some(artist) = parse_artist(renderer) {
                    if results.artists.len() < limit {
                        results.artists.push(artist);
                    }
                } else if let Some(playlist) = parse_playlist(renderer) {
                    if results.playlists.len() < limit {
                        results.playlists.push(playlist);
                    }
                }
            }
        }
    }

    Ok(results)
}

/// Parses an album, artist, or playlist browse response into a playable
/// collection. Only `musicResponsiveListItemRenderer` rows are treated as
/// tracks (top songs, album tracks, and playlist entries).
pub fn parse_browse(
    browse_id: &str,
    response: &Value,
    limit: usize,
) -> CoreResult<OnlineCollection> {
    check_api_error(response)?;
    let limit = limit.clamp(1, 500);

    let header = find_first_renderer(
        response,
        &[
            "musicResponsiveHeaderRenderer",
            "musicEditablePlaylistDetailHeaderRenderer",
            "musicImmersiveHeaderRenderer",
            "musicDetailHeaderRenderer",
            "musicVisualHeaderRenderer",
        ],
        18,
    );

    let title = header
        .and_then(|h| h.get("title").and_then(text_from))
        .filter(|t| !t.is_empty())
        .unwrap_or_else(|| "YouTube Music".to_string());

    let subtitle = header
        .and_then(|h| {
            h.get("straplineTextOne")
                .and_then(text_from)
                .or_else(|| h.get("subtitle").and_then(text_from))
                .or_else(|| {
                    h.get("description")
                        .and_then(text_from)
                        .map(|d| truncate_chars(&d, 240))
                })
        })
        .unwrap_or_default();

    let thumbnail_url = header
        .and_then(pick_thumbnail)
        .or_else(|| pick_thumbnail(response));

    // Album pages place the artist in `straplineTextOne`; use it (or the
    // collection title) as a fallback for rows that omit artist metadata.
    let fallback_artist = header
        .and_then(|h| h.get("straplineTextOne").and_then(text_from))
        .unwrap_or_default();
    let looks_like_album = header
        .and_then(|h| h.get("subtitle").and_then(text_from))
        .map(|s| {
            let lower = s.to_ascii_lowercase();
            lower.starts_with("album") || lower.starts_with("single") || lower.starts_with("ep")
        })
        .unwrap_or(false);
    let fallback_album = looks_like_album.then_some(title.as_str());

    let mut renderers = Vec::new();
    collect_renderers(
        response,
        "musicResponsiveListItemRenderer",
        &mut renderers,
        limit,
    );

    let mut tracks = Vec::with_capacity(renderers.len());
    for renderer in renderers {
        if tracks.len() >= limit {
            break;
        }
        if let Some(mut track) = parse_track(renderer) {
            if track.artist.is_empty() && !fallback_artist.is_empty() {
                track.artist = fallback_artist.clone();
            }
            if track.album.is_none() {
                track.album = fallback_album.map(str::to_string);
            }
            if track.duration_ms.is_none() {
                track.duration_ms = duration_from_fixed_columns(renderer);
            }
            tracks.push(track);
        }
    }

    // Artist pages expose albums, singles, playlists and videos as carousel
    // shelves. Surface them so tapping an artist shows their whole catalog.
    let mut shelves = Vec::new();
    collect_shelves(response, &mut shelves, MAX_SECTIONS, 0);
    let mut sections = Vec::new();
    for shelf in shelves {
        if sections.len() >= 24 {
            break;
        }
        let title = shelf_title(shelf).unwrap_or_default();
        if title.is_empty() {
            continue;
        }
        let Some(contents) = shelf.get("contents").and_then(Value::as_array) else {
            continue;
        };
        let mut items = Vec::new();
        for raw in contents {
            if items.len() >= 20 {
                break;
            }
            let Some(renderer) = unwrap_item_renderer(raw) else {
                continue;
            };
            if let Some(item) = parse_home_item(renderer) {
                items.push(item);
            }
        }
        if !items.is_empty() {
            sections.push(HomeSection { title, items });
        }
    }

    Ok(OnlineCollection {
        id: browse_id.to_string(),
        title,
        subtitle,
        thumbnail_url,
        tracks,
        sections,
    })
}

/// Parses the YouTube Music home feed (`browseId=FEmusic_home`).
pub fn parse_home(
    response: &Value,
    max_sections: usize,
    max_items_per_section: usize,
) -> CoreResult<HomeFeed> {
    check_api_error(response)?;

    let max_sections = max_sections.clamp(1, MAX_SECTIONS);
    let max_items = max_items_per_section.clamp(1, 50);

    let mut shelves = Vec::new();
    collect_shelves(response, &mut shelves, MAX_SECTIONS, 0);

    let mut sections = Vec::new();
    for shelf in shelves {
        if sections.len() >= max_sections {
            break;
        }
        let title = shelf_title(shelf).unwrap_or_else(|| "For you".to_string());
        let Some(contents) = shelf.get("contents").and_then(Value::as_array) else {
            continue;
        };

        let mut items = Vec::new();
        for raw in contents {
            if items.len() >= max_items {
                break;
            }
            let Some(renderer) = unwrap_item_renderer(raw) else {
                continue;
            };
            if let Some(item) = parse_home_item(renderer) {
                items.push(item);
            }
        }

        if !items.is_empty() {
            sections.push(HomeSection { title, items });
        }
    }

    Ok(HomeFeed { sections })
}

/// Extracts the next home-feed continuation token from a browse response.
/// Handles both the initial `nextContinuationData` shape and modern
/// `continuationCommand.token` endpoints.
pub fn home_continuation_token(response: &Value) -> Option<String> {
    fn walk(value: &Value) -> Option<String> {
        match value {
            Value::Object(map) => {
                if let Some(token) = map
                    .get("continuationCommand")
                    .and_then(|command| command.get("token"))
                    .and_then(Value::as_str)
                {
                    if !token.trim().is_empty() {
                        return Some(token.trim().to_string());
                    }
                }
                if let Some(token) = map
                    .get("nextContinuationData")
                    .and_then(|data| data.get("continuation"))
                    .and_then(Value::as_str)
                {
                    if !token.trim().is_empty() {
                        return Some(token.trim().to_string());
                    }
                }
                for child in map.values() {
                    if let Some(found) = walk(child) {
                        return Some(found);
                    }
                }
                None
            }
            Value::Array(items) => items.iter().find_map(walk),
            _ => None,
        }
    }
    walk(response)
}

fn check_api_error(response: &Value) -> CoreResult<()> {
    let Some(error) = response.get("error") else {
        return Ok(());
    };
    let status = error
        .get("status")
        .and_then(Value::as_str)
        .unwrap_or("UNKNOWN");
    let message = error
        .pointer("/message")
        .and_then(Value::as_str)
        .unwrap_or("request failed");
    Err(CoreError::Api(format!("InnerTube {status}: {message}")))
}

fn unwrap_item_renderer(value: &Value) -> Option<&Value> {
    let object = value.as_object()?;
    for key in [
        "musicTwoRowItemRenderer",
        "musicResponsiveListItemRenderer",
        "musicMultiRowListItemRenderer",
        "musicCardShelfRenderer",
    ] {
        if let Some(renderer) = object.get(key) {
            if renderer.is_object() {
                return Some(renderer);
            }
        }
    }
    None
}

fn collect_renderers<'a>(
    value: &'a Value,
    target_key: &str,
    out: &mut Vec<&'a Value>,
    limit: usize,
) {
    fn walk<'a>(
        value: &'a Value,
        target_key: &str,
        out: &mut Vec<&'a Value>,
        limit: usize,
        depth: usize,
    ) {
        if out.len() >= limit || depth > 32 {
            return;
        }
        match value {
            Value::Object(map) => {
                if let Some(found) = map.get(target_key) {
                    if found.is_object() {
                        out.push(found);
                        return;
                    }
                }
                for child in map.values() {
                    walk(child, target_key, out, limit, depth + 1);
                }
            }
            Value::Array(items) => {
                for child in items {
                    walk(child, target_key, out, limit, depth + 1);
                }
            }
            _ => {}
        }
    }

    walk(value, target_key, out, limit, 0);
}

fn collect_shelves<'a>(value: &'a Value, out: &mut Vec<&'a Value>, limit: usize, depth: usize) {
    if out.len() >= limit || depth > 32 {
        return;
    }
    match value {
        Value::Object(map) => {
            let mut matched = false;
            for key in ["musicCarouselShelfRenderer", "musicShelfRenderer"] {
                if let Some(shelf) = map.get(key) {
                    if shelf.is_object() {
                        out.push(shelf);
                        matched = true;
                    }
                }
            }
            if matched {
                return;
            }
            for child in map.values() {
                collect_shelves(child, out, limit, depth + 1);
            }
        }
        Value::Array(items) => {
            for child in items {
                collect_shelves(child, out, limit, depth + 1);
            }
        }
        _ => {}
    }
}

fn shelf_title(shelf: &Value) -> Option<String> {
    let title = shelf
        .pointer("/header/musicCarouselShelfBasicHeaderRenderer/title")
        .and_then(text_from)
        .or_else(|| shelf.get("title").and_then(text_from))
        .or_else(|| {
            shelf
                .pointer("/header/musicShelfRenderer/title")
                .and_then(text_from)
        });
    title.filter(|t| !t.is_empty())
}

fn parse_home_item(renderer: &Value) -> Option<HomeItem> {
    let flex = flex_columns(renderer);
    let title = renderer
        .get("title")
        .and_then(text_from)
        .or_else(|| flex.first().and_then(|v| text_from(v)))
        .or_else(|| renderer.get("text").and_then(text_from))
        .filter(|t| !t.is_empty())?;

    let subtitle = renderer
        .get("subtitle")
        .and_then(text_from)
        .or_else(|| flex.get(1).and_then(|v| text_from(v)))
        .unwrap_or_default();

    let thumbnail_url = pick_thumbnail(renderer);
    let navigation = renderer.get("navigationEndpoint");

    let browse_id = navigation
        .and_then(|n| nested_str(n, &["browseEndpoint", "browseId"]))
        .map(str::to_string);
    let playlist_id = navigation
        .and_then(|n| nested_str(n, &["watchPlaylistEndpoint", "playlistId"]))
        .or_else(|| nested_str(renderer, &["playlistItemData", "playlistId"]))
        .map(str::to_string);
    let video_id = navigation
        .and_then(|n| nested_str(n, &["watchEndpoint", "videoId"]))
        .map(str::to_string)
        .or_else(|| find_video_id(renderer));

    if let Some(browse_id) = browse_id {
        let kind = classify_browse_id(&browse_id);
        let id = if kind == "playlist" {
            browse_id
                .strip_prefix("VL")
                .unwrap_or(&browse_id)
                .to_string()
        } else {
            browse_id.clone()
        };
        return Some(HomeItem {
            id,
            title,
            subtitle,
            thumbnail_url,
            kind: kind.to_string(),
            browse_id: Some(browse_id),
        });
    }

    if let Some(playlist_id) = playlist_id {
        let browse_id = format!("VL{playlist_id}");
        return Some(HomeItem {
            id: playlist_id,
            title,
            subtitle,
            thumbnail_url,
            kind: "playlist".to_string(),
            browse_id: Some(browse_id),
        });
    }

    if let Some(video_id) = video_id {
        return Some(HomeItem {
            id: video_id,
            title,
            subtitle,
            thumbnail_url,
            kind: "track".to_string(),
            browse_id: None,
        });
    }

    Some(HomeItem {
        id: title.clone(),
        title,
        subtitle,
        thumbnail_url,
        kind: "browse".to_string(),
        browse_id: None,
    })
}

fn classify_browse_id(browse_id: &str) -> &'static str {
    if browse_id.starts_with("MPRE") {
        "album"
    } else if browse_id.starts_with("UC") || browse_id.starts_with("MPSP") {
        "artist"
    } else if browse_id.starts_with("VL")
        || browse_id.starts_with("PL")
        || browse_id.starts_with("OLAK5uy_")
    {
        "playlist"
    } else {
        "browse"
    }
}

fn parse_track(renderer: &Value) -> Option<Track> {
    let id = find_video_id(renderer)?;
    let flex = flex_columns(renderer);
    let title = flex
        .first()
        .and_then(|v| text_from(v))
        .or_else(|| renderer.get("title").and_then(text_from))
        .filter(|t| !t.is_empty())?;

    let subtitle_value = flex.get(1).copied();
    let subtitle_text = subtitle_value.and_then(text_from).unwrap_or_default();
    let segments = strip_type_labels(split_segments(&subtitle_text));
    let mut duration_ms =
        duration_from_segments(&segments).or_else(|| duration_from_fixed_columns(renderer));

    // Collect runs from every flex column so layouts with separate artist /
    // album / plays columns (artist top songs) still resolve metadata.
    let all_runs: Vec<&Value> = flex.iter().flat_map(|text| runs_from(text)).collect();
    let artist_id = find_browse_id_in_runs(&all_runs, &["UC", "MPSP"]);
    let album_id = find_browse_id_in_runs(&all_runs, &["MPRE"]);
    let artist_from_run = run_text_for_browse(&all_runs, &["UC", "MPSP"]);
    let album_from_run = run_text_for_browse(&all_runs, &["MPRE"]);

    let content_segments: Vec<&String> = segments
        .iter()
        .filter(|segment| {
            parse_duration_token(segment).is_none() && !is_popularity_segment(segment)
        })
        .collect();
    // Multi-artist rows link each artist separately, so the first linked run
    // is only one credit. Keep the full artist segment when it contains it.
    let artist_segment = content_segments.first().map(|s| (*s).clone());
    let artist = match (artist_segment, artist_from_run) {
        (Some(segment), Some(run)) => {
            let run_lower = run.to_lowercase();
            if segment.to_lowercase().contains(run_lower.as_str()) {
                segment
            } else {
                run
            }
        }
        (None, Some(run)) => run,
        (segment, None) => segment.unwrap_or_default(),
    };
    let album = album_from_run.or_else(|| {
        content_segments
            .iter()
            .skip(1)
            .find(|segment| !is_popularity_segment(segment))
            .map(|s| (*s).clone())
    });

    if duration_ms.is_none() {
        let all_texts = flex.iter().filter_map(|v| text_from(v));
        duration_ms = all_texts
            .flat_map(|text| split_segments(&text))
            .find_map(|segment| parse_duration_token(&segment));
    }

    Some(Track {
        id,
        title,
        artist,
        album,
        duration_ms,
        thumbnail_url: pick_thumbnail(renderer),
        artist_id,
        album_id,
        genre: None,
    })
}

fn is_popularity_segment(segment: &str) -> bool {
    let lower = segment.to_ascii_lowercase();
    lower.ends_with(" plays")
        || lower.ends_with(" views")
        || lower.ends_with(" subscribers")
        || lower.contains("monthly audience")
}

fn duration_from_fixed_columns(renderer: &Value) -> Option<i64> {
    let fixed = renderer.get("fixedColumns")?.as_array()?;
    for column in fixed {
        let Some(fixed_renderer) = column.get("musicResponsiveListItemFixedColumnRenderer") else {
            continue;
        };
        let Some(text) = fixed_renderer.get("text").and_then(text_from) else {
            continue;
        };
        if let Some(duration) = parse_duration_token(&text) {
            return Some(duration);
        }
    }
    None
}

fn run_text_for_browse(runs: &[&Value], prefixes: &[&str]) -> Option<String> {
    for run in runs {
        let Some(id) = nested_str(run, &["navigationEndpoint", "browseEndpoint", "browseId"])
        else {
            continue;
        };
        if prefixes.iter().any(|prefix| id.starts_with(prefix)) {
            if let Some(text) = run.get("text").and_then(Value::as_str) {
                let trimmed = text.trim();
                if !trimmed.is_empty() {
                    return Some(trimmed.to_string());
                }
            }
        }
    }
    None
}

fn find_first_renderer<'a>(value: &'a Value, keys: &[&str], max_depth: usize) -> Option<&'a Value> {
    fn walk<'a>(
        value: &'a Value,
        keys: &[&str],
        max_depth: usize,
        depth: usize,
    ) -> Option<&'a Value> {
        if depth > max_depth {
            return None;
        }
        match value {
            Value::Object(map) => {
                for key in keys {
                    if let Some(found) = map.get(*key) {
                        if found.is_object() {
                            return Some(found);
                        }
                    }
                }
                for child in map.values() {
                    if let Some(found) = walk(child, keys, max_depth, depth + 1) {
                        return Some(found);
                    }
                }
                None
            }
            Value::Array(items) => {
                for child in items {
                    if let Some(found) = walk(child, keys, max_depth, depth + 1) {
                        return Some(found);
                    }
                }
                None
            }
            _ => None,
        }
    }
    walk(value, keys, max_depth, 0)
}

fn truncate_chars(input: &str, max_chars: usize) -> String {
    let mut iter = input.chars();
    let truncated: String = iter.by_ref().take(max_chars).collect();
    if iter.next().is_some() {
        format!("{truncated}…")
    } else {
        truncated
    }
}

fn parse_album(renderer: &Value) -> Option<Album> {
    let flex = flex_columns(renderer);
    let title = flex
        .first()
        .and_then(|v| text_from(v))
        .or_else(|| renderer.get("title").and_then(text_from))
        .filter(|t| !t.is_empty())?;
    let id = top_browse_id(renderer)
        .filter(|id| id.starts_with("MPRE"))
        .or_else(|| find_browse_id_with_prefix(renderer, "MPRE"))?;

    let subtitle_text = flex.get(1).and_then(|v| text_from(v)).unwrap_or_default();
    let segments = strip_type_labels(split_segments(&subtitle_text));
    let artist = segments.first().cloned().unwrap_or_default();
    let year = segments
        .iter()
        .find(|segment| segment.len() == 4 && segment.chars().all(|c| c.is_ascii_digit()))
        .cloned();

    Some(Album {
        id,
        title,
        artist,
        year,
        thumbnail_url: pick_thumbnail(renderer),
    })
}

fn parse_artist(renderer: &Value) -> Option<Artist> {
    let flex = flex_columns(renderer);
    let name = flex
        .first()
        .and_then(|v| text_from(v))
        .or_else(|| renderer.get("title").and_then(text_from))
        .filter(|t| !t.is_empty())?;
    let id = top_browse_id(renderer)
        .filter(|id| id.starts_with("UC") || id.starts_with("MPSP"))
        .or_else(|| find_browse_id_with_prefix(renderer, "UC"))
        .or_else(|| find_browse_id_with_prefix(renderer, "MPSP"))?;

    let subtitle_text = flex.get(1).and_then(|v| text_from(v)).unwrap_or_default();
    let segments = strip_type_labels(split_segments(&subtitle_text));
    let subtitle = segments.first().cloned();

    Some(Artist {
        id,
        name,
        subtitle,
        thumbnail_url: pick_thumbnail(renderer),
    })
}

fn parse_playlist(renderer: &Value) -> Option<Playlist> {
    let flex = flex_columns(renderer);
    let title = flex
        .first()
        .and_then(|v| text_from(v))
        .or_else(|| renderer.get("title").and_then(text_from))
        .filter(|t| !t.is_empty())?;
    let id = top_browse_id(renderer)
        .filter(|id| {
            id.starts_with("VL")
                || id.starts_with("PL")
                || id.starts_with("OLAK5uy_")
                || id.starts_with("RD")
        })
        .or_else(|| find_browse_id_with_prefix(renderer, "VL"))
        .or_else(|| find_browse_id_with_prefix(renderer, "PL"))
        .or_else(|| find_browse_id_with_prefix(renderer, "OLAK5uy_"))
        .or_else(|| {
            nested_str(
                renderer,
                &["navigationEndpoint", "watchPlaylistEndpoint", "playlistId"],
            )
            .map(str::to_string)
        })?;

    let subtitle_text = flex.get(1).and_then(|v| text_from(v)).unwrap_or_default();
    let segments = strip_type_labels(split_segments(&subtitle_text));
    let author = segments
        .iter()
        .find(|segment| track_count_in_text(segment).is_none())
        .cloned();
    let track_count = segments
        .iter()
        .find_map(|segment| track_count_in_text(segment));

    Some(Playlist {
        id,
        title,
        author,
        track_count,
        thumbnail_url: pick_thumbnail(renderer),
    })
}

fn flex_columns(renderer: &Value) -> Vec<&Value> {
    renderer
        .get("flexColumns")
        .and_then(Value::as_array)
        .map(|columns| {
            columns
                .iter()
                .filter_map(|column| {
                    column
                        .get("musicResponsiveListItemFlexColumnRenderer")
                        .and_then(|renderer| renderer.get("text"))
                })
                .collect()
        })
        .unwrap_or_default()
}

fn runs_from(value: &Value) -> Vec<&Value> {
    value
        .get("runs")
        .and_then(Value::as_array)
        .map(|runs| runs.iter().collect())
        .unwrap_or_default()
}

fn text_from(value: &Value) -> Option<String> {
    if let Some(text) = value.as_str() {
        let trimmed = text.trim();
        return (!trimmed.is_empty()).then(|| trimmed.to_string());
    }
    if let Some(text) = value.get("simpleText").and_then(Value::as_str) {
        let trimmed = text.trim();
        if !trimmed.is_empty() {
            return Some(trimmed.to_string());
        }
    }
    if let Some(runs) = value.get("runs").and_then(Value::as_array) {
        let joined: String = runs
            .iter()
            .filter_map(|run| run.get("text").and_then(Value::as_str))
            .collect();
        let trimmed = joined.trim();
        if !trimmed.is_empty() {
            return Some(trimmed.to_string());
        }
    }
    None
}

fn split_segments(text: &str) -> Vec<String> {
    text.split('•')
        .map(|segment| segment.trim().to_string())
        .filter(|segment| !segment.is_empty())
        .collect()
}

fn strip_type_labels(mut segments: Vec<String>) -> Vec<String> {
    const LABELS: &[&str] = &[
        "song",
        "video",
        "album",
        "single",
        "ep",
        "playlist",
        "community playlist",
        "featured playlist",
        "artist",
        "profile",
        "podcast",
        "episode",
        "upload",
        "autogenerated",
    ];
    while segments
        .first()
        .map(|segment| LABELS.contains(&segment.to_ascii_lowercase().as_str()))
        .unwrap_or(false)
    {
        segments.remove(0);
    }
    segments
}

fn parse_duration_token(token: &str) -> Option<i64> {
    let trimmed = token.trim();
    if !trimmed.contains(':') {
        return None;
    }
    let parts: Vec<&str> = trimmed.split(':').collect();
    if parts.len() < 2 || parts.len() > 3 {
        return None;
    }
    if parts
        .iter()
        .any(|part| part.is_empty() || !part.chars().all(|c| c.is_ascii_digit()))
    {
        return None;
    }
    let numbers: Vec<i64> = parts.iter().filter_map(|p| p.parse::<i64>().ok()).collect();
    if numbers.len() != parts.len() {
        return None;
    }
    let seconds = match numbers.as_slice() {
        [minutes, seconds] if *seconds < 60 => minutes * 60 + seconds,
        [hours, minutes, seconds] if *minutes < 60 && *seconds < 60 => {
            hours * 3600 + minutes * 60 + seconds
        }
        _ => return None,
    };
    Some(seconds * 1000)
}

fn duration_from_segments(segments: &[String]) -> Option<i64> {
    segments
        .iter()
        .find_map(|segment| parse_duration_token(segment))
}

fn track_count_in_text(text: &str) -> Option<i64> {
    let lower = text.to_ascii_lowercase();
    if !(lower.contains("song") || lower.contains("track")) {
        return None;
    }
    let digits: String = text.chars().filter(|c| c.is_ascii_digit()).collect();
    digits.parse::<i64>().ok()
}

fn top_browse_id(renderer: &Value) -> Option<String> {
    nested_str(
        renderer,
        &["navigationEndpoint", "browseEndpoint", "browseId"],
    )
    .or_else(|| nested_str(renderer, &["browseEndpoint", "browseId"]))
    .map(str::to_string)
}

fn find_browse_id_with_prefix(renderer: &Value, prefix: &str) -> Option<String> {
    fn walk(value: &Value, prefix: &str, depth: usize) -> Option<String> {
        if depth > 14 {
            return None;
        }
        match value {
            Value::Object(map) => {
                if let Some(candidate) = map.get("browseId").and_then(Value::as_str) {
                    if candidate.starts_with(prefix) {
                        return Some(candidate.to_string());
                    }
                }
                for child in map.values() {
                    if let Some(found) = walk(child, prefix, depth + 1) {
                        return Some(found);
                    }
                }
                None
            }
            Value::Array(items) => {
                for child in items {
                    if let Some(found) = walk(child, prefix, depth + 1) {
                        return Some(found);
                    }
                }
                None
            }
            _ => None,
        }
    }
    walk(renderer, prefix, 0)
}

fn find_browse_id_in_runs(runs: &[&Value], prefixes: &[&str]) -> Option<String> {
    for run in runs {
        if let Some(id) = nested_str(run, &["navigationEndpoint", "browseEndpoint", "browseId"]) {
            if prefixes.iter().any(|prefix| id.starts_with(prefix)) {
                return Some(id.to_string());
            }
        }
    }
    None
}

fn find_video_id(renderer: &Value) -> Option<String> {
    if let Some(id) = nested_str(renderer, &["playlistItemData", "videoId"]) {
        if !id.is_empty() {
            return Some(id.to_string());
        }
    }
    if let Some(id) = nested_str(
        renderer,
        &["playNavigationEndpoint", "watchEndpoint", "videoId"],
    ) {
        if !id.is_empty() {
            return Some(id.to_string());
        }
    }
    if let Some(id) = nested_str(
        renderer,
        &["navigationEndpoint", "watchEndpoint", "videoId"],
    ) {
        if !id.is_empty() {
            return Some(id.to_string());
        }
    }
    find_string_by_key(renderer, "videoId").filter(|id| !id.is_empty())
}

fn find_string_by_key(value: &Value, key: &str) -> Option<String> {
    fn walk(value: &Value, key: &str, depth: usize) -> Option<String> {
        if depth > 16 {
            return None;
        }
        match value {
            Value::Object(map) => {
                if let Some(found) = map.get(key).and_then(Value::as_str) {
                    if !found.is_empty() {
                        return Some(found.to_string());
                    }
                }
                for child in map.values() {
                    if let Some(found) = walk(child, key, depth + 1) {
                        return Some(found);
                    }
                }
                None
            }
            Value::Array(items) => {
                for child in items {
                    if let Some(found) = walk(child, key, depth + 1) {
                        return Some(found);
                    }
                }
                None
            }
            _ => None,
        }
    }
    walk(value, key, 0)
}

fn nested_str<'a>(value: &'a Value, path: &[&str]) -> Option<&'a str> {
    let mut current = value;
    for key in path {
        current = current.get(*key)?;
    }
    current.as_str()
}

fn pick_thumbnail(renderer: &Value) -> Option<String> {
    let thumbnails = find_thumbnails(renderer, 0)?;
    let mut best: Option<(i64, String)> = None;
    for thumb in thumbnails {
        let Some(url) = thumb.get("url").and_then(Value::as_str) else {
            continue;
        };
        let width = thumb.get("width").and_then(as_i64).unwrap_or(0);
        let height = thumb.get("height").and_then(as_i64).unwrap_or(0);
        let score = width.max(height).max(1);
        let normalized = normalize_thumbnail_url(url);
        if normalized.is_empty() {
            continue;
        }
        if best
            .as_ref()
            .map(|(best_score, _)| score > *best_score)
            .unwrap_or(true)
        {
            best = Some((score, normalized));
        }
    }
    best.map(|(_, url)| url)
}

fn find_thumbnails(value: &Value, depth: usize) -> Option<&Vec<Value>> {
    if depth > 12 {
        return None;
    }
    match value {
        Value::Object(map) => {
            if let Some(Value::Array(items)) = map.get("thumbnails") {
                if !items.is_empty() {
                    return Some(items);
                }
            }
            for child in map.values() {
                if let Some(found) = find_thumbnails(child, depth + 1) {
                    return Some(found);
                }
            }
            None
        }
        Value::Array(items) => {
            for child in items {
                if let Some(found) = find_thumbnails(child, depth + 1) {
                    return Some(found);
                }
            }
            None
        }
        _ => None,
    }
}

fn normalize_thumbnail_url(url: &str) -> String {
    let trimmed = url.trim();
    if trimmed.starts_with("https://") {
        trimmed.to_string()
    } else if let Some(rest) = trimmed.strip_prefix("//") {
        format!("https://{rest}")
    } else if trimmed.starts_with("http://") {
        format!("https://{}", &trimmed[7..])
    } else {
        String::new()
    }
}

fn as_i64(value: &Value) -> Option<i64> {
    value
        .as_i64()
        .or_else(|| value.as_u64().and_then(|v| i64::try_from(v).ok()))
        .or_else(|| value.as_str().and_then(|s| s.trim().parse::<i64>().ok()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn finds_home_continuation_tokens_in_both_shapes() {
        let legacy = json!({
            "contents": {
                "sectionListRenderer": {
                    "continuations": [{
                        "nextContinuationData": { "continuation": "4qmFsgLegacy" }
                    }]
                }
            }
        });
        assert_eq!(
            home_continuation_token(&legacy).as_deref(),
            Some("4qmFsgLegacy")
        );
        let modern = json!({
            "continuationContents": {
                "sectionListContinuation": {
                    "contents": [{
                        "continuationItemRenderer": {
                            "continuationEndpoint": {
                                "continuationCommand": { "token": "4qmFsgModern" }
                            }
                        }
                    }]
                }
            }
        });
        assert_eq!(
            home_continuation_token(&modern).as_deref(),
            Some("4qmFsgModern")
        );
        assert_eq!(home_continuation_token(&json!({ "contents": {} })), None);
    }

    fn sample_search_response() -> Value {
        json!({
            "contents": {
                "tabbedSearchResultsRenderer": {
                    "tabs": [{
                        "tabRenderer": {
                            "content": {
                                "sectionListRenderer": {
                                    "contents": [{
                                        "musicShelfRenderer": {
                                            "title": { "runs": [{ "text": "Songs" }] },
                                            "contents": [{
                                                "musicResponsiveListItemRenderer": {
                                                    "flexColumns": [
                                                        {
                                                            "musicResponsiveListItemFlexColumnRenderer": {
                                                                "text": { "runs": [{ "text": "Wonderwall" }] }
                                                            }
                                                        },
                                                        {
                                                            "musicResponsiveListItemFlexColumnRenderer": {
                                                                "text": {
                                                                    "runs": [
                                                                        {
                                                                            "text": "Oasis",
                                                                            "navigationEndpoint": {
                                                                                "browseEndpoint": { "browseId": "UCmMUZbaYdNH0bEd1PAlAqsA" }
                                                                            }
                                                                        },
                                                                        { "text": " • " },
                                                                        {
                                                                            "text": "Morning Glory",
                                                                            "navigationEndpoint": {
                                                                                "browseEndpoint": { "browseId": "MPREb_9nqEki4ZDpp" }
                                                                            }
                                                                        },
                                                                        { "text": " • " },
                                                                        { "text": "4:19" }
                                                                    ]
                                                                }
                                                            }
                                                        }
                                                    ],
                                                    "thumbnail": {
                                                        "musicThumbnailRenderer": {
                                                            "thumbnail": {
                                                                "thumbnails": [
                                                                    { "url": "https://img/60.jpg", "width": 60, "height": 60 },
                                                                    { "url": "https://img/544.jpg", "width": 544, "height": 544 }
                                                                ]
                                                            }
                                                        }
                                                    },
                                                    "playNavigationEndpoint": {
                                                        "watchEndpoint": { "videoId": "ZrOKjDZOtkA" }
                                                    }
                                                }
                                            }]
                                        }
                                    }]
                                }
                            }
                        }
                    }]
                }
            }
        })
    }

    #[test]
    fn parses_search_songs() {
        let response = sample_search_response();
        let results = parse_search("wonderwall", SearchFilter::Songs, &response, 20).unwrap();
        assert_eq!(results.filter, "songs");
        assert_eq!(results.tracks.len(), 1);
        let track = &results.tracks[0];
        assert_eq!(track.id, "ZrOKjDZOtkA");
        assert_eq!(track.title, "Wonderwall");
        assert_eq!(track.artist, "Oasis");
        assert_eq!(track.album.as_deref(), Some("Morning Glory"));
        assert_eq!(track.duration_ms, Some(259_000));
        assert_eq!(track.artist_id.as_deref(), Some("UCmMUZbaYdNH0bEd1PAlAqsA"));
        assert_eq!(track.album_id.as_deref(), Some("MPREb_9nqEki4ZDpp"));
        assert_eq!(track.thumbnail_url.as_deref(), Some("https://img/544.jpg"));
    }

    #[test]
    fn parses_search_albums_artists_playlists() {
        let response = json!({
            "contents": {
                "musicShelfRenderer": {
                    "contents": [
                        {
                            "musicResponsiveListItemRenderer": {
                                "flexColumns": [
                                    { "musicResponsiveListItemFlexColumnRenderer": { "text": { "runs": [{ "text": "Morning Glory" }] } } },
                                    { "musicResponsiveListItemFlexColumnRenderer": { "text": { "runs": [{ "text": "Album" }, { "text": " • " }, { "text": "Oasis" }, { "text": " • " }, { "text": "1995" }] } } }
                                ],
                                "navigationEndpoint": { "browseEndpoint": { "browseId": "MPREb_9nqEki4ZDpp" } },
                                "thumbnail": { "thumbnails": [{ "url": "https://img/a.jpg", "width": 100 }] }
                            }
                        },
                        {
                            "musicResponsiveListItemRenderer": {
                                "flexColumns": [
                                    { "musicResponsiveListItemFlexColumnRenderer": { "text": { "runs": [{ "text": "Oasis" }] } } },
                                    { "musicResponsiveListItemFlexColumnRenderer": { "text": { "runs": [{ "text": "Artist" }] } } }
                                ],
                                "navigationEndpoint": { "browseEndpoint": { "browseId": "UCmMUZbaYdNH0bEd1PAlAqsA" } }
                            }
                        },
                        {
                            "musicResponsiveListItemRenderer": {
                                "flexColumns": [
                                    { "musicResponsiveListItemFlexColumnRenderer": { "text": { "runs": [{ "text": "Britpop" }] } } },
                                    { "musicResponsiveListItemFlexColumnRenderer": { "text": { "runs": [{ "text": "Playlist" }, { "text": " • " }, { "text": "Oasis Fan" }, { "text": " • " }, { "text": "42 songs" }] } } }
                                ],
                                "navigationEndpoint": { "browseEndpoint": { "browseId": "VLPL123" } }
                            }
                        }
                    ]
                }
            }
        });

        let albums = parse_search("x", SearchFilter::Albums, &response, 10).unwrap();
        assert_eq!(albums.albums.len(), 1);
        assert_eq!(albums.albums[0].title, "Morning Glory");
        assert_eq!(albums.albums[0].artist, "Oasis");
        assert_eq!(albums.albums[0].year.as_deref(), Some("1995"));

        let artists = parse_search("x", SearchFilter::Artists, &response, 10).unwrap();
        assert_eq!(artists.artists.len(), 1);
        assert_eq!(artists.artists[0].name, "Oasis");

        let playlists = parse_search("x", SearchFilter::Playlists, &response, 10).unwrap();
        assert_eq!(playlists.playlists.len(), 1);
        assert_eq!(playlists.playlists[0].id, "VLPL123");
        assert_eq!(playlists.playlists[0].author.as_deref(), Some("Oasis Fan"));
        assert_eq!(playlists.playlists[0].track_count, Some(42));
    }

    #[test]
    fn keeps_full_multi_artist_credit() {
        let response = json!({
            "contents": {
                "musicShelfRenderer": {
                    "contents": [{
                        "musicResponsiveListItemRenderer": {
                            "playlistItemData": { "videoId": "SBOwcGnwuKM" },
                            "flexColumns": [
                                { "musicResponsiveListItemFlexColumnRenderer": { "text": { "runs": [{ "text": "Udi Udi" }] } } },
                                { "musicResponsiveListItemFlexColumnRenderer": { "text": { "runs": [
                                    { "text": "Aneesh", "navigationEndpoint": { "browseEndpoint": { "browseId": "UCENhZYUwrR1icuqz-rC-E8w" } } },
                                    { "text": ", " },
                                    { "text": "Sarkar", "navigationEndpoint": { "browseEndpoint": { "browseId": "UCnPcC-nHIv3sTimZcwgyFvA" } } },
                                    { "text": " & " },
                                    { "text": "Hruday", "navigationEndpoint": { "browseEndpoint": { "browseId": "UC9uw4y30n7NX5BUuudH_q8A" } } },
                                    { "text": " • " },
                                    { "text": "Udi Udi", "navigationEndpoint": { "browseEndpoint": { "browseId": "MPREb_XrbY15dTfFB" } } },
                                    { "text": " • " },
                                    { "text": "2:42" }
                                ] } } }
                            ]
                        }
                    }]
                }
            }
        });

        let results = parse_search("udi udi", SearchFilter::Songs, &response, 10).unwrap();
        assert_eq!(results.tracks.len(), 1);
        let track = &results.tracks[0];
        assert_eq!(track.artist, "Aneesh, Sarkar & Hruday");
        assert_eq!(track.artist_id.as_deref(), Some("UCENhZYUwrR1icuqz-rC-E8w"));
        assert_eq!(track.album.as_deref(), Some("Udi Udi"));
        assert_eq!(track.album_id.as_deref(), Some("MPREb_XrbY15dTfFB"));
        assert_eq!(track.duration_ms, Some(162_000));
    }

    #[test]
    fn parses_artist_browse_sections_with_track_items() {
        let response = json!({
            "header": {
                "musicImmersiveHeaderRenderer": {
                    "title": { "runs": [{ "text": "Atif Aslam" }] },
                    "thumbnail": {
                        "musicThumbnailRenderer": {
                            "thumbnail": {
                                "thumbnails": [{ "url": "https://img/artist.jpg", "width": 400, "height": 400 }]
                            }
                        }
                    }
                }
            },
            "contents": {
                "singleColumnBrowseResultsRenderer": {
                    "tabs": [{
                        "tabRenderer": {
                            "content": {
                                "sectionListRenderer": {
                                    "contents": [
                                        {
                                            "musicShelfRenderer": {
                                                "title": { "runs": [{ "text": "Top songs" }] },
                                                "contents": [{
                                                    "musicResponsiveListItemRenderer": {
                                                        "playlistItemData": { "videoId": "5U5Ru0nTiUM" },
                                                        "flexColumns": [
                                                            { "musicResponsiveListItemFlexColumnRenderer": { "text": { "runs": [
                                                                { "text": "Tere Liye", "navigationEndpoint": { "watchEndpoint": { "videoId": "5U5Ru0nTiUM" } } }
                                                            ] } } },
                                                            { "musicResponsiveListItemFlexColumnRenderer": { "text": { "runs": [
                                                                { "text": "Atif Aslam", "navigationEndpoint": { "browseEndpoint": { "browseId": "UCVGomUS__PL0c4jDXa0QwXA" } } },
                                                                { "text": ", " },
                                                                { "text": "Shreya Ghoshal", "navigationEndpoint": { "browseEndpoint": { "browseId": "UCrC-7fsdTCYeaRBpwA6j-Eg" } } },
                                                                { "text": " & " },
                                                                { "text": "Sachin Gupta", "navigationEndpoint": { "browseEndpoint": { "browseId": "UCSX_test" } } }
                                                            ] } } },
                                                            { "musicResponsiveListItemFlexColumnRenderer": { "text": { "runs": [{ "text": "961M plays" }] } } },
                                                            { "musicResponsiveListItemFlexColumnRenderer": { "text": { "runs": [
                                                                { "text": "Prince", "navigationEndpoint": { "browseEndpoint": { "browseId": "MPREb_Prince" } } }
                                                            ] } } }
                                                        ]
                                                    }
                                                }]
                                            }
                                        },
                                        {
                                            "musicCarouselShelfRenderer": {
                                                "header": {
                                                    "musicCarouselShelfBasicHeaderRenderer": {
                                                        "title": { "runs": [{ "text": "Albums" }] }
                                                    }
                                                },
                                                "contents": [{
                                                    "musicTwoRowItemRenderer": {
                                                        "title": { "runs": [{ "text": "Doorie" }] },
                                                        "subtitle": { "runs": [{ "text": "2006" }] },
                                                        "navigationEndpoint": {
                                                            "browseEndpoint": { "browseId": "MPREb_Doorie" }
                                                        }
                                                    }
                                                }]
                                            }
                                        }
                                    ]
                                }
                            }
                        }
                    }]
                }
            }
        });

        let collection = parse_browse("UCVGomUS__PL0c4jDXa0QwXA", &response, 50).unwrap();
        assert_eq!(collection.title, "Atif Aslam");
        assert_eq!(collection.tracks.len(), 1);
        let track = &collection.tracks[0];
        assert_eq!(track.id, "5U5Ru0nTiUM");
        assert_eq!(track.artist, "Atif Aslam, Shreya Ghoshal & Sachin Gupta");
        assert_eq!(track.album.as_deref(), Some("Prince"));

        assert_eq!(collection.sections.len(), 2);
        assert_eq!(collection.sections[0].title, "Top songs");
        let top_song = &collection.sections[0].items[0];
        assert_eq!(top_song.kind, "track");
        assert_eq!(top_song.id, "5U5Ru0nTiUM");
        assert_eq!(top_song.subtitle, "Atif Aslam, Shreya Ghoshal & Sachin Gupta");
        assert_eq!(collection.sections[1].title, "Albums");
        let album = &collection.sections[1].items[0];
        assert_eq!(album.kind, "album");
        assert_eq!(album.browse_id.as_deref(), Some("MPREb_Doorie"));
    }

    #[test]
    fn parses_home_carousel() {
        let response = json!({
            "contents": {
                "singleColumnBrowseResultsRenderer": {
                    "tabs": [{
                        "tabRenderer": {
                            "content": {
                                "sectionListRenderer": {
                                    "contents": [{
                                        "musicCarouselShelfRenderer": {
                                            "header": {
                                                "musicCarouselShelfBasicHeaderRenderer": {
                                                    "title": { "runs": [{ "text": "Quick picks" }] }
                                                }
                                            },
                                            "contents": [{
                                                "musicTwoRowItemRenderer": {
                                                    "title": { "runs": [{ "text": "My Playlist" }] },
                                                    "subtitle": { "runs": [{ "text": "TrK0" }] },
                                                    "navigationEndpoint": {
                                                        "browseEndpoint": { "browseId": "VLPLabc" }
                                                    },
                                                    "thumbnailRenderer": {
                                                        "musicThumbnailRenderer": {
                                                            "thumbnail": {
                                                                "thumbnails": [{ "url": "https://img/pl.jpg", "width": 200 }]
                                                            }
                                                        }
                                                    }
                                                }
                                            }]
                                        }
                                    }]
                                }
                            }
                        }
                    }]
                }
            }
        });

        let feed = parse_home(&response, 10, 10).unwrap();
        assert_eq!(feed.sections.len(), 1);
        assert_eq!(feed.sections[0].title, "Quick picks");
        let item = &feed.sections[0].items[0];
        assert_eq!(item.title, "My Playlist");
        assert_eq!(item.kind, "playlist");
        assert_eq!(item.id, "PLabc");
        assert_eq!(item.browse_id.as_deref(), Some("VLPLabc"));
    }

    #[test]
    fn parses_album_browse_with_strapline_and_fixed_duration() {
        let response = json!({
            "header": {
                "musicResponsiveHeaderRenderer": {
                    "title": { "runs": [{ "text": "Wonderwall" }] },
                    "subtitle": { "runs": [{ "text": "Album" }, { "text": " • " }, { "text": "2004" }] },
                    "straplineTextOne": { "runs": [{ "text": "Ryan Adams" }] },
                    "thumbnail": {
                        "musicThumbnailRenderer": {
                            "thumbnail": {
                                "thumbnails": [{ "url": "https://img/cover.jpg", "width": 544, "height": 544 }]
                            }
                        }
                    }
                }
            },
            "contents": {
                "musicResponsiveListItemRenderer": {
                    "playlistItemData": { "videoId": "9gZz7t9_mwQ" },
                    "flexColumns": [
                        { "musicResponsiveListItemFlexColumnRenderer": { "text": { "runs": [{ "text": "Wonderwall" }] } } },
                        { "musicResponsiveListItemFlexColumnRenderer": { "text": {} } },
                        { "musicResponsiveListItemFlexColumnRenderer": { "text": { "runs": [{ "text": "16M plays" }] } } }
                    ],
                    "fixedColumns": [{
                        "musicResponsiveListItemFixedColumnRenderer": {
                            "text": { "runs": [{ "text": "4:09" }] }
                        }
                    }]
                }
            }
        });

        let collection = parse_browse("MPREb_test", &response, 50).unwrap();
        assert_eq!(collection.title, "Wonderwall");
        assert_eq!(collection.subtitle, "Ryan Adams");
        assert_eq!(
            collection.thumbnail_url.as_deref(),
            Some("https://img/cover.jpg")
        );
        assert_eq!(collection.tracks.len(), 1);
        let track = &collection.tracks[0];
        assert_eq!(track.id, "9gZz7t9_mwQ");
        assert_eq!(track.title, "Wonderwall");
        assert_eq!(track.artist, "Ryan Adams");
        assert_eq!(track.album.as_deref(), Some("Wonderwall"));
        assert_eq!(track.duration_ms, Some(249_000));
    }

    #[test]
    fn parses_playlist_browse_rows_with_artist_run() {
        let response = json!({
            "header": {
                "musicResponsiveHeaderRenderer": {
                    "title": { "runs": [{ "text": "Mix" }] },
                    "subtitle": { "runs": [{ "text": "Playlist" }] }
                }
            },
            "contents": {
                "musicResponsiveListItemRenderer": {
                    "playlistItemData": { "videoId": "bx1Bh8ZvH84" },
                    "flexColumns": [
                        { "musicResponsiveListItemFlexColumnRenderer": { "text": { "runs": [
                            { "text": "Wonderwall", "navigationEndpoint": { "watchEndpoint": { "videoId": "bx1Bh8ZvH84" } } }
                        ] } } },
                        { "musicResponsiveListItemFlexColumnRenderer": { "text": { "runs": [
                            { "text": "Oasis", "navigationEndpoint": { "browseEndpoint": { "browseId": "UCmMUZbaYdNH0bEd1PAlAqsA" } } }
                        ] } } },
                        { "musicResponsiveListItemFlexColumnRenderer": { "text": {} } }
                    ],
                    "fixedColumns": [{
                        "musicResponsiveListItemFixedColumnRenderer": {
                            "text": { "runs": [{ "text": "4:38" }] }
                        }
                    }]
                }
            }
        });

        let collection = parse_browse("VLPL_test", &response, 50).unwrap();
        assert_eq!(collection.tracks.len(), 1);
        let track = &collection.tracks[0];
        assert_eq!(track.artist, "Oasis");
        assert_eq!(track.artist_id.as_deref(), Some("UCmMUZbaYdNH0bEd1PAlAqsA"));
        assert_eq!(track.duration_ms, Some(278_000));
    }
}
