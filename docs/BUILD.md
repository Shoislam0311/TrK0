# Build guide

> **Cloud-only.** All compilation and packaging runs in GitHub Actions. Local work is limited to source editing, documentation, and lightweight static checks — no Gradle, Xcode, NDK, or Rust cross-builds on a local machine.

TrK0 has two cloud workflows: one builds the Rust workspace and the Android debug APK, the other builds an unsigned iOS Simulator app. Both run on free public-repository runners.

## Workflows

| Workflow | Runner | Purpose |
| --- | --- | --- |
| [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) → `rust` | `ubuntu-latest` | `cargo test --workspace`, builds `trk0-uniffi`, generates Kotlin bindings as a smoke test |
| [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) → `android` | `ubuntu-latest` | Builds Rust `.so` libraries for `arm64-v8a` + `x86_64`, generates Kotlin bindings into the Expo module, installs pnpm dependencies, runs `pnpm typecheck`, builds the debug APK with Gradle, uploads `trk0-baseline-debug-apk` |
| [`.github/workflows/ios-simulator.yml`](../.github/workflows/ios-simulator.yml) | `macos-latest` | Installs pnpm dependencies, runs `pnpm typecheck`, runs `expo prebuild --platform ios`, installs CocoaPods, builds the unsigned iOS Simulator app with `xcodebuild` |

`ci.yml` runs on every push to `main` and on pull requests (with concurrency cancellation). `ios-simulator.yml` runs on `apps/mobile/**`, `crates/**`, `Cargo.*`, and its own workflow changes, plus manual dispatch.

### Android job steps

1. Install stable Rust with Android targets and `cargo-ndk`.
2. Verify the preinstalled Android SDK/NDK on the runner, then install CMake `3.31.6` with `sdkmanager` (required by React Native native modules).
3. Run `scripts/build-rust-android.sh debug arm64-v8a x86_64` — cross-compiles `trk0-uniffi` with `cargo-ndk` into the module's `jniLibs/` (gitignored).
4. Build the host `trk0-uniffi` library and generate Kotlin bindings into `apps/mobile/modules/trk0-core/android/src/main/java/uniffi/` (gitignored).
5. Set up pnpm 11, Node from `apps/mobile/.nvmrc` (26.x), JDK 21, and Corepack with Yarn 4.13.0 (the git-hosted audio module runs a Yarn 4 prepare script).
6. Run `pnpm install --frozen-lockfile` and `pnpm typecheck` in `apps/mobile`.
7. Run `./gradlew assembleDebug --no-daemon` and upload the APK artifact.

### iOS job steps

1. Set up pnpm 11, Node 26.x, and Corepack Yarn 4.13.0.
2. Run `pnpm install --frozen-lockfile` and `pnpm typecheck`.
3. Run `npx expo prebuild --platform ios --no-install`.
4. Run `pod install --repo-update` in `apps/mobile/ios`.
5. Resolve the generated workspace directory and derive the scheme from its basename, then run `xcodebuild` for `generic/platform=iOS Simulator` with `CODE_SIGNING_ALLOWED=NO`.

## Installing the Android test build

There is no public release yet; CI artifacts are the test channel.

1. Open the **CI (cloud only)** workflow run on GitHub.
2. Download the `trk0-baseline-debug-apk` artifact and unzip it.
3. Connect the Android phone with USB debugging enabled and run:

   ```bash
   adb install -r app-debug.apk
   ```

   Or copy the APK to the phone and open it. Debug builds install as `com.trk0.music.dev`, alongside a future release build (`com.trk0.music`).
4. Capture screenshots for `docs/agency/screenshots/` when verifying the baseline.

## Tool versions

| Tool | Version | Source |
| --- | --- | --- |
| Node.js | 26.x | `apps/mobile/.nvmrc` |
| pnpm | 11 | Workflow `pnpm/action-setup` |
| Yarn | 4.13.0 via Corepack | Needed only for the git-hosted audio module prepare script |
| JDK | 21 | CI Android job |
| Rust | stable | `dtolnay/rust-toolchain@stable` |
| Android SDK / NDK | Preinstalled on `ubuntu-latest` | Runner image; `ANDROID_HOME` / `ANDROID_NDK_HOME` |
| CMake | 3.31.6 | Installed by CI via `sdkmanager`; matches `android.cmakeVersion` in `gradle.properties` |
| Xcode / CocoaPods | Runner defaults | `macos-latest` |

If a future Expo/React Native upgrade requires different SDK, NDK, or CMake versions, update `.github/workflows/ci.yml` and `scripts/build-rust-android.sh` together.

## Rust layout

```text
crates/
├── trk0-core/          # engine (M0: echo + version)
├── trk0-sources/       # built-in direct 320k/lossless types + quality picker (M0)
├── trk0-crypto/        # decipher helpers (M0: stub)
├── trk0-recognition/   # Android recognition (M0: stub)
└── trk0-uniffi/        # UniFFI exports + uniffi-bindgen binary
```

## React Native bridge

`apps/mobile/modules/trk0-core` is a local Expo module:

- **JS:** `index.ts`, `src/Trk0CoreModule.ts` expose `echo` and `engineVersion`.
- **Android:** `android/src/main/java/expo/modules/trk0core/Trk0CoreModule.kt` calls the UniFFI-generated Kotlin bindings. CI generates them into `android/src/main/java/uniffi/` (gitignored); `cargo-ndk` writes `libtrk0_uniffi.so` into `android/src/main/jniLibs/` (gitignored).
- **iOS:** the Swift module arrives in M1. The module is currently Android-only so the baseline iOS prebuild ignores it.

## Scripts

| Script | Purpose |
| --- | --- |
| `scripts/build-rust-android.sh [debug\|release] [abi ...]` | Build `trk0-uniffi` with `cargo-ndk` into the React Native module's `jniLibs/` |
| `scripts/build-rust-ios.sh [debug\|release]` | Build Rust static libs for iOS targets and create an XCFramework (macOS runner only) |
| `scripts/gen-bindings.sh <library> <out-root>` | Generate Kotlin/Swift UniFFI bindings via `cargo run -p trk0-uniffi --bin uniffi-bindgen` |

## Brand assets

Brand assets are generated from source scripts, never edited by hand:

```bash
python3 brand/tools/build_brand.py   # masters, PNG exports, brand board
python3 brand/tools/apply_brand.py   # write assets into apps/mobile
```

See [BRAND.md](./BRAND.md) for the asset inventory and geometry.

## Legal and release checks

Before every commit or release:

- No secrets, keystores, tokens, or signing material committed.
- `NOTICE`, `ATTRIBUTIONS.md`, and `docs/UPSTREAM.md` current.
- Upstream license files preserved in `apps/mobile/` and `reference/`.
- No upstream branding, Google Play/App Store links, or upstream analytics in product surfaces.
- No public release until the [parity matrix](./agency/parity-matrix.md) is fully checked and signed off (M8).

---

`See also`

[README](../README.md) · [Plan](./PLAN.md) · [Contributing](../CONTRIBUTING.md) · [Upstream](./UPSTREAM.md) · [API keys](./API_KEYS.md)
