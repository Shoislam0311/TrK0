<div align="center">
  <img src="./brand/png/readme-banner-1280x320.png" width="760" alt="TrK0" />

  <br>

  # TrK0

  <p><i>A quiet, serverless music player for Android and iOS</i></p>

  <p>
    <a href="https://github.com/Shoislam0311/TrK0/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/Shoislam0311/TrK0/ci.yml?branch=main&style=for-the-badge&label=CI&labelColor=080808&color=D71921" alt="CI status" /></a>
    <a href="https://github.com/Shoislam0311/TrK0/actions/workflows/ios-simulator.yml"><img src="https://img.shields.io/github/actions/workflow/status/Shoislam0311/TrK0/ios-simulator.yml?branch=main&style=for-the-badge&label=iOS%20Simulator&labelColor=080808&color=D71921" alt="iOS Simulator CI status" /></a>
    <a href="https://shoislam0311.github.io/TrK0/"><img src="https://img.shields.io/badge/Website-TrK0-D71921?style=for-the-badge&labelColor=080808" alt="TrK0 website" /></a>
    <a href="https://github.com/Shoislam0311/TrK0/releases/latest"><img src="https://img.shields.io/github/v/release/Shoislam0311/TrK0?style=for-the-badge&label=Release&labelColor=080808&color=D71921" alt="Latest release" /></a>
    <a href="https://github.com/Shoislam0311/TrK0/releases"><img src="https://img.shields.io/github/downloads/Shoislam0311/TrK0/total?style=for-the-badge&label=Downloads&labelColor=080808&color=D71921" alt="Downloads" /></a>
    <img src="https://img.shields.io/badge/Platform-Android%20%2B%20iOS-D71921?style=for-the-badge&labelColor=080808" alt="Platform: Android and iOS" />
    <img src="https://img.shields.io/badge/License-AGPL--3.0--only-D71921?style=for-the-badge&labelColor=080808" alt="License: AGPL-3.0-only" />
    <img src="https://img.shields.io/badge/Stack-Rust%20%2B%20React%20Native-D71921?style=for-the-badge&labelColor=080808" alt="Stack: Rust and React Native" />
  </p>

  <p>
    <a href="https://discord.com/invite/kFajq9R9Ft"><img src="https://img.shields.io/badge/Discord-Join%20the%20community-5865F2?style=for-the-badge&logo=discord&logoColor=white" alt="Join the TrK0 Discord" /></a>
    <a href="https://t.me/aniraku_updates"><img src="https://img.shields.io/badge/Telegram-Updates-26A5E4?style=for-the-badge&logo=telegram&logoColor=white" alt="Telegram updates" /></a>
    <a href="https://patreon.com/ShoIslam"><img src="https://img.shields.io/badge/Patreon-Support%20TrK0-FF4D4D?style=for-the-badge&logo=patreon&logoColor=white" alt="Support TrK0 on Patreon" /></a>
  </p>

  <p>
    <a href="https://shoislam0311.github.io/TrK0/">Website</a> &nbsp;·&nbsp;
    <a href="./SUPPORT.md">Support</a> &nbsp;·&nbsp;
    <a href="./CONTRIBUTING.md">Contributing</a> &nbsp;·&nbsp;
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
> **Status — v1.3.5 · Online-only Android release.** TrK0 is now built around an online music library: Online, Downloads, History, Playlists, Artists and Genres. Downloads are available across the app, playlists can be downloaded in one tap, listening history stays on-device, and lyrics support automatic lookup, romanization and karaoke mode. Sign in with your own YouTube Music account (Echo Music–style in-app WebView or cookie paste) for full YouTube Music playback, YouTube Music radio recommendations, timed lyrics, a personalized Home feed and your profile photo imported on-device — with per-source toggles for YouTube Music, JioSaavn, Audius and SoundCloud. Gapless playback, Flow prefetching and an optional crossfade transition are included. The full v1.0 parity audit still tracks [the parity matrix](./docs/agency/parity-matrix.md); iOS work remains deferred.

