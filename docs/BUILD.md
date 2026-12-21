# TrK0 — Build guide

> **Builds are cloud-only.** The project owner's laptop is a low-end device and must not run app builds, Rust compiles, Gradle, or SDK installs. All compilation and packaging runs in GitHub Actions. Local work is limited to source editing, docs, and lightweight static checks.

## Cloud CI workflows

| Workflow | Runner | What it does |
|---|---|---|
| `.github/workflows/ci.yml` → `rust` | `ubuntu-latest` | `cargo test --workspace`, builds `trk0-uniffi`, generates Kotlin bindings (smoke) |
| `.github/workflows/ci.yml` → `android` | `ubuntu-latest` | Installs Rust Android targets + cargo-ndk + Android SDK/NDK/CMake, builds `libtrk0_uniffi.so` for `arm64-v8a`/`x86_64`, generates Kotlin bindings, runs `pnpm install`, `pnpm typecheck`, `./gradlew assembleDebug`, uploads `trk0-baseline-debug-apk` artifact |
| `.github/workflows/ios-simulator.yml` | `macos-latest` | `pnpm install`, `pnpm typecheck`, `expo prebuild --platform ios`, CocoaPods, unsigned iOS Simulator build |

### Installing the Android test build (no local build)

1. Open the **CI (cloud only)** workflow run on GitHub.
2. Download the `trk0-baseline-debug-apk` artifact and unzip it.
3. Connect the Android phone and run `adb install -r app-debug.apk` (or copy the APK to the phone and open it).
4. Capture baseline screenshots for `docs/agency/screenshots/`.

## Tool versions (installed by CI)

| Tool | Version |
|---|---|
| Node.js | from `apps/mobile/.nvmrc` (26.x) |
| pnpm | 11 (matches upstream workflow) |
| JDK | 21 |
| Android SDK | platform 36, build-tools 36.0.0, platform-tools, NDK 27.1.12297006, CMake 3.31.6 |
| Rust | stable, with Android targets + cargo-ndk |

If CI reports a different compileSdk/NDK/CMake requirement from Expo 58's version catalog, update `.github/workflows/ci.yml` and `scripts/build-rust-android.sh` together.

## Rust layout

```text
crates/trk0-core/         # engine (M0: echo + version)
crates/trk0-sources/      # built-in direct 320k/lossless (M0: types + quality picker)
crates/trk0-crypto/       # decipher helpers (M0: stub)
crates/trk0-recognition/  # Android recognition (M0: stub)
crates/trk0-uniffi/       # UniFFI exports + uniffi-bindgen binary
```

## React Native bridge

`apps/mobile/modules/trk0-core` is a local Expo module:

- JS: `index.ts`, `src/Trk0CoreModule.ts` (`echo`, `engineVersion`).
- Android: `android/src/main/java/expo/modules/trk0core/Trk0CoreModule.kt` calls UniFFI-generated Kotlin bindings; CI generates them into `android/src/main/java/uniffi/` (gitignored) and cargo-ndk writes `libtrk0_uniffi.so` into `android/src/main/jniLibs/` (gitignored).
- iOS Swift module arrives in M1 (current config lists Android only so the baseline iOS prebuild ignores the module).

## Scripts

| Script | Purpose |
|---|---|
| `scripts/build-rust-android.sh [debug\|release] [abi ...]` | Build `trk0-uniffi` with cargo-ndk into the RN module's `jniLibs` |
| `scripts/build-rust-ios.sh [debug\|release]` | Build Rust static libs for iOS targets and create an XCFramework (macOS runner only) |
| `scripts/gen-bindings.sh <library> <out-root>` | Generate Kotlin/Swift UniFFI bindings via `cargo run -p trk0-uniffi --bin uniffi-bindgen` |

## Legal / release checks

Before every commit/release: no secrets, `NOTICE`/`ATTRIBUTIONS.md`/`docs/UPSTREAM.md` current, upstream license files preserved in `apps/mobile/` and `reference/`.
