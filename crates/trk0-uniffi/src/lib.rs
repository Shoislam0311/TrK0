//! UniFFI boundary for the TrK0 Rust engine.
//!
//! Generated Kotlin and Swift bindings are consumed by the thin React Native
//! module at `apps/mobile/modules/trk0-core` (Android) and the iOS Swift shell.
//! Keep this surface small, typed, and async-friendly.

uniffi::setup_scaffolding!();

/// Bridge smoke-test: echoes a caller-provided string through the Rust engine.
#[uniffi::export]
pub fn echo(input: String) -> String {
    trk0_core::echo(&input)
}

/// Returns the Rust engine version string.
#[uniffi::export]
pub fn engine_version() -> String {
    trk0_core::engine_version()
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
}
