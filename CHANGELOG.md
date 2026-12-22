# Changelog

All notable changes to TrK0 are documented in this file. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project intends to follow [Semantic Versioning](https://semver.org/) once public releases begin.

## [Unreleased]

### Added

- **M0 foundation** — monorepo with the MissingCore/Music fork in `apps/mobile`, the Rust workspace (`trk0-core`, `trk0-sources`, `trk0-crypto`, `trk0-recognition`, `trk0-uniffi`), and the thin Expo/UniFFI bridge module.
- Cloud CI workflows for Rust tests + UniFFI bindings smoke, Android debug APK builds, and unsigned iOS Simulator builds.
- Brand kit (`brand/`) with dot-matrix wordmark and symbol masters, app icons, adaptive icons, splash/bootsplash assets, widget previews, notification icon, and in-app placeholder glyphs.
- Documentation set: product plan, build guide, hosting decision, sources map, API key checklist, upstream tracking, brand guidelines, privacy notice, security policy, contributing guide, terms, and ADRs 0001–0006.
- Reference snapshots of Echo Music's 320 kbps (MIT) and lossless (GPL-3.0) add-ons under `reference/`, with attribution in `NOTICE` and `ATTRIBUTIONS.md`.

### Changed

- Rebranded the mobile fork to **TrK0** (`com.trk0.music`, deep-link scheme `trk0`), including Android package tree, app config, icons, splash screens, widget provider, localized app name, and notification icon.
- In-app GitHub, release, issue, license, privacy, Android Auto, and lyrics links now point to the TrK0 repository.
- Update flow is APK/GitHub Releases only; release notes type narrowing fixed in the update hook.
- iOS CI derives the workspace and scheme from the generated `TrK0.xcworkspace`; Android CI installs CMake 3.31.6 and enables Corepack Yarn 4 for the git-hosted audio module prepare script.

### Removed

- Google Play store links, update flow, translation contribution link, and distribution environment flags.
- Upstream Sentry DSN, error-reporting integration, and Sentry Gradle configuration activation.
- TrK0 Rooms / group listening and hosted add-on servers by design (ADR 0003); all audio source resolution runs directly in the app.
- Upstream glyph raster artwork and unused upstream SVG marks from the app assets.
