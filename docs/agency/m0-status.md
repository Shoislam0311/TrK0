# M0 — Foundation status

> Updated: 2026-12-21. All compilation is cloud-only; no builds are run on the user's laptop.

## Deliverables

| # | Item | Status | Evidence / notes |
|---|---|---|---|
| 1 | Monorepo structure | ☑ done | `apps/mobile`, `crates/*`, `reference/*`, `docs/*`, `scripts/*`, `.github/workflows/*` |
| 2 | Import MissingCore/Music `dev` | ☑ done (snapshot) | `apps/mobile/`; base SHA `5f85d1fa45a755466d57f53cac1273d0d472496e` in `docs/UPSTREAM.md`; upstream LICENSE + notices kept |
| 3 | Reference snapshots of Echo source add-ons | ☑ done | `reference/echo-saavn-320/` (MIT, `f45eff0e…`), `reference/echo-lossless/` (GPL-3.0, `6a99428c…`) |
| 4 | Root docs + legal | ☑ done | `README.md`, `LICENSE` (AGPL-3.0-only), `NOTICE`, `ATTRIBUTIONS.md`, `docs/UPSTREAM.md`, `docs/SOURCES.md`, `docs/API_KEYS.md`, `docs/BUILD.md`, ADRs 0001–0006, parity matrix |
| 5 | Rust workspace scaffold | ☑ code written / ☐ not yet compiled | `trk0-core`, `trk0-sources`, `trk0-crypto`, `trk0-recognition`, `trk0-uniffi`; host tests in CI `rust` job |
| 6 | React Native bridge module | ☑ code written / ☐ not yet verified | `apps/mobile/modules/trk0-core` (Android Expo module + TS wrapper + UniFFI bindings generated in CI) |
| 7 | Cloud Android CI build | ☑ workflow written / ☐ not yet run | `.github/workflows/ci.yml` → `android` job builds Rust `.so` + Kotlin bindings + debug APK artifact |
| 8 | Cloud iOS Simulator CI skeleton | ☑ workflow written / ☐ not yet run | `.github/workflows/ios-simulator.yml` (Expo prebuild + unsigned simulator build) |
| 9 | Baseline on Android phone | ☐ pending | Needs APK artifact from CI (or GitHub Actions run) and phone connected for `adb install`; no local build per user instruction |
| 10 | `deploy/` skeleton | N/A | Serverless decision — no servers to deploy (ADR 0003) |

## What is intentionally NOT done locally

- No Android SDK, NDK, Gradle, Rust toolchain, pnpm install, or other build activity on the laptop.
- Large temporary downloads and partial toolchains were removed after the user asked to avoid local builds.

## Next actions (when GitHub repo/access is available)

1. Create/push a GitHub repository with this tree (AGPL-3.0 source).
2. Run the **CI (cloud only)** workflow; fix any first-run issues in the new Rust/UniFFI/Expo module wiring.
3. Download the `trk0-baseline-debug-apk` artifact and install it on the Android phone (`adb install -r <apk>`).
4. Trigger **iOS Simulator build (skeleton)** and fix first-run prebuild/CocoaPods issues.
5. Capture the baseline screen inventory + screenshots from the Android phone into `docs/agency/screenshots/`; record the Rust ↔ RN echo result in this file.

## M0 exit criteria

- [ ] Baseline MissingCore UI runs on Android phone (from cloud-built APK)
- [ ] Rust ↔ RN echo call passes on Android (CI/build evidence)
- [ ] iOS Simulator CI build passes on cloud macOS
- [x] Docs, licenses, upstream SHAs committed

## GitHub prerequisites from the user (later)

- Repository (public recommended: AGPL source + free macOS CI minutes)
- No secrets needed for M0 CI (debug build only)
