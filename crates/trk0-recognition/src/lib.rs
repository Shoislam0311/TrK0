//! On-device music recognition (TrK0 Find).
//!
//! M0 scaffold. Android audio capture, voice-activity detection and
//! fingerprint matching are implemented in M4. iOS uses native ShazamKit and
//! does not call this crate.

/// Crate identifier used in diagnostics.
pub const CRATE_NAME: &str = "trk0-recognition";

/// Minimum audio sample rate expected by the recognizer pipeline (Hz).
pub const SAMPLE_RATE_HZ: u32 = 44_100;

#[cfg(test)]
mod tests {
    #[test]
    fn sample_rate_is_cd_quality() {
        assert_eq!(super::SAMPLE_RATE_HZ, 44_100);
    }
}
