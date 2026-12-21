//! Stream signature and decipher helpers.
//!
//! M0 scaffold. The ported InnerTube decipher transforms and helper routines
//! land in M2 alongside the Rust streaming client. Keep this crate free of
//! embedded secrets; signing keys (if any) are per-install or runtime values.

/// Crate identifier used in diagnostics.
pub const CRATE_NAME: &str = "trk0-crypto";

#[cfg(test)]
mod tests {
    #[test]
    fn crate_name_is_stable() {
        assert_eq!(super::CRATE_NAME, "trk0-crypto");
    }
}