TrK0 is an unofficial, ad-free, open-source music app for **Android and iOS**. It is built to combine the exact frontend and player experience of [MissingCore/Music](https://github.com/MissingCore/Music) with a shared **Rust engine** and the complete [Echo Music](https://github.com/EchoMusicApp/Echo-Music) feature set.

**Serverless by design.** TrK0 runs no servers: no hosted relay, no add-on server URLs, and no group-listening backend. Built-in 320 kbps (JioSaavn), Audius and SoundCloud audio resolve directly on your device, and a signed-in YouTube Music session resolves exact YouTube Music streams on-device; no relay or extension server is involved.

**Distribution.** Android APKs are published on [GitHub Releases](https://github.com/Shoislam0311/TrK0/releases) — there is no Google Play listing. iOS builds target TestFlight and self-build once signing is configured — no App Store listing. Licensed under **AGPL-3.0-only**.

---

### How TrK0 compares

| Feature | TrK0 (v1.3) | [MissingCore/Music](https://github.com/MissingCore/Music) | [Echo Music](https://github.com/EchoMusicApp/Echo-Music) |
|:--|:--:|:--:|:--:|
| Open source | Yes (AGPL-3.0-only) | Yes (AGPL-3.0-only) | Yes (GPL-3.0) |
| MissingCore UI & vinyl player | Yes | Yes | No |
| Online-only library (downloads, history, playlists) | Yes | No | Partial |
| Local-library tabs & scanner | Removed in v1.3 | Yes | No |
| Ad-free YouTube Music streaming | Yes | No | Yes |
| Built-in 320 kbps audio | Direct, in-app | No | Via add-on server |
| Hosted server required | **No — serverless** | No | For Rooms & add-ons |
| Group listening (Rooms) | Removed by design | No | Yes |
| Gapless + optional crossfade | Yes | Yes | No |
| Word-synced lyrics + karaoke mode | Yes | Partial | Yes |
| Android + iOS | Android in v1.3 (iOS deferred) | Android | Android |
| Ads, accounts or paywalls | None | None | None |

### What ships in v1.3.5 (Android)

- **Online music library** — six root tabs: Online, Downloads, History, Playlists, Artists and Genres. Artists and genres are derived from listened and downloaded tracks; History is built from on-device play events.
- **Downloads everywhere** — download individual tracks from Search, Collections or Track Details, or download an entire playlist in one tap. Already-downloaded tracks are skipped. Downloads are organized into Songs, Artists, Genres and Playlists.
- **On-device playlists** — create playlists from online tracks and export them as M3U, Spotify CSV (Exportify-compatible) or YouTube Music CSV.
- **Smooth autoplay** — gapless preloading remains, TrK0 Flow (on by default) prefetches recommendations before the queue runs out and extends it when it ends, Start Radio builds a queue from any online track, and Playback Settings includes an optional 0–12 second crossfade transition.
- **YouTube Music account (Echo Music–style auth)** — the splash/onboarding screen and Online Home prompt to sign in; **Settings → YouTube Music account** signs in with Google in an allowlisted in-app WebView (masked UA, cookie + `visitorData` + `dataSyncId` capture, account validation, then WebView storage cleanup) or accepts a pasted `music.youtube.com` cookie header. A signed-in session enables full YouTube Music playback through InnerTube `/player` (`SAPISIDHASH` auth, no bundled credentials), YouTube Music radio/Flow recommendations, a personalized Home feed, and YouTube Music timed/plain lyrics as a built-in lyric provider. Your display name, handle and profile photo are imported on-device and shown in Settings; sign-out deletes the cookie, cached data, WebView storage and saved photo. WebView sessions refresh rotated cookies from the live WebView jar on startup/foreground, and expired/invalid sessions are detected and cleared automatically instead of showing a false signed-in state.
- **Per-source audio toggles + source switcher** — **Settings → Audio Sources** lets you enable or disable YouTube Music, JioSaavn, Audius and SoundCloud individually, pick a global **Default source** (Auto or one enabled source) and keep the JioSaavn 320 kbps preference. An **Audio source** sheet (same availability model as the lyrics source sheet, opened from the lyrics overlay actions or the track sheet) probes every enabled source for the current track, disables unavailable sources, and lets you force a source just for that track, reloading playback immediately. Disabled sources are skipped for playback, downloads and recommendations; YouTube Music metadata, Home and lyrics keep working when its audio source is off.
- **Lyrics suite** — automatic lyrics lookup per track (lrc.red, LRCLIB word/synced/plain, YouTube Music, Better Lyrics), validated against track metadata/script, cached and download-embedded lyrics, per-track source override, line- and word-synced display, fully offline Latin-script romanization (Hindi/Bengali/Indic schwa, Urdu lexicon, Japanese JMdict/KANJIDIC, Chinese pinyin, Korean aromanize), and a focused karaoke mode with large active-word highlighting. LRCLIB/lrc.red `lyricsfile` YAML (including plain-only `lines: []` + `plain: |-` documents), plain LRC metadata and namespace-less TTML are parsed cleanly; v1.3.5 clears cached online-track lyrics and removes any lingering NetEase provider.
- **Streaming & discovery** — YouTube Music metadata browsing (Home, Search, Collections) with a personalized continuation-filled Home feed when signed in, a crowded deduped Online Home feed, artist pages that expand the full songs playlist and every Albums/Singles/Videos/Live shelf via their "More" endpoints with inline grids, Start Radio and TrK0 Flow recommendations from YouTube Music auto-radio first (when enabled) with JioSaavn/Audius/SoundCloud catalog graphs as fallback and the chosen default source respected.
- **Built-in direct sources** — JioSaavn (up to 320 kbps), Audius (public catalog) and SoundCloud (public catalog, HLS/AAC) resolve audio inside the Rust engine, with catalog-aware matching (multi-artist and parenthetical title variants), failed-stream auto-skip, a provider health panel, and a Start Radio action. Signed-in users try YouTube Music first and fall back to enabled catalogs; anonymous users keep catalogs first with YouTube Music as a last resort. No extension servers and no user-supplied URLs.
- **In-app legal & docs** — License, Terms, Privacy, Changelog, Attributions & Notices, Android Auto guide, Lyrics Providers guide and an About TrK0 projects/credits screen are bundled inside the app (no browser redirects for docs).
- **Audio & integrations** — 10-band EQ with AutoEq, ReplayGain, sleep timer, widgets, Android Auto, scrobbling (Last.fm/ListenBrainz), song.link sharing, listening stats and TrK0 Rewind, and JSON/M3U/CSV backup.
- **Removed by design** — local-library tabs, local scanning, online discovery/import shortcuts, TrK0 Rooms / group listening, hosted add-on servers, and AI lyrics translation.

**Not in v1.3.5** (deferred, not silently dropped): iOS/CarPlay, Google Cast/AirPlay, Discord Rich Presence, TrK0 Link LAN sync, USB DAC/spatial suite, YouTube PoToken/BotGuard handling for age-restricted or paid streams, music recognition, Ambient Mode, Music DNA, Music Flow, true overlapping crossfade (the native player exposes no dual-stream API; TrK0 uses a configurable fade transition), SponsorBlock, Canvas, community translations, and the screenshot parity audit. See the parity matrix for per-row status.

---

### Architecture

| Layer | Responsibility |
|:--|:--|
| `apps/mobile/` | Real fork of MissingCore/Music (React Native + Expo, TypeScript). Keeps upstream screens, navigation, theme, animations, and player intact. |
| `crates/trk0-core` | Rust engine: InnerTube metadata (search, Home with continuations, browse), signed-in YouTube Music player + account profile + lyrics, YouTube Music radio recommendations, per-source toggles, stream resolution via built-in catalogs, lyrics, downloads, SQLite cache, stats, scrobbling, backups, Link sync. |
| `crates/trk0-sources` | Built-in audio catalogs: JioSaavn (up to 320 kbps), Audius and SoundCloud, plus their radio/related graphs. |
| `crates/trk0-crypto` · `trk0-recognition` | Stream signature/decipher helpers and Android on-device audio recognition (iOS uses ShazamKit). |
| `crates/trk0-uniffi` | UniFFI interface generating Kotlin and Swift bindings for the thin React Native module. |
| `brand/` | TrK0 identity: SVG/PNG masters, brand board, and asset generators. |
| `reference/` | Unmodified upstream snapshots of Echo's 320 kbps add-on (MIT), used as a porting reference. |

All compilation and packaging runs in **GitHub Actions**; no local build toolchain is required.

### Roadmap

| Phase | Scope | Status |
|:--|:--|:--:|
| **M0** | Foundation — monorepo, MissingCore fork, Rust workspace, UniFFI bridge, cloud CI | Done (device baseline pending) |
| **M1** | Identity + iOS shell — full TrK0 branding, iOS target boots with the MissingCore UI shell | Branding done; iOS shell deferred |
| **M2** | Rust core v1 + streaming — InnerTube metadata client, SQLite cache, downloads, native audio | Done on Android (audio resolved by built-in JioSaavn/Audius/SoundCloud catalogs and signed-in YouTube Music since v1.3.4); iOS deferred |
| **M3** | Player + playback parity — Now Playing, queue, lyrics, background playback, gapless, download manager | Done on Android: gapless, optional fade crossfade, karaoke lyrics, romanization, badges, download manager |
| **M4** | Discovery + library — Home/Explore/Charts/Podcasts, Flow, stats + Rewind, metadata tools, themes, imports | Done on Android: Discover, Flow autoplay, Spotify list import, CSV helpers (recognition/Ambient/DNA deferred) |
| **M5** | Integrations + platform — scrobbling, sharing, widgets, Android Auto | Done on Android: ListenBrainz/Last.fm outbox + song.link share (Discord/Link/Cast deferred) |
| **M6** | Audio Lab + direct sources — 10-band EQ, 320 kbps direct playback | Done in Rust: JioSaavn 320, Audius, Sources health panel (spatial/USB DAC deferred) |
| **M7** | iOS parity + polish — CarPlay, Live Activities, background downloads, HIG polish, TestFlight/self-build packaging | Deferred (Android-first v1.0) |
| **M8** | Hardening + release — full test suites, screenshot regression, audits, signed APKs, release candidate | v1.3.5: Rust + typecheck + Jest green; live signed-in stream/download/lyrics/Home probe verified; signed APK via release workflow; on-device verification pending |

The [parity matrix](./docs/agency/parity-matrix.md) is the single source of truth for release scope.

### Brand

<p align="center">
  <img src="./brand/preview/brand-board.png" width="560" alt="TrK0 brand board — dot-matrix wordmark, symbol, app icons, and palette" />
</p>

TrK0's identity is a five-row dot-matrix wordmark and a 5×5 dot-matrix **0** ring with a red core. The palette is monochrome plus one red accent: Ink `#080808`, Paper `#F2F2F0`, Red `#D71921`. Full guidelines, geometry, and asset inventory live in [docs/BRAND.md](./docs/BRAND.md).

---

### Install

> [!NOTE]
> Signed Android APKs are published on [GitHub Releases](https://github.com/Shoislam0311/TrK0/releases). The current release is **v1.3.5** (`com.trk0.music`). There is no Google Play listing. Debug builds remain available as CI artifacts.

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
| [SOURCES.md](./docs/SOURCES.md) | Direct 320 kbps + Audius resolution order and matching |
| [HOSTING.md](./docs/HOSTING.md) | Why TrK0 needs no server |
| [API_KEYS.md](./docs/API_KEYS.md) | Free accounts, optional keys, and secret-handling rules |
| [UPSTREAM.md](./docs/UPSTREAM.md) | Tracked upstream repositories and sync policy |
| [lyrics.md](./docs/lyrics.md) | Lyrics lookup order, formats, and provider setup |
| [android-auto.md](./docs/android-auto.md) | Android Auto status and developer testing |
| [parity-matrix.md](./docs/agency/parity-matrix.md) | Release checklist and feature audit |
| [PRIVACY.md](./PRIVACY.md) | What stays on your device and what leaves it |
| [SECURITY.md](./SECURITY.md) | Private vulnerability reporting and security boundary |
| [SUPPORT.md](./SUPPORT.md) | Community channels, voluntary support, and USDT details |
| [CONTRIBUTING.md](./CONTRIBUTING.md) | Build rules, branching, commits, review bar, release flow |
| [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md) | Community expectations and enforcement |
| [TERMS.md](./TERMS.md) | Acceptable use, third-party services, disclaimers |
| [CHANGELOG.md](./CHANGELOG.md) | Notable changes |
| [NOTICE](./NOTICE) · [ATTRIBUTIONS.md](./ATTRIBUTIONS.md) | Upstream licenses, credits, and notices |

---

### Community & support

TrK0 is free, ad-free, and serverless — there is no subscription, login, or paid tier. Voluntary support funds release builds, testing, and open-source maintenance, and never changes access to app features. Official community channels are shared with [Aniraku](https://github.com/Aniraku/Aniraku-App).

| Channel | Where to find us |
|:--|:--|
| Discord | [Join the community](https://discord.com/invite/kFajq9R9Ft) — chat and release news |
| Telegram | [@aniraku_updates](https://t.me/aniraku_updates) — release and maintenance updates |
| Patreon | [ShoIslam](https://patreon.com/ShoIslam) — recurring support |
| USDT · BSC (BEP20) | `0x4f30f37d12a55245b30e847bad3e2243d87f8377` — one-time support |

> [!WARNING]
> Send **USDT on BSC (BEP20) only**. Any other coin or network can be lost permanently. TrK0 maintainers will never DM you first asking for money.

See [SUPPORT.md](./SUPPORT.md) for the full support guide.

---

### Contributing, security & support

- **Contributions:** read [CONTRIBUTING.md](./CONTRIBUTING.md) before opening a pull request. Keep the MissingCore parity, the serverless boundary, and the TrK0 brand intact.
- **Bugs & feature requests:** use [GitHub Issues](https://github.com/Shoislam0311/TrK0/issues). Search existing reports first.
- **Security:** do **not** open a public issue for vulnerabilities. Report privately per [SECURITY.md](./SECURITY.md).
- **Support:** TrK0 is free and has no paid tier. Read [SUPPORT.md](./SUPPORT.md) for community links and voluntary support options; a clear bug report, a fix, or sharing the project also helps.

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
