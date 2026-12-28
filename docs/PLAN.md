# Product & build plan

> **Version:** 1.3.5 — Signed-in YouTube Music fixes · **Updated:** 2026-12-28
> **Status:** Android release `v1.3.5` prepared — per-source audio toggles, YouTube Music radio recommendations, on-device profile photo import, splash sign-in prompt, in-app legal/docs/credits screens, signed-in YouTube Music playback fixed (anonymous visitorData for VISIONOS, full direct streams/downloads verified), continuation-filled Home feed (12 shelves), signed-in lyrics and personalized Home (cookie-based `SAPISIDHASH` auth, no bundled account), multi-artist catalog matching fix, online-only navigation, Downloads/History/derived Artists/Genres, on-device playlists with bulk download and CSV export, Spotify/YouTube Music-style Home feed, built-in JioSaavn + Audius + SoundCloud audio with catalog radio/Start Radio, automatic lyrics with full offline romanization (Indic, Urdu, Japanese, Chinese, Korean), karaoke mode and lyrics embedded in downloaded songs, gapless/Flow autoplay and optional fade crossfade. M0–M6 are complete on Android; iOS work remains deferred.

| Field | Value |
| --- | --- |
| Product | **TrK0** |
| Platforms | Android + iOS |
| Package / bundle ID | `com.trk0.music` |
| Deep-link scheme | `trk0` |
| License | AGPL-3.0-only |
| UI base | Real fork of [MissingCore/Music](https://github.com/MissingCore/Music) (`dev`) |
| Engine | Shared Rust workspace via UniFFI, native audio per platform |
| Hosting | **None — 100% serverless** |
| Distribution | GitHub Releases (Android APK); TestFlight / self-build (iOS). No Play Store or App Store. |

## Contents

1. [What TrK0 is](#1-what-trk0-is)
2. [Locked decisions](#2-locked-decisions)
3. [Architecture](#3-architecture)
4. [APIs, keys & accounts](#4-apis-keys--accounts)
5. [Feature scope — v1.3 release gates](#5-feature-scope--v13-release-gates)
6. [Hosting — none](#6-hosting--none)
7. [Milestones](#7-milestones)
8. [Execution model](#8-execution-model)
9. [Quality, security & release gates](#9-quality-security--release-gates)
10. [Risks & mitigations](#10-risks--mitigations)
11. [External prerequisites](#11-external-prerequisites)
12. [M0 foundation checklist](#12-m0-foundation-checklist)

---

## 1. What TrK0 is

TrK0 is an unofficial, ad-free, open-source music app that combines:

1. **The exact frontend and player experience of MissingCore's _Music_** — the same screens, navigation, theme, animations, local-library tools, vinyl-record seekbar player, metadata editor, widgets, and monochrome dot-matrix design.
2. **The complete Echo Music feature set** — ad-free YouTube Music streaming, offline downloads, built-in 320 kbps and lossless audio, the lyrics suite, discovery (Home, Explore, Charts, Moods, Podcasts), music recognition, Audio Lab, scrobbling, widgets, Android Auto, Cast, LAN sync, stats and Rewind, and more.

It runs on **Android and iOS**, with a shared **Rust engine** that does the heavy work inside the app. **No TrK0 server is required for any feature.**

### Removed from scope

- **TrK0 Rooms / Listen Together** — no group-listening feature and no WebSocket relay.
- **Extension / add-on servers** — no self-hosted 320 kbps or lossless servers, no custom add-on server URL manager, no hosted manifests, no Docker image, no domain. Both audio sources are built directly into the app.
- **Hosted infrastructure** — no VPS, reverse proxy, or external relay.
- **AI lyrics translation** — removed from scope; lyrics stay multi-provider, synced, and word-by-word with no LLM translation.

---

## 2. Locked decisions

| Topic | Decision |
| --- | --- |
| **Name** | **TrK0** |
| **App / bundle ID** | `com.trk0.music` for Android and iOS |
| **Feature renames** | Echo Find → **TrK0 Find** · Echo Brain → **TrK0 Flow** · Echo Connect → **TrK0 Link** · Wrapped → **TrK0 Rewind** · Glyph visualisation → **Pulse** visualiser |
| **UI base** | Fork `MissingCore/Music` (`dev` branch), React Native / Expo / TypeScript, for the exact UI/UX |
| **Engine** | Rust workspace shared by both platforms via UniFFI; native audio per platform (Android Media3/ExoPlayer; iOS AVPlayer/AVAudioEngine) |
| **Platforms** | Android + iOS only. No desktop client. |
| **Hosting** | **None — 100% serverless.** No relay, VPS, add-on servers, domain, or container registry. Audio goes device ↔ source directly. Only GitHub Releases/Pages/Actions (free static/CI) is used. |
| **320 kbps** | Built into Rust (`trk0-sources`) — direct client for the public JioSaavn web API. No server, no key. |
| **Lossless** | Built into Rust (`trk0-sources`) — direct multi-provider resolver and racing, with an **on-device loopback relay** for throttled hosts. No external relay. |
| **Sources UI** | Built-in source controls only (toggle 320 kbps / Lossless, quality preference, provider priority/health). No custom add-on server URLs. |
| **Rooms** | **Removed.** No group listening, no relay. |
| **TrK0 Link** | Echo Connect adapted to mobile-to-mobile LAN use (Android ↔ iOS, phone ↔ tablet): mDNS + 6-digit pairing + library/playlist/preferences sync + playback handoff/remote. Protocol designed so a future desktop client can join. |
| **Release scope** | Android `v1.3.5` is the current release. It fixes signed-in YouTube Music playback/downloads (anonymous visitorData for VISIONOS), fills the Home feed via continuations (12 shelves) and keeps signed-in timed lyrics and personalized Home plus the multi-artist catalog matching fix on top of the online-only library, downloads, history, derived artists/genres, on-device playlists, playlist CSV/M3U export, automatic lyrics, romanization, karaoke mode, Flow prefetch and optional crossfade. Local-library tabs/scanner are removed. Deferred exclusions remain Rooms, hosted add-on servers, AI lyrics translation, iOS, Cast, Discord, LAN sync, recognition and spatial audio. |
| **License** | **AGPL-3.0-only** for the mobile app (required by the MissingCore fork; compatible with Echo's GPL-3.0). The 320 kbps port keeps MIT attribution; the lossless port keeps GPL-3.0 attribution. |
| **Distribution** | Android signed APK via GitHub Releases (optional F-Droid later); iOS self-build / TestFlight. No App Store or Play Store. No monetization. |
| **iOS builds & QA** | Cloud macOS CI; no Apple ID yet → iOS Simulator until a free Apple ID (7-day device builds) or Apple Developer Program ($99/yr: TestFlight, push, CarPlay) is set up. QA hardware: Android phone + iOS Simulator. |

**Why Rust is the engine and not the UI:** keeping MissingCore's real React Native UI is the only way to deliver the _exact_ frontend. Rust replaces Kotlin/Java/TypeScript logic for everything cross-platform: streaming, parsing, crypto, direct sources, search, lyrics aggregation, downloads, database, stats, and sync. Memory and CPU claims are measured (§9), not assumed.

**Why AGPL-3.0:** forking MissingCore's code makes the combined app AGPL-3.0, which is compatible with Echo's GPL-3.0. The trade-off is no App Store (AGPL conflicts with Apple's terms and DRM) — accepted.

---

## 3. Architecture

```text
TrK0/
├── apps/
│   └── mobile/                       # React Native / Expo app — fork of MissingCore/Music (AGPL-3.0)
│       ├── src/                      # MissingCore UI/UX (Tailwind/uniwind, Reanimated, Zustand, Jotai, Drizzle, TanStack Query)
│       ├── modules/trk0-core/        # RN TurboModule/Expo Module wrapping Rust via UniFFI
│       ├── android/                  # Android native project (com.trk0.music)
│       └── ios/                      # iOS native project (Swift): audio, WidgetKit, Live Activities, CarPlay, background
├── crates/
│   ├── trk0-core/                    # Rust engine: InnerTube, search/discovery, stream resolution, lyrics aggregation,
│   │                                 #   downloads, SQLite, cache, stats, recommendations, Spotify import,
│   │                                 #   scrobbling, backups, Link sync
│   ├── trk0-sources/                 # Built-in direct audio sources:
│   │                                 #   • JioSaavn 320 kbps client (port of Echo's saavn-320 logic)
│   │                                 #   • Lossless multi-provider resolver + racing + circuit breaker
│   │                                 #   • On-device loopback range relay for throttled hosts (localhost only)
│   ├── trk0-crypto/                  # signature/decipher helpers (ported from Echo's approach)
│   ├── trk0-recognition/             # audio fingerprinting/VAD for Android (iOS uses native ShazamKit)
│   └── trk0-uniffi/                  # UniFFI interface → Kotlin + Swift bindings
├── reference/
│   ├── echo-saavn-320/               # snapshot of EchoMusicApp/320kbs-extension (MIT) for porting reference + attribution
│   └── echo-lossless/                # snapshot of EchoMusicApp/lossless-extension (GPL-3.0) for porting reference + attribution
├── brand/                            # brand masters, review board, and asset generators
├── docs/                             # plan, hosting, build, sources, brand, policies, ADRs, parity matrix
├── scripts/                          # cargo-ndk, xcframework, codegen, sync-upstream, release helpers
└── README.md, LICENSE (AGPL-3.0-only), NOTICE, ATTRIBUTIONS.md, PRIVACY.md, SECURITY.md, CONTRIBUTING.md, TERMS.md
```

### 3.1 Layers

| Layer | Tech | Responsibility |
| --- | --- | --- |
| **UI** | React Native/Expo — MissingCore fork | Exact MissingCore screens, components, navigation, theme, player UI, local-library tools. Echo's streaming surfaces (Home, Explore, Charts, Podcasts, Search, etc.) are new screens built in the same visual system. |
| **Rust core** | Rust + UniFFI + tokio + reqwest + SQLite | All shared logic: InnerTube auth/API, search/discovery, stream resolution, lyrics providers, downloads, offline cache, database, stats, recommendations, Spotify import, scrobbling, backups, Link protocol. |
| **Sources engine** | Rust `trk0-sources` | Direct 320 kbps and lossless resolution inside the app; on-device loopback relay for hosts that throttle single connections; provider health/fallback. |
| **Native audio** | Android: Media3/ExoPlayer (existing `react-native-audio-browser`) · iOS: new Swift module on `AVPlayer`/`AVAudioEngine` | Background playback, queue, gapless/crossfade, EQ/spatial DSP, sleep timer, lock-screen controls. |
| **Platform modules** | Android: existing MissingCore native modules + new ones · iOS: new Swift/WidgetKit | Widgets, Live Activities/Dynamic Island, CarPlay/Android Auto, Cast/AirPlay, local network, media/files access, ringtone (Android only). |

### 3.2 How serverless direct audio works

**320 kbps (built into `trk0-sources`):**

- Echo's `saavn-320` logic is a thin client for JioSaavn's public web endpoint (`www.jiosaavn.com/api.php`, no API key, no secret). It maps a TrK0 track to a JioSaavn song ID, reads the download links, picks the highest AAC bitrate (up to 320 kbps), and returns the direct CDN URL.
- Rust makes the same HTTP calls directly from the device; the native player fetches audio straight from JioSaavn's CDN.
- Track matching happens in-app from the current track's title/artist/duration (same search the add-on did), with per-track caching in local SQLite.

**Lossless (built into `trk0-sources`):**

- Ports the six public providers from Echo's lossless add-on into Rust: Qobuz-DL (`qobuz-dll.foreyou.workers.dev`), LastBabe (`lastbabe.velixir.run`, including its SHA-256 proof-of-work challenge/mint flow), Monochrome (`tracks.monochrome.st`), Deezer (`dzr.tabs-vs-spaces.wtf`), Eljohnzc, and Instable (`instable.arcod.xyz`).
- Search queries run in parallel across providers; results are cached. Stream resolution races healthy providers with a circuit breaker for failing, HTML, or rate-limited hosts (same behavior as upstream `racing.ts` + `breaker.ts`).
- `QOBUZ_ID_SECRET`: upstream only uses this to sign opaque IDs handed back to the player. TrK0 generates and keeps a random per-install key inside the Rust engine — no server secret, no user configuration.
- **On-device loopback relay:** some hosts (for example `tracks.monochrome.st`) throttle a single connection below hi-res bitrate. Upstream's `/play` relay downloads the file in parallel HTTP range requests and streams it in order. In TrK0 that relay runs **inside the phone**: a localhost-only HTTP server on `127.0.0.1:<random port>` bound to the app process, fed by parallel range fetches, consumed by the native player. It is not reachable from the network and no third-party server is involved.
- **No external relay, no manifest server, no custom add-on server URLs.** Sources are compiled into the app; provider changes ship in a new app release.

### 3.3 Upstream bases & sync policy

| Upstream | Used for | Base tracked |
| --- | --- | --- |
| `MissingCore/Music` (`dev`) | Forked UI/UX app | Commit SHA in [UPSTREAM.md](./UPSTREAM.md); rebrand + iOS port changes kept minimal and isolated |
| `EchoMusicApp/320kbs-extension` | Porting reference for `trk0-sources` 320 kbps (MIT) | Snapshot in `reference/echo-saavn-320/` + SHA in [UPSTREAM.md](./UPSTREAM.md) |
| `EchoMusicApp/lossless-extension` | Porting reference for `trk0-sources` lossless (GPL-3.0) | Snapshot in `reference/echo-lossless/` + SHA in [UPSTREAM.md](./UPSTREAM.md) |
| `EchoMusicApp/Echo-Music` | Reference/protocol source for Echo features (not forked as an app) | Reference SHAs per feature; logic re-implemented in Rust; no Android app code shipped |
| `EchoMusicApp/Desktop` | Out of scope | Not used |

### 3.4 Build toolchain

- **Builds are cloud-only.** All compiling and packaging happens in GitHub Actions (`ubuntu-latest` for Rust/Android, `macos-latest` for iOS Simulator); local work is source editing, docs, and lightweight static checks only. See [BUILD.md](./BUILD.md).
- **Rust:** `cargo-ndk` for Android `.so`; `aarch64-apple-ios`, `aarch64-apple-ios-sim`, `x86_64-apple-ios` + `xcodebuild -create-xcframework` for iOS.
- **Bridge:** UniFFI generates Kotlin/Swift bindings; a thin RN TurboModule/Expo Module exposes them to JS.
- **iOS:** cloud macOS CI from day one. Simulator builds need no Apple account or signing.
- **Android:** CI installs JDK 21, Android SDK/NDK/CMake, builds the Rust `.so` files and Kotlin bindings, runs typecheck, and uploads the debug APK artifact for sideloading.

---

## 4. APIs, keys & accounts

### 4.1 No key needed

| Service | Method | Notes |
| --- | --- | --- |
| YouTube Music | **InnerTube** (unofficial web/mobile API + account cookie/OAuth) | No official public YT Music streaming API exists. ToS risk and endpoint changes accepted; isolated in Rust. |
| Stream deciphering | Rust port of Echo's stream-resolution approach | Fragile by nature; isolated and tested. |
| 320 kbps | Direct JioSaavn public web API from `trk0-sources` | No key, no server. Best available bitrate up to 320 kbps. |
| Lossless FLAC/Hi-Res | Direct multi-provider client in `trk0-sources` | No key, no server. Public third-party providers can change or block; fixes ship via app updates. |
| Lyrics | LRCLIB + BetterLyrics, KuGou, Paxsenix, YouLyPlus, SimpMusic, Unison | Community endpoints; some may need optional tokens/cookies. |
| Link sharing | Odesli / song.link | Free, keyless. |
| Music DNA fallback | Wikipedia API | Free, keyless. |
| Music recognition | iOS: ShazamKit (native) · Android: `trk0-recognition` | Audio pipeline work on Android. |
| TrK0 Link | mDNS + local HTTP | No server; iOS local-network permission. |
| App updates | GitHub Releases API | Free. |

### 4.2 Accounts / keys required (free unless noted)

| Service | Needs | Used for | Target milestone |
| --- | --- | --- | --- |
| Genius | API client token (developer account) | Music DNA | M4 |
| Last.fm | API key + secret + user auth | Scrobbling | M5 |
| ListenBrainz | User token | Scrobbling | M5 |
| Discord | Application ID | Rich Presence | M5 |
| Spotify Developer | Client ID/secret + redirect URI | Playlist import | M5 |
| Google Cast SDK | Cast app ID | Chromecast | M5 |
| Firebase (optional) | `google-services.json` + `GoogleService-Info.plist` | Analytics/crash reporting | Optional; not enabled by default |
| Apple Developer Program | $99/year | TestFlight, device builds, push, CarPlay entitlement | When device testing/release needs it |
| GitHub | Free account/repo | Source, Releases, Actions including macOS CI | M0 |

### 4.3 Not needed

- No hosting accounts, VPS, domain/DNS, container registry, TLS/reverse proxy, `QOBUZ_ID_SECRET` deployment secret, or bandwidth allowance.
- No official YouTube/YouTube Music Data API key (it does not provide streaming).
- No paid music metadata API; no Play Store or App Store console.

See [API_KEYS.md](./API_KEYS.md) for the full checklist and secret-handling rules.

---

## 5. Feature scope — v1.3 release gates

Excluded by design: **TrK0 Rooms / group listening**, **hosted/custom add-on server support**, and **local-library tabs/scanner** in v1.3. The online library ships with Downloads, History, Playlists and derived Artists/Genres. Rows marked **platform equivalent** use native iOS capabilities where Android's exact mechanism does not exist. Track live status in the [parity matrix](./agency/parity-matrix.md).

### v1.3.5 follow-up To-Do (2026-12-28)

- [x] Per-source audio toggles in **Settings → Audio Sources** for YouTube Music, JioSaavn, Audius and SoundCloud, persisted on-device; disabled sources are skipped for playback, downloads and recommendations.
- [x] YouTube Music radio recommendations (`/next`, `RDAMVM…`) as the first recommendation source for Flow / Start Radio when YouTube is enabled, with enabled catalogs as fallback/top-up.
- [x] Echo Music–style YouTube Music auth: allowlisted Google sign-in WebView, masked UA, cookie + `visitorData` + `dataSyncId` capture, account validation via `account/account_menu`, profile name/handle/photo imported on-device, WebView auth storage cleared on sign-out.
- [x] Splash/onboarding sign-in message + button and signed-out Online Home sign-in card.
- [x] In-app legal/reference pages (License, Terms, Privacy, Changelog, Android Auto, Lyrics Providers, Attributions) and **About TrK0** projects/credits section; docs no longer redirect to the browser.
- [x] Updated Terms, Privacy, README, website and in-app docs for YouTube Music sign-in, cookie storage and on-device profile photo.
- [x] Fix signed-in playback using the anonymous `visitorData` for VISIONOS, drop forced `SOCS` bootstrap cookie, stop sending `onBehalfOfUser`, and follow Home continuation pages (12 shelves).
- [x] **Lyrics parsing fix + cache cleanup**: LRCLIB/lrc.red `lyricsfile` YAML with `lines: []` + `plain: |-`/`|` renders clean plain lyrics; timed YAML keeps word timings; lrc.red plain LRC metadata stripped; namespace-less TTML parsed; word-synced provider skips plain-only files; migration `lyric-providers-v135` removes lingering NetEase providers and clears all cached lyrics for online tracks.
- [x] **Audio source switcher (both modes)**: per-track Audio source sheet (Lyrics-style availability probe; unavailable/disabled sources unclickable; Auto + enabled sources; reloads current track) available from the lyrics overlay actions and track sheet, plus a global Default source selector in Settings → Audio Sources; per-track/global overrides honored by playback, downloads and `source:v5` cache.
- [x] **Full artist page catalogs**: follow top-songs "Show all" playlist and every shelf "More" endpoint/continuation (up to 500 items, deduped), cache `browse:v2`, render full inline grids (verified live: 150 songs, 195 albums, 500 singles/EPs, 150 videos, 15 live sets).
- [x] **Echo Music–style auth details**: allowlisted login WebView hosts (Google/YouTube only), WebView storage/form/password cleanup, account profile/avatar import on-device.
- [x] **Cookie expiry + session validation (Echo Music–style)**: WebView cookie jar refresh on startup/foreground, `logged_in=0` detection → "YouTube session expired" and full session/profile/WebView cleanup, sign-in validation rejects expired cookies while offline/network errors keep the stored session; tests cover expired hydrate, rotated WebView cookie refresh and expired pasted-cookie rejection.
- [x] **Recommendation engine fixes**: preferred default source restricts recommendations to a playable source (YouTube radio vs catalog radio), YouTube radio no longer waits on catalog top-up when it satisfies the limit, video-description bylines filtered; live latency ~1.5–2.4 s (was ~7–8 s).
- [x] **Stale embedded lyrics refresh**: online tracks try provider lyrics before old embedded tags and re-embed fresh provider lyrics into downloaded files; cache cleanup migration prevents old wrong DB lyrics from returning.
- [x] **Audio source sheet edge fixes**: Auto remains selectable when an override is active/probes fail; switching source preserves current playback position.
- [ ] Signed-in YouTube Music library sync / multi-account switching.
- [ ] PoToken/BotGuard handling for age-restricted or paid YouTube streams.
- [ ] On-phone device verification of the v1.3.5 APK.

### A. Playback & streaming

- [ ] Ad-free YouTube Music streaming (search, home, library, playlists, moods/genres, podcasts, charts)
- [ ] YouTube Music account sign-in + library sync
- [ ] Background playback + media notification / lock-screen / Control Center controls
- [ ] Queue management: play next, add to queue, reorder, remove, clear (MissingCore queue UX)
- [ ] Offline downloads (tracks/albums/playlists) + download manager + offline playback
- [ ] Crossfade and gapless playback
- [ ] Sleep timer (MissingCore timer UI)
- [ ] Local media playback alongside streaming
- [ ] Skip silence, audio normalization, playback speed
- [ ] SponsorBlock
- [ ] Pause on mute; resume on Bluetooth
- [ ] Data saver; audio/video mode switch
- [ ] Continue playback on dismiss (MissingCore behavior)
- [ ] Quality/format/codec badges (FLAC, Hi-Res, 320 kbps, LDAC, etc.)
- [ ] Waveform seek slider (MissingCore experimental feature, cached per track)
- [ ] Large playback controls toggle (MissingCore)
- [ ] Set song as ringtone (Android; documented platform equivalent on iOS)
- [ ] Android Auto + Apple CarPlay (CarPlay entitlement requires Apple approval)
- [ ] Google Cast + AirPlay (iOS platform equivalent)
- [ ] Canvas animations
- [ ] App updates from GitHub Releases

### B. Player UX & lyrics

- [ ] Exact MissingCore Now Playing screen and controls
- [ ] Vinyl-record seekbar on Now Playing (24 s per rotation; optional 1.8 s "Standard Vinyl Speed" toggle)
- [ ] Dotted seekbar, dotted dividers, play/pause ring, transitions, haptics
- [ ] Artwork-based ambient background + dynamic colour (opt-in)
- [ ] Up Next / queue sheet with drag reorder
- [ ] Hide player thumbnail; crop album art
- [ ] Multi-provider synced lyrics (LRCLIB, BetterLyrics, KuGou, Paxsenix, YouLyPlus, SimpMusic, Unison) with provider manager
- [ ] Word-by-word lyrics + lyric animations
- [ ] Full-screen lyrics / player modes and missing-lyrics states

### C. Library & personalization

- [ ] Tracks, Albums, Artists (multi-artist), Genres, Playlists, Favorites, Recently Played
- [ ] Folder browsing
- [ ] Local metadata editor (database-level, non-destructive)
- [ ] Multi-select via long-press (~0.5 s): favourite, add to playlist, create & add, remove, hide
- [ ] Per-entity artwork customization (album, artist, genre, playlist, track)
- [ ] Hidden tracks + blocked artists
- [ ] Custom themes: create, import/export JSON, light/dark/system, live previews
- [ ] Custom fonts upload (`.ttf`/`.otf`, single-weight handling)
- [ ] ReplayGain
- [ ] M3U import/export
- [ ] CSV import + backup & restore
- [ ] Spotify playlist import
- [ ] Listening stats + TrK0 Rewind + share card (9:16 PNG/GIF)
- [ ] UI density, high refresh rate, hide thumbnails/videos/shorts
- [ ] Home-screen widgets: 4 widget variants + monochrome media widget + Pulse visualiser (Android: existing widget stack rebranded; iOS: WidgetKit)
- [ ] iOS Live Activities / Dynamic Island / Lock Screen controls (iOS platform equivalent)

### D. Discovery

- [ ] Home feed
- [ ] Search (songs, albums, artists, playlists, podcasts)
- [ ] Explore / Charts
- [ ] Moods & Genres
- [ ] Podcasts
- [ ] TrK0 Find (music recognition) + Android Quick Settings tile + iOS Control Center control
- [ ] TrK0 Flow (momentum/auto-queue + smart recommendations)
- [ ] Music Flow (vertical swipe discovery)
- [ ] Ambient Mode
- [ ] Music DNA (Genius with Wikipedia fallback)

### E. Audio Lab & built-in direct sources

- [ ] Built-in 320 kbps direct source (JioSaavn client in Rust; highest available AAC bitrate up to 320 kbps; track matching + cache)
- [ ] Built-in lossless direct sources (6 public providers; parallel racing; circuit breaker; provider priority/health/fallback)
- [ ] On-device loopback range relay for throttled lossless hosts (localhost only)
- [ ] Sources settings: enable/disable 320 kbps and Lossless, quality preference, provider priority, health display (no server URLs)
- [ ] 10-band EQ with presets + AutoEq profiles (supersedes MissingCore's 5-band EQ; MissingCore-style UI extended)
- [ ] Spatial audio suite: 8D reverb, stereo widening, crossfeed, bass boost, virtualiser
- [ ] USB DAC bit-perfect output + Hi-Res Bluetooth telemetry (Android; iOS class-compliant USB DAC via AVAudioSession, limits documented)
- [ ] End-to-end 320 kbps + lossless playback directly from device on Android + iOS

### F. Integrations & platform

- [ ] Last.fm + ListenBrainz scrobbling with offline outbox
- [ ] Discord Rich Presence
- [ ] Share as song.link (Odesli) + share as card
- [ ] TrK0 Link (LAN pairing with 6-digit code, library/playlist/preference sync, playback handoff/remote; mDNS `_trk0._tcp`; mobile-to-mobile, protocol ready for future desktop)
- [ ] Community translations / i18n
- [ ] Open-source licenses & credits screen
- [ ] Optional Firebase analytics/crash reporting (off by default)

### G. Shell, identity & DX

- [ ] Rebrand entire app to TrK0 (name, icon, strings, package/bundle `com.trk0.music`); no Nothing/Glyph/Echo/MissingCore trademarks in product UI or metadata
- [ ] Screens/UX parity audit vs MissingCore baseline (screenshot comparison) and Echo feature audit (row-by-row sign-off)
- [ ] Settings with live preview cards, diagnostics, storage manager, source status

**Explicit platform constraints (not cuts):** iOS has no system-wide EQ (in-app DSP only), no ringtone-setting API, no Glyph hardware, and CarPlay requires Apple's entitlement approval; USB DAC support is limited to class-compliant devices. Android has no native Live Activities/Dynamic Island (uses existing widgets). Each maps to an in-app equivalent or a documented platform limit.

---

## 6. Hosting — none

See [HOSTING.md](./HOSTING.md). Summary:

- **No server of any kind is required** for TrK0 to work: no Rooms relay, no add-on servers, no VPS, domain, or container registry.
- **320 kbps and lossless run in-app** (`trk0-sources`), talking directly to JioSaavn and the six public lossless providers. The only relay is the loopback-only HTTP server inside the app for throttled hosts.
- **Third-party services still exist** (YouTube InnerTube, JioSaavn, lossless providers, lyrics providers, optional integrations). If one changes or goes down, the app falls back to other sources/providers; fixes ship as app updates via GitHub Releases.
- **Only free static/CI infrastructure is used:** GitHub repository, Releases, optional Pages, and Actions (Android build + cloud macOS CI).

---

## 7. Milestones

Internal build order. **Release policy:** Android **`v1.3.5`** is the current release; iOS, Cast, Discord, LAN sync, recognition, spatial audio and true overlapping crossfade remain deferred until their platform/native prerequisites exist.

**Progress (2026-12-22):**

- **M0** — complete in the cloud: Rust workspace tests, UniFFI Kotlin bindings smoke, and Android debug APK build are green; on-phone baseline verification still pending.
- **M1** — TrK0 branding complete (`com.trk0.music`, `trk0` scheme, icons, strings, links); iOS shell deferred and its CI workflow is manual-dispatch only.
- **M2** — complete on Android: Rust InnerTube client (search, home, album/artist/playlist browse, stream resolve), SQLite cache, downloads, UniFFI `Engine`, Expo bridge, and online UI/playback integration. Direct 320 kbps/lossless sources remain M6; iOS native audio deferred.
- **M3** — in progress: inherited MissingCore Now Playing/queue/background playback/sleep timer/widgets, plus quality badges, downloads manager polish, stream retry on playback error, and online-safe Android Auto/Now Playing/gapless handling. Lyrics providers, gapless/crossfade engine, and remaining player parity rows are still open.

| # | Milestone | Key deliverables | Exit criteria | Size |
| --- | --- | --- | --- | --- |
| **M0** | Foundation | Monorepo; MissingCore (`dev`) imported to `apps/mobile`; source-addon reference snapshots; Rust workspace (`trk0-core`, `trk0-sources`, `trk0-crypto`, `trk0-recognition`, `trk0-uniffi`) + UniFFI echo bridge; brand kit and rebrand; licenses/notices/ADRs; cloud Android debug APK + iOS Simulator CI; upstream SHAs | Baseline TrK0 UI runs on Android phone; Rust ↔ RN bridge echoes a call; iOS Simulator CI green; docs committed | M |
| **M1** | Identity verification + iOS shell | Complete visual/string rebrand checks (`com.trk0.music`, icon, name); iOS target boots with MissingCore UI shell; replace Android-only dependencies with iOS shims; visual parity screenshots | App launches on Android + iOS Simulator with the same UI shell; no legacy branding | L |
| **M2** | Rust core v1 + streaming | InnerTube client (auth, home, search, library, playlists, stream resolve), SQLite cache, downloads; RN bridge; native audio wired on Android + iOS | Play a YouTube Music track on both platforms; search; queue; basic offline download | XL |
| **M3** | Player + playback parity | Full Now Playing (exact MissingCore UI incl. vinyl seekbar), queue sheet, lyrics orchestration + providers, background playback, sleep timer, gapless/crossfade engine, quality badges, download manager | Playback + player rows in §5 A/B/C checked; memory benchmarks recorded | XL |
| **M4** | Discovery + library features | Home/Explore/Charts/Moods/Podcasts/Search in MissingCore visual system; TrK0 Find, Flow, stats + Rewind; blocked/hidden; metadata editor, folders, multi-select, M3U, artwork/themes, custom fonts, Spotify import, Music DNA | §5 C + D rows checked (except platform modules delivered in M5) | XL |
| **M5** | Integrations + platform | Last.fm/ListenBrainz, Discord, Odesli, share card, ringtone, Cast/AirPlay, Android Auto/CarPlay shell, widgets + Live Activities/Dynamic Island, TrK0 Link, source status surfaces | Integration tests; widgets/CarPlay demos; Link E2E between two devices | XL |
| **M6** | Audio Lab + built-in direct sources | 10-band EQ/AutoEq, spatial audio, USB DAC/bit-perfect + telemetry; port JioSaavn 320 kbps + lossless providers into `trk0-sources`; on-device loopback relay; Sources UI; real 320 kbps + lossless direct playback on both platforms | §5 E checked; 320k + lossless playback verified on device with no server | XL |
| **M7** | iOS parity + polish | Full iOS UX adaptation, CarPlay, Live Activities/Dynamic Island, background downloads, local-network Link, HIG polish; TestFlight/self-build packaging | §5 iOS rows checked; iOS checklist 100% or documented platform limits | L |
| **M8** | Hardening + release | Full test suites (Rust, Jest, XCTest, Maestro/Detox E2E), screenshot regression, memory/perf/battery budgets, security audit, a11y, i18n, CI; signed Android APK; iOS release build; full parity audit sign-off; README, privacy, disclaimers | Every §5 checkbox signed off; all gates green; release candidate built | M |

**Critical path:** M0 → M1 → M2 → M3 → M4 → M5/M6 (parallelizable) → M7 → M8.

---

## 8. Execution model

- **Docs-first artifacts** in `docs/agency/`: product brief, parity tracker (the §5 checklist), ADRs, QA plan, threat model, release runbook, retro.
- **Work lanes:** Android UI/RN, Rust core/sources, iOS/Swift, QA/device testing, Security, Docs. Independent lanes run in parallel; the main thread owns decisions, integration, and gates.
- **Upstream sync:** record base SHAs; keep MissingCore UI changes minimal and isolated (identity strings, iOS shims, new features behind modules); review upstream changes before syncing.
- **Definition of Done per task:** builds clean on Android + iOS; tests/lint/typecheck pass; screenshot updated for UI changes; independent code review; parity checklist updated; licenses/attribution intact; no secrets committed.

---

## 9. Quality, security & release gates

- **Testing:** Rust unit/integration tests; Jest/RN tests; Android instrumented + iOS XCTest; Maestro/Detox E2E on emulator + simulator + Android phone; screenshot parity vs MissingCore baseline; manual device checklist.
- **Performance budgets (measured every milestone):** cold start, scroll memory, playback RSS, download/source memory, battery drain, bridge latency, on-device relay throughput.
- **Security:** no secrets in repo; user AI keys in app storage; all outbound provider/extension URLs validated (HTTPS, timeouts, no arbitrary file access); loopback relay binds `127.0.0.1` with a random per-session token and port and closes when playback ends; dependency scanning in CI; security review before release.
- **Legal & privacy:** AGPL-3.0 source + notices; in-app open-source credits; "unofficial, not affiliated" disclaimers; on-device user data; privacy statement; no TrK0-hosted media or accounts.
- **Release packaging:** Android universal + ABI-split signed APKs on GitHub Releases; iOS builds via CI (self-build, TestFlight once Apple Developer Program is active); changelog per release; no Play Store or App Store.

---

## 10. Risks & mitigations

| Risk | Severity | Mitigation |
| --- | --- | --- |
| Scope: re-implement Echo's ~9.2 MB Kotlin feature set in Rust for two platforms | Critical | Parity tracker is the single source of truth; vertical slices; internal milestones; no public release until all rows checked |
| Direct sources are third-party public endpoints (JioSaavn API; six lossless providers) that can change, rate-limit per IP, or go offline | High | Isolate each provider in `trk0-sources`; parallel racing + circuit breaker + provider health UI; keep 320k direct as fallback chain; ship fixes via fast app releases; document provider status; no single point of failure |
| On-device loopback relay (parallel range fetch) adds battery/network/memory use and background-execution risk on iOS | Medium–High | Bounded buffers, cancel on pause/stop, reuse connections, benchmark battery; only used for throttled hosts; verify localhost playback in iOS background audio mode and Android foreground service |
| IPv6-only networks cannot reach IPv4-only sources (e.g. LastBabe) | Low | Provider racing uses the remaining five; show provider health; no server fallback (accepted trade-off of serverless design) |
| AGPL-3.0 + no App Store | High (accepted) | Android APK + iOS TestFlight/self-build; source published |
| iOS port effort (MissingCore is Android-only); Apple account + CarPlay approval are external | High | iOS Simulator + CI from M0; thin platform shims; Apple Developer Program before device/TestFlight; CarPlay entitlement requested early in M7; free Apple ID fallback for 7-day device builds |
| Rust ↔ RN bridge complexity / async debugging | High | UniFFI + thin TurboModule; small typed bridge API; Rust unit tests + integration harness |
| Upstream InnerTube/provider breakage + ToS exposure | High (accepted) | Isolate resolvers; fallback chain; provider health; disclaimers; no monetization |
| Memory claims unproven | Medium | Explicit budgets + per-milestone RSS/CPU measurements; bounded caches; streaming I/O |
| Upstream drift (MissingCore / Echo source-addons) | Medium | Base SHA tracking; minimal UI fork diff; snapshots for ports; sync reviews |
| Fonts/assets licensing | Low | OFL/Apache only; audit new assets; brand/icon created originally |

---

## 11. External prerequisites

These do not block early coding. They are needed at the milestones noted:

| Prerequisite | Needed by | Notes |
| --- | --- | --- |
| Android phone + USB debugging | M0 | Target device for baseline installation and QA |
| GitHub account + repository | M0/M1 | Source, Releases, and macOS CI (public repository) |
| Free API accounts/keys: Genius, Last.fm, ListenBrainz, Discord, Spotify, Google Cast | M4–M5 | Created and supplied by the maintainer; stored outside the repo |
| Apple ID | M7 | Free; device testing with a personal team |
| Apple Developer Program ($99/yr) | M7 | TestFlight, push, CarPlay entitlement; simulator/CI works without it |

**Not needed:** hosted server, domain, container registry, server credentials, bandwidth, `QOBUZ_ID_SECRET`.

---

## 12. M0 foundation checklist

**Completed / in place:**

1. Upstream base SHAs recorded in [UPSTREAM.md](./UPSTREAM.md); `MissingCore/Music` (`dev`) imported into `apps/mobile` with AGPL notices; reference snapshots in `reference/echo-saavn-320/` (MIT) and `reference/echo-lossless/` (GPL-3.0).
2. Root docs and policies: README, LICENSE (AGPL-3.0-only), NOTICE, ATTRIBUTIONS, PRIVACY, SECURITY, CONTRIBUTING, TERMS, CHANGELOG, and ADRs 0001–0006.
3. Rust workspace (`trk0-core`, `trk0-sources`, `trk0-crypto`, `trk0-recognition`, `trk0-uniffi`) + Expo module `apps/mobile/modules/trk0-core`; Rust tests and UniFFI bindings generation pass in CI.
4. Brand kit generated and applied across icons, splash/bootsplash, widgets, notification icon, placeholder glyphs, and icon font; identifiers renamed to TrK0 / `com.trk0.music` / `trk0`.
5. Cloud workflows: CI Rust tests, Android debug APK build, and unsigned iOS Simulator build; build guide and source porting map written.
6. Upstream Play Store links/update flow, upstream Sentry reporting, and upstream branding assets removed.

**Exit criteria still open:**

- [ ] Baseline TrK0 UI installed and verified on the Android phone from the cloud-built APK, with screenshots captured into `docs/agency/screenshots/`.
- [ ] Rust ↔ RN echo call verified on Android (device evidence).
- [ ] iOS Simulator CI build green on cloud macOS.

Live status and evidence are tracked in [docs/agency/m0-status.md](./agency/m0-status.md).

---

*Sources: EchoMusicApp repositories (Echo-Music, 320kbs-extension, lossless-extension) READMEs and source; MissingCore/Music README, docs, and configuration; project decisions recorded in ADRs 0001–0006.*
