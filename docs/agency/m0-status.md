# M0 — Foundation status

> Updated: 2026-12-22. All compilation is cloud-only (GitHub Actions); no builds run locally.

## Deliverables

| # | Item | Status | Evidence / notes |
| --- | --- | --- | --- |
| 1 | Monorepo structure | ☑ done | `apps/mobile`, `crates/*`, `reference/*`, `brand/*`, `docs/*`, `scripts/*`, `.github/workflows/*` |
| 2 | Import MissingCore/Music `dev` | ☑ done (snapshot) | `apps/mobile/`; base SHA `5f85d1fa45a755466d57f53cac1273d0d472496e` in `docs/UPSTREAM.md`; upstream LICENSE + notices kept |
| 3 | Reference snapshots of Echo source add-ons | ☑ done | `reference/echo-saavn-320/` (MIT, `f45eff0e…`), `reference/echo-lossless/` (GPL-3.0, `6a99428c…`) |
| 4 | Root docs + legal | ☑ done | README, LICENSE (AGPL-3.0-only), NOTICE, ATTRIBUTIONS, PRIVACY, SECURITY, CONTRIBUTING, TERMS, CHANGELOG; `docs/` plan/build/brand/hosting/sources/keys/upstream; ADRs 0001–0006; parity matrix; issue/PR templates |
| 5 | Rust workspace | ☑ tested in CI | `trk0-core`, `trk0-sources`, `trk0-crypto`, `trk0-recognition`, `trk0-uniffi`; `cargo test --workspace` + UniFFI Kotlin bindings smoke green in CI |
| 6 | React Native bridge module | ◐ code written + bindings generated in CI | `apps/mobile/modules/trk0-core` (Android Expo module + TS wrapper + UniFFI bindings generated in CI); on-device echo pending |
| 7 | Brand identity + assets | ☑ done | TrK0 dot-matrix brand kit (`brand/`), icons, adaptive icons, splash/bootsplash, widget previews, notification icon, placeholder glyphs, regenerated icon font; `com.trk0.music` / `trk0`; upstream Play/Sentry/branding removed |
| 8 | Cloud Android CI build | ◐ workflow active | `.github/workflows/ci.yml` → `android`: Rust `.so` + Kotlin bindings + `pnpm typecheck` pass; `./gradlew assembleDebug` in progress |
| 9 | Cloud iOS Simulator CI skeleton | ◐ workflow active | `.github/workflows/ios-simulator.yml`: `pnpm typecheck` pass; prebuild + CocoaPods + unsigned `xcodebuild` in progress |
| 10 | Baseline on Android phone | ☐ pending | Needs `trk0-baseline-debug-apk` artifact and the phone connected for `adb install`; no local build per project rule |
| 11 | `deploy/` skeleton | N/A | Serverless decision — no servers to deploy (ADR 0003) |

## What is intentionally NOT done locally

- No Android SDK, NDK, Gradle, Rust toolchain, pnpm install, or other build activity on the local machine.
- Temporary local toolchain downloads were removed to keep the workspace clean.

## Next actions

1. Confirm the cloud Android debug APK and iOS Simulator builds are green; fix any failures from CI logs.
2. Download the `trk0-baseline-debug-apk` artifact and install it on the Android phone (`adb install -r app-debug.apk`).
3. Capture the baseline screen inventory and screenshots into `docs/agency/screenshots/`.
4. Verify and record the Rust ↔ RN echo call result on the Android device.
5. Update this status and the parity matrix, then close M0.

## M0 exit criteria

- [ ] Baseline TrK0 UI runs on Android phone (from cloud-built APK)
- [ ] Rust ↔ RN echo call passes on Android with device evidence
- [ ] iOS Simulator CI build passes on cloud macOS
- [x] Docs, licenses, brand, and upstream SHAs committed

## GitHub configuration

- Repository: public, `main` branch, AGPL-3.0-only.
- M0 CI requires no secrets (debug build only).
- Release signing, Apple Developer account, and optional integration keys arrive in later milestones (see `docs/API_KEYS.md`).
