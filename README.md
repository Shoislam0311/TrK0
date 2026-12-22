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
> **Status — M0 · Foundation.** TrK0 is in active development and has **no public release yet**. Every push is compiled in the cloud: CI produces a debug Android APK and an unsigned iOS Simulator build. Public v1.0 ships only when every item in the [parity matrix](./docs/agency/parity-matrix.md) is complete.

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
| Android + iOS | Yes | Android | Android |
| Ads, accounts or paywalls | None | None | None |

### What ships in v1.0

- **Playback & library** — the exact MissingCore Now Playing screen, vinyl-record seekbar, queue sheet, local library, metadata editor, custom themes and fonts, widgets, Android Auto and CarPlay. Native audio runs on Android Media3/ExoPlayer and iOS AVPlayer/AVAudioEngine.
- **Streaming & discovery** — ad-free YouTube Music streaming, Home, Explore, Charts, Moods, Podcasts, Search, TrK0 Find (music recognition), TrK0 Flow (smart queue), Music Flow, Ambient Mode, and Music DNA.
- **Built-in direct sources** — 320 kbps (JioSaavn) and lossless (six public providers) resolved inside the Rust engine, with provider racing, a circuit breaker, and a provider health panel. No extension servers and no user-supplied URLs.
- **Lyrics & Audio Lab** — multi-provider synced and word-by-word lyrics, optional AI translation with your own key, 10-band EQ with AutoEq, spatial audio, and USB DAC / Hi-Res telemetry.
- **Integrations** — Last.fm and ListenBrainz scrobbling with an offline outbox, Discord Rich Presence, song.link sharing, TrK0 Link LAN sync, listening stats and TrK0 Rewind, backups, and Spotify playlist import.
- **Removed by design** — TrK0 Rooms / group listening and hosted add-on servers are not part of the product.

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
| **M0** | Foundation — monorepo, MissingCore fork, Rust workspace, UniFFI bridge, cloud CI | In progress |
| **M1** | Identity + iOS shell — full TrK0 branding, iOS target boots with the MissingCore UI shell | Planned |
| **M2** | Rust core v1 + streaming — InnerTube client, SQLite cache, downloads, native audio on both platforms | Planned |
| **M3** | Player + playback parity — Now Playing, queue, lyrics, background playback, gapless/crossfade, download manager | Planned |
| **M4** | Discovery + library — Home/Explore/Charts/Podcasts, TrK0 Find/Flow, stats + Rewind, metadata tools, themes, imports | Planned |
| **M5** | Integrations + platform — scrobbling, Discord, sharing, widgets, Android Auto/CarPlay, TrK0 Link, Cast/AirPlay | Planned |
| **M6** | Audio Lab + direct sources — 10-band EQ, spatial audio, 320 kbps + lossless direct playback, loopback relay | Planned |
| **M7** | iOS parity + polish — CarPlay, Live Activities, background downloads, HIG polish, TestFlight/self-build packaging | Planned |
| **M8** | Hardening + v1.0 — full test suites, screenshot regression, audits, signed APKs, release candidate | Planned |

The [parity matrix](./docs/agency/parity-matrix.md) is the single source of truth for v1.0 scope.

### Brand

<p align="center">
  <img src="./brand/preview/brand-board.png" width="560" alt="TrK0 brand board — dot-matrix wordmark, symbol, app icons, and palette" />
</p>

TrK0's identity is a five-row dot-matrix wordmark and a 5×5 dot-matrix **0** ring with a red core. The palette is monochrome plus one red accent: Ink `#080808`, Paper `#F2F2F0`, Red `#D71921`. Full guidelines, geometry, and asset inventory live in [docs/BRAND.md](./docs/BRAND.md).

---

### Install

> [!NOTE]
> There is no public release yet. Test builds are available as CI artifacts while M0 is in progress.

| Platform | Test build today | Public release plan |
|:--|:--|:--|
| **Android** | Download the `trk0-baseline-debug-apk` artifact from the latest successful **CI (cloud only)** run, unzip it, then run `adb install -r app-debug.apk` or copy the APK to the phone and open it. Debug builds install as `com.trk0.music.dev`. | Signed APKs on [GitHub Releases](https://github.com/Shoislam0311/TrK0/releases). No Google Play. |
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
