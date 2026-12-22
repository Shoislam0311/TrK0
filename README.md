<div align="center">
  <img src="./brand/png/icon-1024.png" width="112" alt="TrK0 icon" style="border-radius: 26px;" />

  <br><br>

  # TrK0

  <p><i>A quiet, serverless music player for Android and iOS</i></p>

  <p>
    <a href="https://github.com/Shoislam0311/TrK0/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/Shoislam0311/TrK0/ci.yml?branch=main&style=for-the-badge&label=CI&labelColor=080808&color=D71921" alt="CI status" /></a>
    <a href="https://github.com/Shoislam0311/TrK0/actions/workflows/ios-simulator.yml"><img src="https://img.shields.io/github/actions/workflow/status/Shoislam0311/TrK0/ios-simulator.yml?branch=main&style=for-the-badge&label=iOS%20Simulator&labelColor=080808&color=D71921" alt="iOS Simulator CI status" /></a>
    <img src="https://img.shields.io/badge/Platform-Android%20%2B%20iOS-D71921?style=for-the-badge&labelColor=080808" alt="Platform: Android and iOS" />
    <img src="https://img.shields.io/badge/License-AGPL--3.0--only-D71921?style=for-the-badge&labelColor=080808" alt="License: AGPL-3.0-only" />
    <img src="https://img.shields.io/badge/Stack-Rust%20%2B%20React%20Native-D71921?style=for-the-badge&labelColor=080808" alt="Stack: Rust and React Native" />
  </p>

  <p>
    <a href="https://github.com/Shoislam0311/TrK0/releases">Releases</a> &nbsp;·&nbsp;
    <a href="#documentation">Documentation</a> &nbsp;·&nbsp;
    <a href="./docs/BRAND.md">Brand</a> &nbsp;·&nbsp;
    <a href="https://github.com/Shoislam0311/TrK0/issues">Issues</a> &nbsp;·&nbsp;
    <a href="./PRIVACY.md">Privacy</a> &nbsp;·&nbsp;
    <a href="./LICENSE">License</a>
  </p>
</div>

<br>

> [!IMPORTANT]
> **Status — M2 + M3 · Streaming & player (early Android release, `v0.2.0`).** The Rust streaming core, UniFFI bridge, and online streaming UI are live on Android: search, home, album/artist/playlist browsing, direct stream playback, and offline downloads. Player hardening (quality badges, downloads manager, stream error retry) has landed; the full v1.0 feature set still tracks the [parity matrix](./docs/agency/parity-matrix.md). Top-level CI is green (Rust tests, Kotlin bindings, Android APK); every release APK is built and signed in GitHub Actions. iOS work is deferred for now.

