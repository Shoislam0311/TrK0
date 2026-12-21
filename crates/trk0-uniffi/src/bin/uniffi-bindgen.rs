//! Generates Kotlin/Swift bindings for the TrK0 UniFFI library.
//!
//! Usage (example):
//!   cargo run -p trk0-uniffi --bin uniffi-bindgen -- generate \
//!     --library target/debug/libtrk0_uniffi.so --language kotlin --out-dir target/bindings/kotlin

fn main() {
    uniffi::uniffi_bindgen_main();
}
