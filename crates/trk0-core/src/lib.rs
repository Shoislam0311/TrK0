//! TrK0 shared engine.
//!
//! M0 scaffold: exposes an echo call used to prove the Rust ↔ UI bridge.
//! Real modules (YouTube InnerTube client, library/database, downloads, lyrics
//! aggregation, stats, recommendations, scrobbling, Link sync) land in M2+.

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