TrK0 is an unofficial, ad-free, open-source music app for **Android and iOS**. It is built to combine the exact frontend and player experience of [MissingCore/Music](https://github.com/MissingCore/Music) with a shared **Rust engine** and the complete [Echo Music](https://github.com/EchoMusicApp/Echo-Music) feature set.

**Serverless by design.** TrK0 runs no servers: no hosted relay, no add-on server URLs, and no group-listening backend. Built-in 320 kbps and lossless audio resolve directly on your device; the only relay is a localhost-only helper inside the app for providers that throttle single connections.

**Distribution.** Android APKs are published on [GitHub Releases](https://github.com/Shoislam0311/TrK0/releases) — there is no Google Play listing. iOS builds target TestFlight and self-build once signing is configured — no App Store listing. Licensed under **AGPL-3.0-only**.

---

### How TrK0 compares

| Feature | TrK0 (v1.0 target) | [MissingCore/Music](https://github.com/MissingCore/Music) | [Echo Music](https://github.com/EchoMusicApp/Echo-Music) |
|:--|:--:|:--:|:--:|
| Open source | Yes (AGPL-3.0-only) | Yes (AGPL-3.0-only) | Yes (GPL-3.0) |
| MissingCore UI & vinyl player | Yes | Yes | No |
| Local library & metadata tools | Yes | Yes | No |
| Ad-free YouTube Music streaming | Yes | No | Yes |
| Built-in 320 kbps audio | Direct, in-app | No | Via add-on server |
| Built-in lossless audio | Direct, in-app | No | Via add-on server |
| Hosted server required | **No — serverless** | No | For Rooms & add-ons |
| Group listening (Rooms) | Removed by design | No | Yes |
| Android + iOS | Android in v1.0 (iOS deferred) | Android | Android |
| Ads, accounts or paywalls | None | None | None |

### What ships in v1.0 (Android)

- **Playback & library** — the MissingCore Now Playing screen, vinyl-record seekbar, queue sheet, local library, metadata editor, custom themes and fonts, widgets, Android Auto, gapless playback, sleep timer, ReplayGain, equalizer.
- **Streaming & discovery** — ad-free YouTube Music streaming, Home, Search, Explore, Charts, Moods & Genres, Podcasts, and TrK0 Flow (related-track autoplay).
- **Built-in direct sources** — 320 kbps (JioSaavn) and lossless (six public providers) resolved inside the Rust engine, with provider racing, a circuit breaker, and a provider health panel. No extension servers and no user-supplied URLs.
- **Lyrics & Audio Lab** — multi-provider synced/plain lyrics (LRCLIB, lyrics.ovh) with a provider manager, 10-band EQ with AutoEq, ReplayGain.
- **Integrations** — Last.fm and ListenBrainz scrobbling with an offline outbox, song.link sharing, listening stats and TrK0 Rewind, M3U/JSON/CSV backup, and Spotify-style list import.
- **Removed by design** — TrK0 Rooms / group listening, hosted add-on servers, and AI lyrics translation are not part of the product.

**Not in v1.0.0** (deferred, not silently dropped): iOS/CarPlay, Google Cast/AirPlay, Discord Rich Presence, TrK0 Link LAN sync, USB DAC/spatial suite, YouTube account sign-in, music recognition, Ambient Mode, Music DNA, Music Flow, crossfade, SponsorBlock, Canvas, community translations, and the screenshot parity audit. See the parity matrix for per-row status.

---

### Architecture

| Layer | Responsibility |
|:--|:--|
| `apps/mobile/` | Real fork of MissingCore/Music (React Native + Expo, TypeScript). Keeps upstream screens, navigation, theme, animations, and player intact. |
| `crates/trk0-core` | Rust engine: InnerTube auth/API, search and discovery, stream resolution, lyrics, downloads, SQLite cache, stats, recommendations, scrobbling, backups, Link sync. |
| `crates/trk0-sources` | Built-in direct 320 kbps and lossless resolvers, racing, circuit breakers, and the loopback-only range relay. |
| `crates/trk0-crypto` · `trk0-recognition` | Stream signature/decipher helpers and Android on-device audio recognition (iOS uses ShazamKit). |
| `crates/trk0-uniffi` | UniFFI interface generating Kotlin and Swift bindings for the thin React Native module. |
| `brand/` | TrK0 identity: SVG/PNG masters, brand board, and asset generators. |
| `reference/` | Unmodified upstream snapshots of Echo's 320 kbps (MIT) and lossless (GPL-3.0) add-ons, used as porting references. |

All compilation and packaging runs in **GitHub Actions**; no local build toolchain is required.

### Roadmap

| Phase | Scope | Status |
|:--|:--|:--:|
| **M0** | Foundation — monorepo, MissingCore fork, Rust workspace, UniFFI bridge, cloud CI | Done (device baseline pending) |
| **M1** | Identity + iOS shell — full TrK0 branding, iOS target boots with the MissingCore UI shell | Branding done; iOS shell deferred |
| **M2** | Rust core v1 + streaming — InnerTube client, SQLite cache, downloads, native audio | Done on Android (InnerTube streaming; direct 320 kbps/lossless land in M6); iOS deferred |
| **M3** | Player + playback parity — Now Playing, queue, lyrics, background playback, gapless, download manager | Done on Android: gapless, built-in lyrics providers, badges, download manager (crossfade deferred — no exposed native API) |
| **M4** | Discovery + library — Home/Explore/Charts/Podcasts, Flow, stats + Rewind, metadata tools, themes, imports | Done on Android: Discover, Flow autoplay, Spotify list import, CSV helpers (recognition/Ambient/DNA deferred) |
| **M5** | Integrations + platform — scrobbling, sharing, widgets, Android Auto | Done on Android: ListenBrainz/Last.fm outbox + song.link share (Discord/Link/Cast deferred) |
| **M6** | Audio Lab + direct sources — 10-band EQ, 320 kbps + lossless direct playback, loopback relay | Done in Rust: JioSaavn 320, six lossless providers, loopback relay, Sources health panel (spatial/USB DAC deferred) |
| **M7** | iOS parity + polish — CarPlay, Live Activities, background downloads, HIG polish, TestFlight/self-build packaging | Deferred (Android-first v1.0) |
| **M8** | Hardening + v1.0 — full test suites, screenshot regression, audits, signed APKs, release candidate | In progress: Rust + typecheck green; signed APK via release workflow |

The [parity matrix](./docs/agency/parity-matrix.md) is the single source of truth for v1.0 scope.

### Brand

<p align="center">
  <img src="./brand/preview/brand-board.png" width="560" alt="TrK0 brand board — dot-matrix wordmark, symbol, app icons, and palette" />
</p>

TrK0's identity is a five-row dot-matrix wordmark and a 5×5 dot-matrix **0** ring with a red core. The palette is monochrome plus one red accent: Ink `#080808`, Paper `#F2F2F0`, Red `#D71921`. Full guidelines, geometry, and asset inventory live in [docs/BRAND.md](./docs/BRAND.md).

---

### Install

> [!NOTE]
> Signed Android APKs are published on [GitHub Releases](https://github.com/Shoislam0311/TrK0/releases). `v0.2.0` is an early Android checkpoint; the next and final release is `v1.0.0`, published once M3–M6 and the parity matrix are complete. There are no intermediate versions between `v0.2.0` and `v1.0.0`. Debug builds remain available as CI artifacts.

| Platform | Install today | Public release plan |
|:--|:--|:--|
| **Android** | Download the latest `trk0-<version>-arm64-v8a.apk` from [GitHub Releases](https://github.com/Shoislam0311/TrK0/releases) and open it on the phone (or `adb install -r <file>`). Installs as `com.trk0.music`. Prefer `x86_64` only for emulators. CI also publishes the `trk0-baseline-debug-apk` artifact (`com.trk0.music.dev`). | Signed APKs on GitHub Releases. No Google Play. |
| **iOS** | Unsigned Simulator build from the **iOS Simulator build (skeleton)** workflow artifacts (Apple Silicon simulator; requires macOS + Xcode to install). | TestFlight and self-build once an Apple Developer account is configured. No App Store. |

### Build from source

TrK0 is built in the cloud. Compiling the Rust cross-target libraries, Gradle, CocoaPods, and Xcode all happen in GitHub Actions; local work is limited to source editing, documentation, and lightweight static checks.

```bash
git clone https://github.com/Shoislam0311/TrK0.git
cd TrK0

# Read the cloud build and artifact guide
cat docs/BUILD.md
```

| Check | Where it runs | Command |
|:--|:--|:--|
| Rust workspace tests + UniFFI bindings smoke | `ubuntu-latest` | `cargo test --workspace` |
| App typecheck | Android + iOS jobs | `pnpm typecheck` in `apps/mobile` |
| Android debug APK | `ubuntu-latest` | `./gradlew assembleDebug` after the Rust `.so` and bindings stages |
| Android release APK | `ubuntu-latest` (tag `v*`) | `./gradlew assembleRelease` in `.github/workflows/release.yml`, attached to a GitHub Release |
| iOS Simulator build | `macos-latest` | Expo prebuild → CocoaPods → `xcodebuild` (unsigned) |

See [docs/BUILD.md](./docs/BUILD.md) for workflow details, tool versions, the React Native bridge, and scripts. Contributions are covered in [CONTRIBUTING.md](./CONTRIBUTING.md).

### Documentation

| Document | What it covers |
|:--|:--|
| [PLAN.md](./docs/PLAN.md) | Final product plan, architecture, scope, milestones, risks |
| [BUILD.md](./docs/BUILD.md) | Cloud CI workflows, tool versions, test APK installation |
| [BRAND.md](./docs/BRAND.md) | Brand geometry, palette, typography, asset inventory |
| [SOURCES.md](./docs/SOURCES.md) | Direct 320 kbps + lossless porting map and loopback relay |
| [HOSTING.md](./docs/HOSTING.md) | Why TrK0 needs no server |
| [API_KEYS.md](./docs/API_KEYS.md) | Free accounts, optional keys, and secret-handling rules |
| [UPSTREAM.md](./docs/UPSTREAM.md) | Tracked upstream repositories and sync policy |
| [lyrics.md](./docs/lyrics.md) | Lyrics lookup order, formats, and provider setup |
| [android-auto.md](./docs/android-auto.md) | Android Auto status and developer testing |
| [parity-matrix.md](./docs/agency/parity-matrix.md) | v1.0 release checklist and feature audit |
| [PRIVACY.md](./PRIVACY.md) | What stays on your device and what leaves it |
| [SECURITY.md](./SECURITY.md) | Private vulnerability reporting and security boundary |
| [CONTRIBUTING.md](./CONTRIBUTING.md) | Build rules, branching, commits, review bar, release flow |
| [TERMS.md](./TERMS.md) | Acceptable use, third-party services, disclaimers |
| [CHANGELOG.md](./CHANGELOG.md) | Notable changes |
| [NOTICE](./NOTICE) · [ATTRIBUTIONS.md](./ATTRIBUTIONS.md) | Upstream licenses, credits, and notices |

---

### Contributing, security & support

- **Contributions:** read [CONTRIBUTING.md](./CONTRIBUTING.md) before opening a pull request. Keep the MissingCore parity, the serverless boundary, and the TrK0 brand intact.
- **Bugs & feature requests:** use [GitHub Issues](https://github.com/Shoislam0311/TrK0/issues). Search existing reports first.
- **Security:** do **not** open a public issue for vulnerabilities. Report privately per [SECURITY.md](./SECURITY.md).
- **Support:** TrK0 is free and has no paid tier. There is nothing to buy; the best support is a clear bug report, a fix, or sharing the project.

### License

TrK0 is licensed under **AGPL-3.0-only** — see [LICENSE](./LICENSE). Forked and referenced upstream code keeps its own license and notices; see [NOTICE](./NOTICE) and [ATTRIBUTIONS.md](./ATTRIBUTIONS.md).

TrK0 is not affiliated with MissingCore, Echo Music, YouTube, Google, JioSaavn, Qobuz, Deezer, Last.fm, ListenBrainz, Discord, Spotify, Genius, Apple, or any other service mentioned in this repository. It is provided for personal, lawful use; you are responsible for complying with the terms of service of any third-party service you use.

---

<div align="center">
  <sub>
    Built with care &middot; Android + iOS &middot; Open source under the <a href="./LICENSE">AGPL-3.0-only</a><br>
    <i>TrK0 &middot; music without the noise</i><br>
    The TrK0 name and icon are not covered by the license — please don't distribute copies that present themselves as TrK0.
  </sub>
</div>
