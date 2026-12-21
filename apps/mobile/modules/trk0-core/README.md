# TrK0 Core bridge module

Local Expo module exposing the Rust engine (`crates/trk0-uniffi`) to the React Native UI through UniFFI-generated Kotlin bindings.

## Layout

- `index.ts` / `src/Trk0CoreModule.ts` — typed JS API (`echo`, `engineVersion`).
- `android/` — Expo module (`Trk0CoreModule.kt`), generated UniFFI Kotlin bindings and `jniLibs/<abi>/libtrk0_uniffi.so`.
- iOS Swift module is added in M1 (Expo prebuild + UniFFI Swift bindings + XCFramework from `scripts/build-rust-ios.sh`).

## Regenerating Android bindings and library

```bash
# 1. Build the Rust library for Android ABIs (CI does this; needs cargo-ndk + NDK)
scripts/build-rust-android.sh debug arm64-v8a x86_64

# 2. Build the host library + generate Kotlin bindings
cargo build -p trk0-uniffi
scripts/gen-bindings.sh target/debug/libtrk0_uniffi.so target/bindings
cp -r target/bindings/kotlin/uniffi apps/mobile/modules/trk0-core/android/src/main/java/
```
