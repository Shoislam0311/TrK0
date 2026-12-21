# TrK0 — Final Product & Build Plan (v1.1 — Serverless)

> **Status:** FINAL — ready to execute · **Date:** 2026-12-21
> **App:** TrK0 · **Package / Bundle ID:** `com.trk0.music`
> **Scope:** Android + iOS · Rust engine + exact MissingCore/Music React Native UI · Echo Music features · **fully serverless** (no hosted relay, no hosted add-on servers) · full-parity v1.0.
> **Related:** `docs/HOSTING.md` — serverless hosting decision (no server required).

---

## 1. What TrK0 is

TrK0 is an unofficial, ad-free, open-source music app that combines:

1. **The exact frontend and player experience of MissingCore's *Music*** — same screens, navigation, theme, animations, local-library tools, vinyl-record seekbar player, metadata editor, widgets, and Nothing-inspired monochrome design.
2. **The complete Echo Music feature set** — ad-free YouTube Music streaming, offline downloads, built-in 320 kbps + lossless audio, lyrics suite, discovery (Home, Explore, Charts, Moods, Podcasts), music recognition, Audio Lab, scrobbling, widgets, Android Auto, Cast, LAN sync, stats/Rewind, and the rest.

It runs on **Android and iOS**, with a shared **Rust engine** that does all heavy work inside the app. **No TrK0 server is required for any feature.**

### Removed from scope by decision (2026-12-21)

- **TrK0 Rooms / Listen Together** — no group-listening feature and no WebSocket relay.
- **Extension/add-on servers** — no self-hosted 320 kbps/lossless servers, no custom add-on server URL manager, no Vertex box, no Docker Hub, no domain. Both audio sources are built directly into the app.
- **Vertex Proxmox KVM** — not needed for TrK0.

---

## 2. Locked decisions

| Topic | Decision |
|---|---|
| **Name** | **TrK0** |
| **App / bundle ID** | `com.trk0.music` for Android and iOS |
| **Feature renames** | Echo Find → **TrK0 Find** · Echo Brain → **TrK0 Flow** · Echo Connect → **TrK0 Link** · Wrapped → **TrK0 Rewind** · Glyph visualisation → **Pulse** visualiser |
| **UI base** | Fork `MissingCore/Music` (`dev` branch), React Native / Expo / TypeScript for the exact UI/UX |
| **Engine** | Rust workspace shared by both platforms via UniFFI; native audio per platform (Android Media3/ExoPlayer; iOS AVPlayer/AVAudioEngine) |
| **Platforms** | Android + iOS only. No desktop client. |
| **Hosting** | **None — 100% serverless.** No relay, no VPS, no add-on servers, no domain, no Docker Hub. Audio goes device ↔ source directly. Only GitHub Releases/Pages/Actions (free static/CI) is used. |
| **320 kbps** | Built into Rust (`trk0-sources`) — direct client for the public JioSaavn web API. No server, no key. |
| **Lossless** | Built into Rust (`trk0-sources`) — direct multi-provider resolver + racing, with an **on-device loopback relay** for throttled hosts. No external relay. |
| **Sources UI** | Built-in source controls only (toggle 320 kbps / Lossless, quality preference, provider priority/health). No custom add-on server URLs. |
| **Rooms** | **Removed.** No group listening, no relay. |
| **TrK0 Link** | Echo Connect adapted to mobile-to-mobile LAN use (Android ↔ iOS / phone ↔ tablet): mDNS + 6-digit pairing + library/playlist/preferences sync + playback handoff/remote. Designed so a future desktop client can join. |
| **Release scope** | **Every remaining feature ships in v1.0.** No public partial release; milestones are internal build order + test-build checkpoints. The only exclusions are Rooms and hosted add-on servers, removed by user decision above. |
| **License** | **AGPL-3.0-only** for the mobile app (required by MissingCore fork; compatible with Echo's GPL-3.0). 320 kbps port keeps MIT attribution; lossless port keeps GPL-3.0 attribution. |
| **Distribution** | Android signed APK via GitHub Releases (optional F-Droid); iOS self-build / TestFlight. No App Store / Play Store. No monetization. |
| **iOS builds & QA** | Cloud macOS CI; no Apple ID yet → iOS Simulator until a free Apple ID (7-day device builds) or Apple Developer Program ($99/yr: TestFlight, push, CarPlay) is set up. QA hardware: Android phone + iOS Simulator. |

**Why Rust is the engine and not the UI:** keeping MissingCore's real React Native UI is the only way to deliver the *exact* frontend. Rust replaces Kotlin/Java/TypeScript logic for everything cross-platform: streaming, parsing, crypto, direct sources, search, lyrics aggregation, downloads, database, stats, sync. Memory/CPU claims are measured (§9), not assumed.

**Why AGPL-3.0:** forking MissingCore's code makes the combined app AGPL-3.0, which is compatible with Echo's GPL-3.0. The trade-off is no App Store (AGPL conflicts with Apple's terms/DRM) — accepted.

---

## 3. Architecture

```
TrK0/
├── apps/
│   └── mobile/                       # React Native / Expo app — FORK of MissingCore/Music (AGPL-3.0)
│       ├── src/                      # exact MissingCore UI/UX (Tailwind/uniwind, Reanimated, Zustand, Jotai, Drizzle, TanStack Query)
│       ├── modules/trk0-core/        # RN TurboModule/Expo Module wrapping Rust via UniFFI
│       ├── android/                  # Android native project (rebranded to com.trk0.music)
│       └── ios/                      # NEW iOS native project (Swift): audio, WidgetKit, Live Activities, CarPlay, background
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
├── docs/                             # PLAN, HOSTING (serverless), parity matrix, ADRs, API keys, QA, security
├── scripts/                          # cargo-ndk, xcframework, codegen, sync-upstream, release helpers
└── README.md, LICENSE (AGPL-3.0-only), NOTICE, ATTRIBUTIONS.md
```

### 3.1 Layers

| Layer | Tech | Responsibility |
|---|---|---|
| **UI** | React Native/Expo — MissingCore fork | Exact MissingCore screens, components, navigation, theme, player UI, local-library tools. Echo's streaming surfaces (Home, Explore, Charts, Podcasts, Search, etc.) are new screens built in the same visual system. |
| **Rust core** | Rust + UniFFI + tokio + reqwest + SQLite | All shared logic: InnerTube auth/API, search/discovery, stream resolution, lyrics providers, downloads, offline cache, DB, stats, recommendations, Spotify import, scrobbling, backup, Link protocol |
| **Sources engine** | Rust `trk0-sources` | Direct 320 kbps + lossless resolution inside the app; on-device loopback relay for hosts that throttle single connections; provider health/fallback |
| **Native audio** | Android: Media3/ExoPlayer (existing `react-native-audio-browser`) · iOS: new Swift module on `AVPlayer`/`AVAudioEngine` | Background playback, queue, gapless/crossfade, EQ/spatial DSP, sleep timer, lock-screen controls |
| **Platform modules** | Android: existing MissingCore native modules + new ones · iOS: new Swift/WidgetKit | Widgets, Live Activities/Dynamic Island, CarPlay/Android Auto, Cast/AirPlay, local network, media/files access, ringtone (Android only) |

### 3.2 Direct 320 kbps & Lossless — how "no server" works

**320 kbps (built into `trk0-sources`):**
- Echo's `saavn-320` logic is a thin client for JioSaavn's public web endpoint (`www.jiosaavn.com/api.php`, no API key, no secret). It maps a TrK0 track to a JioSaavn song ID, reads the download links, picks the highest AAC bitrate (up to 320 kbps), and returns the direct CDN URL.
- Rust does the same HTTP calls directly from the device; native playback then fetches audio straight from JioSaavn's CDN.
- Track matching happens in-app from the current track's title/artist/duration (same search the add-on did), with per-track caching in SQLite.

**Lossless (built into `trk0-sources`):**
- Ports the six public providers from Echo's lossless add-on into Rust: Qobuz-DL (`qobuz-dll.foreyou.workers.dev`), LastBabe (`lastbabe.velixir.run`, including its SHA-256 proof-of-work challenge/mint flow), Monochrome (`tracks.monochrome.st`), Deezer (`dzr.tabs-vs-spaces.wtf`), Eljohnzc, Instable (`instable.arcod.xyz`).
- Search queries run in parallel across providers; results are cached; stream resolution races healthy providers with a circuit breaker for failing/HTML/rate-limited hosts (same behavior as upstream `racing.ts` + `breaker.ts`).
- `QOBUZ_ID_SECRET`: upstream only uses this to sign opaque IDs it hands back to the player. TrK0 can generate/keep a random per-install key inside the Rust engine — no server secret, no user configuration.
- **On-device loopback relay:** some hosts (e.g. `tracks.monochrome.st`) throttle a single connection below hi-res bitrate. Upstream's `/play` relay downloads the file in parallel HTTP Range requests and streams it in order. In TrK0 that relay runs **inside the phone**: a localhost-only HTTP server on `127.0.0.1:<random port>` bound to the app process, fed by parallel Range fetches, consumed by the native player. It is not reachable from the network and no third-party server is involved.
- **No external relay, no `/manifest.json` server, no custom add-on server URLs** — sources are compiled into the app. If a provider changes, a new app release carries the fix.

### 3.3 Upstream bases & sync policy

| Upstream | Used for | Base tracked |
|---|---|---|
| `MissingCore/Music` (`dev`) | Forked UI/UX app | Commit SHA in `docs/UPSTREAM.md`; rebrand + iOS port changes kept minimal and isolated |
| `EchoMusicApp/320kbs-extension` | Porting reference for `trk0-sources` 320 kbps (MIT) | Snapshot in `reference/echo-saavn-320/` + SHA in `docs/UPSTREAM.md` |
| `EchoMusicApp/lossless-extension` | Porting reference for `trk0-sources` lossless (GPL-3.0) | Snapshot in `reference/echo-lossless/` + SHA in `docs/UPSTREAM.md` |
| `EchoMusicApp/Echo-Music` | Reference/protocol source for Echo features (not forked as an app) | Reference SHAs per feature; logic re-implemented in Rust; no Android app code shipped |
| `EchoMusicApp/Desktop` | Out of scope | Not used |

### 3.4 Build toolchain

- **Builds are cloud-only:** the user's laptop is a low-end device and must not run app builds, Rust compiles, Gradle, or SDK installs. All compiling and packaging happens in GitHub Actions (`ubuntu-latest` for Rust/Android, `macos-latest` for iOS Simulator); local work is source editing, docs, and lightweight static checks only.
- **Rust:** `cargo-ndk` for Android `.so`; `aarch64-apple-ios`, `aarch64-apple-ios-sim`, `x86_64-apple-ios` + `xcodebuild -create-xcframework` for iOS.
- **Bridge:** UniFFI generates Kotlin/Swift bindings; a thin RN TurboModule/Expo Module exposes them to JS.
- **iOS:** cloud macOS CI from day one. Simulator builds need no Apple account/signing.
- **Android:** CI installs JDK 21, Android SDK platform/build-tools/NDK/CMake, builds the Rust `.so` files + Kotlin bindings, and uploads the debug APK artifact for sideloading onto the phone.

---

## 4. APIs, keys & accounts

### 4.1 No key needed

| Service | Method | Notes |
|---|---|---|
| YouTube Music | **InnerTube** (unofficial web/mobile API + account cookie/OAuth) | No official public YT Music streaming API exists. ToS risk and endpoint changes accepted; isolated in Rust. |
| Stream deciphering | Rust port of Echo's stream-resolution approach | Fragile by nature; isolated + tested. |
| 320 kbps | Direct JioSaavn public web API from `trk0-sources` | No key, no server. Best available bitrate up to 320 kbps. |
| Lossless FLAC/Hi-Res | Direct multi-provider client in `trk0-sources` | No key, no server. Public third-party providers can change/block; fixes ship via app updates. |
| Lyrics | LRCLIB + BetterLyrics, KuGou, Paxsenix, YouLyPlus, SimpMusic, Unison | Community endpoints; some may need optional tokens/cookies. |
| Link sharing | Odesli / song.link | Free, keyless. |
| Music DNA fallback | Wikipedia API | Free, keyless. |
| Music recognition | iOS: ShazamKit (native) · Android: `trk0-recognition` | Audio pipeline work on Android. |
| TrK0 Link | mDNS + local HTTP | No server; iOS local-network permission. |
| App updates | GitHub Releases API | Free. |

### 4.2 Accounts / keys required (free unless noted)

| Service | Needs | Used for | When |
|---|---|---|---|
| Genius | API client token (developer account) | Music DNA | M4 |
| Last.fm | API key + secret + user auth | Scrobbling | M5 |
| ListenBrainz | User token | Scrobbling | M5 |
| Discord | Application ID | Rich Presence | M5 |
| Spotify Developer | Client ID/secret + redirect URI | Playlist import | M5 |
| Google Cast SDK | Cast app ID | Chromecast | M5 |
| AI translation provider (OpenRouter / OpenAI-compatible) | User-supplied key (paid, optional feature) | AI lyrics translation | M4/M6 |
| Firebase (optional) | `google-services.json` + `GoogleService-Info.plist` | Analytics/crash reporting | Optional |
| Apple Developer Program | $99/year | TestFlight, device builds, push, CarPlay entitlement | When device testing/release needs it |
| GitHub | Free account/repo | Source, Releases, Actions incl. macOS CI | M0 |

### 4.3 No longer needed

- No hosting accounts, no Vertex box, no domain/DNS, no Docker Hub, no TLS/reverse proxy, no `QOBUZ_ID_SECRET` deployment secret, no bandwidth allowance.
- No official YouTube/YouTube Music Data API key (it does not provide streaming).
- No paid music metadata API; no Play Store/App Store console.

---

## 5. Feature scope — every row is a v1.0 release gate

Excluded by decision: **TrK0 Rooms / group listening** and **hosted/custom add-on server support**. Everything else below ships in v1.0. Rows marked **platform equivalent** use native iOS capabilities where Android's exact mechanism does not exist.

### A. Playback & streaming — Echo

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
- [ ] Set song as ringtone (Android; not possible on iOS — platform equivalent guidance)
- [ ] Android Auto + Apple CarPlay (iOS port; CarPlay entitlement requires Apple approval)
- [ ] Google Cast + AirPlay (iOS platform equivalent)
- [ ] Canvas animations
- [ ] App updates from GitHub Releases

### B. Player UX & lyrics — MissingCore signature + Echo

- [ ] Exact MissingCore Now Playing screen and controls
- [ ] Vinyl-record seekbar on Now Playing (24 s per rotation; optional 1.8 s "Standard Vinyl Speed" toggle)
- [ ] Dotted seekbar, dotted dividers, play/pause ring, transitions, haptics
- [ ] Artwork-based ambient background + dynamic color (opt-in)
- [ ] Up Next / queue sheet with drag reorder
- [ ] Hide player thumbnail; crop album art
- [ ] Multi-provider synced lyrics (LRCLIB, BetterLyrics, KuGou, Paxsenix, YouLyPlus, SimpMusic, Unison) with provider manager
- [ ] Word-by-word lyrics + lyric animations
- [ ] AI lyrics translation (user-supplied key)
- [ ] Full-screen lyrics / player modes and missing-lyrics states

### C. Library & personalization — MissingCore + Echo

- [ ] Tracks, Albums, Artists (multi-artist), Genres, Playlists, Favorites, Recently Played
- [ ] Folder browsing
- [ ] Local metadata editor (DB-level, non-destructive)
- [ ] Multi-select via long-press (~0.5 s): favorite, add to playlist, create & add, remove, hide
- [ ] Per-entity artwork customization (album, artist, genre, playlist, track)
- [ ] Hidden tracks + blocked artists
- [ ] Custom themes: create, import/export JSON, light/dark/system, live previews
- [ ] Custom fonts upload (.ttf/.otf, single-weight handling)
- [ ] ReplayGain
- [ ] M3U import/export
- [ ] CSV import + backup & restore
- [ ] Spotify playlist import
- [ ] Listening stats + TrK0 Rewind (Wrapped-style recap) + share card (9:16 PNG/GIF)
- [ ] UI density, high refresh rate, hide thumbnails/videos/shorts
- [ ] Home-screen widgets: 4 widget variants + monochrome media widget + Pulse visualiser (Android: existing widget stack rebranded; iOS: WidgetKit)
- [ ] iOS Live Activities / Dynamic Island / Lock Screen controls (iOS platform equivalent)

### D. Discovery — Echo (new screens in MissingCore visual language)

- [ ] Home feed
- [ ] Search (songs, albums, artists, playlists, podcasts)
- [ ] Explore / Charts
- [ ] Moods & Genres
- [ ] Podcasts
- [ ] TrK0 Find (Echo Find) music recognition + Android Quick Settings tile + iOS Control Center control
- [ ] TrK0 Flow (Echo Brain) momentum/auto-queue + smart recommendations
- [ ] Music Flow (vertical swipe discovery)
- [ ] Ambient Mode
- [ ] Music DNA (Genius with Wikipedia fallback)

### E. Audio Lab & built-in sources — Echo

- [ ] Built-in 320 kbps direct source (JioSaavn client in Rust; highest available AAC bitrate up to 320 kbps; track matching + cache)
- [ ] Built-in Lossless direct sources (6 public providers; parallel racing; circuit breaker; provider priority/health/fallback)
- [ ] On-device loopback range relay for throttled lossless hosts (localhost only)
- [ ] Sources settings: enable/disable 320 kbps and Lossless, quality preference, provider priority, health display (no server URLs)
- [ ] 10-band EQ with presets + AutoEq profiles (supersedes MissingCore's 5-band EQ; MissingCore-style UI extended)
- [ ] Spatial audio suite: 8D reverb, stereo widening, crossfeed, bass boost, virtualiser
- [ ] USB DAC bit-perfect output + Hi-Res Bluetooth telemetry (Android; iOS class-compliant USB DAC via AVAudioSession, limits documented)
- [ ] End-to-end 320 kbps + lossless playback directly from device on Android + iOS

### F. Integrations & platform — Echo + iOS port

- [ ] Last.fm + ListenBrainz scrobbling with offline outbox
- [ ] Discord Rich Presence
- [ ] Share as song.link (Odesli) + share as card
- [ ] TrK0 Link (Echo Connect): LAN pairing (6-digit code), library/playlist/preference sync, playback handoff/remote; mDNS `_trk0._tcp`; mobile-to-mobile, protocol ready for future desktop
- [ ] Community translations / i18n
- [ ] Open-source licenses & credits screen
- [ ] Optional Firebase analytics/crash reporting

### G. Shell, identity & DX

- [ ] Rebrand entire app to TrK0 (name, icon, strings, package/bundle `com.trk0.music`); no Nothing/Glyph/Echo/MissingCore trademarks in product UI or metadata
- [ ] Screens/UX parity audit vs MissingCore baseline (screenshot comparison) and Echo feature audit (row-by-row sign-off)
- [ ] Settings with live preview cards, diagnostics, storage manager, source status

**Explicit platform constraints (not cuts):** iOS has no system-wide EQ (in-app DSP only), no ringtone-setting API, no Glyph hardware, and CarPlay requires Apple's entitlement approval; USB DAC support is limited to class-compliant devices. Android has no native Live Activities/Dynamic Island (uses existing widgets). Each maps to an in-app equivalent or documented platform limit.

---

## 6. Hosting — none (serverless)

See `docs/HOSTING.md`. Summary:

- **No server of any kind is required** for TrK0 to work: no Rooms relay, no add-on servers, no VPS, no domain, no Docker Hub.
- **320 kbps and lossless run in-app** (`trk0-sources`), talking directly to JioSaavn and the six public lossless providers; the only "relay" is the loopback-only HTTP server inside the app for throttled hosts.
- **The Vertex box is not used.** No Docker/Caddy/systemd/TLS/IPv6 setup is needed for TrK0.
- **Third-party services still exist** (YouTube InnerTube, JioSaavn, lossless providers, lyrics providers, optional integrations). If one changes or goes down, the app falls back to other sources/providers; fixes ship as app updates via GitHub Releases.
- **Only free static/CI infrastructure is used:** GitHub repo, Releases, Pages (optional), Actions (Android build + cloud macOS CI).

---

## 7. Milestones (internal build order — all remaining features ship in v1.0)

| # | Milestone | Key deliverables | Exit criteria | Size |
|---|---|---|---|---|
| **M0** | Foundation | Monorepo structure; import MissingCore (`dev`) → `apps/mobile`; import source-addon reference snapshots; Rust workspace (`trk0-core`, `trk0-sources`, `trk0-crypto`, `trk0-recognition`, `trk0-uniffi`) + UniFFI hello-world bridge; licenses/notices/ADRs; user-local Android SDK + baseline MissingCore Android build on phone; iOS Simulator CI skeleton; API-key checklist + upstream SHAs | Baseline MissingCore UI runs on Android phone; Rust ↔ RN bridge echoes a call; iOS Simulator CI build green; docs committed | M |
| **M1** | Identity + iOS shell | Rebrand to **TrK0** / `com.trk0.music` (icon, name, strings); iOS target boots with MissingCore UI shell; replace Android-only deps with iOS shims; visual parity screenshots | App launches on Android + iOS Simulator with same UI shell; no legacy branding | L |
| **M2** | Rust core v1 + streaming | InnerTube client (auth, home, search, library, playlists, stream resolve), SQLite cache, downloads; RN bridge; native audio wired on Android + iOS | Play a YouTube Music track on both platforms; search; queue; basic offline download | XL |
| **M3** | Player + playback parity | Full Now Playing (exact MissingCore UI incl. vinyl seekbar), queue sheet, lyrics orchestration + providers, background playback, sleep timer, gapless/crossfade engine, quality badges, download manager | Playback + player rows in §5 A/B/C checked; memory benchmarks recorded | XL |
| **M4** | Discovery + library features | Home/Explore/Charts/Moods/Podcasts/Search in MissingCore visual system; TrK0 Find, Flow, stats + Rewind; blocked/hidden; metadata editor, folders, multi-select, M3U, artwork/themes, custom fonts, Spotify import, Music DNA, AI translation | §5 C + D rows checked (except platform modules delivered in M5) | XL |
| **M5** | Integrations + platform | Last.fm/ListenBrainz, Discord, Odesli, share card, ringtone, Cast/AirPlay, Android Auto/CarPlay shell, widgets + Live Activities/Dynamic Island, TrK0 Link, source status surfaces | Integration tests; widgets/CarPlay demos; Link E2E between two devices | XL |
| **M6** | Audio Lab + built-in direct sources | 10-band EQ/AutoEq, spatial audio, USB DAC/bit-perfect + telemetry; port JioSaavn 320 kbps + lossless providers into `trk0-sources`; on-device loopback relay; Sources UI; test real 320 kbps + lossless direct on both platforms | §5 E checked; 320k + lossless playback verified on device with no server | XL |
| **M7** | iOS parity + polish | Full iOS UX adaptation, CarPlay, Live Activities/Dynamic Island, background downloads, local-network Link, HIG polish; TestFlight/self-build packaging | §5 iOS rows checked; iOS checklist 100% or documented platform limits | L |
| **M8** | Hardening + v1.0 release | Full test suites (Rust, Jest, XCTest, Maestro/Detox E2E), screenshot regression, memory/perf/battery budgets, security audit, a11y, i18n, CI; signed Android APK; iOS release build; full parity audit sign-off; README, privacy, disclaimers | Every §5 checkbox signed off; all gates green; release candidate built | M |

**Critical path:** M0 → M1 → M2 → M3 → M4 → M5/M6 (parallelizable) → M7 → M8.
**Public release:** only after M8 and 100% sign-off of §5. Internal test builds from M0 onward.

---

## 8. Execution model

- **Docs-first artifacts** in `docs/agency/`: product brief, parity tracker (the §5 checklist), ADRs, QA plan, threat model, release runbook, retro.
- **Work lanes:** Android UI/RN, Rust core/sources, iOS/Swift, QA/device testing, Security, Docs. Independent lanes run in parallel; main thread owns decisions, integration, and gates.
- **Upstream sync:** record base SHAs; keep MissingCore UI changes minimal and isolated (identity strings, iOS shims, new features behind modules); review upstream changes before syncing.
- **Definition of Done per task:** builds clean on Android + iOS; tests/lint/typecheck pass; screenshot updated for UI changes; independent code review; parity checklist updated; licenses/attribution intact; no secrets committed.

---

## 9. Quality, security & release gates

- **Testing:** Rust unit/integration tests; Jest/RN tests; Android instrumented + iOS XCTest; Maestro/Detox E2E on emulator + simulator + Android phone; screenshot parity vs MissingCore baseline; manual device checklist.
- **Performance budgets (measured every milestone):** cold start, scroll memory, playback RSS, download/source memory, battery drain, bridge latency, on-device relay throughput.
- **Security:** no secrets in repo; user AI keys in encrypted storage; all outbound provider/extension URLs validated (HTTPS, timeouts, no arbitrary file access); loopback relay binds `127.0.0.1` with random per-session token/port and closes when playback ends; dependency scanning in CI; security review before release.
- **Legal/privacy:** AGPL-3.0 source + notices; in-app open-source credits; "unofficial, not affiliated" disclaimers; on-device user data; privacy statement; no TrK0-hosted media or accounts.
- **Release packaging:** Android universal + ABI-split signed APKs on GitHub Releases; iOS builds via CI (self-build, TestFlight once Apple Developer Program active); changelog per release; no Play Store/App Store.

---

## 10. Risks & mitigations

| Risk | Severity | Mitigation |
|---|---|---|
| Scope: re-implement Echo's ~9.2 MB Kotlin feature set in Rust for two platforms | Critical | Parity tracker is the single source of truth; vertical slices; internal milestones; no public release until all rows checked |
| Direct sources are third-party public endpoints (JioSaavn API; six lossless providers) that can change, rate-limit per IP, or go offline | High | Isolate each provider in `trk0-sources`; parallel racing + circuit breaker + provider health UI; keep 320k direct as fallback chain; ship fixes via fast app releases; document provider status; no single provider is a single point of failure |
| On-device loopback relay (parallel Range fetch) adds battery/network/memory use and background-execution risk on iOS | Medium–High | Bounded buffers, cancel on pause/stop, reuse connections, benchmark battery; only used for throttled hosts; verify localhost playback in iOS background audio mode and Android foreground service |
| IPv6-only networks cannot reach IPv4-only sources (e.g. LastBabe) | Low | Provider racing uses remaining five; show provider health; no server fallback (accepted trade-off of serverless design) |
| AGPL-3.0 + no App Store | High (accepted) | Android APK + iOS TestFlight/self-build; source published |
| iOS port effort (MissingCore is Android-only); Apple account + CarPlay approval are external | High | iOS Simulator + CI from M0; thin platform shims; Apple Developer Program before device/TestFlight; CarPlay entitlement requested early in M7; free Apple ID fallback for 7-day device builds |
| Rust ↔ RN bridge complexity / async debugging | High | UniFFI + thin TurboModule; small typed bridge API; Rust unit tests + integration harness |
| Upstream InnerTube/provider breakage + ToS exposure | High (accepted) | Isolate resolvers; fallback chain; provider health; disclaimers; no monetization |
| Memory claims unproven | Medium | Explicit budgets + per-milestone RSS/CPU measurements; bounded caches; streaming I/O |
| Upstream drift (MissingCore / Echo source-addons) | Medium | Base SHA tracking; minimal UI fork diff; snapshots for ports; sync reviews |
| Fonts/assets licensing | Low | OFL/Apache only; audit new assets; brand/icon created originally |

---

## 11. External prerequisites (accounts & access — not feature cuts)

These do **not** block M0–M4 coding. They are needed at the milestones noted:

| Prerequisite | Needed by | Notes |
|---|---|---|
| Android phone + USB debugging | M0 | Available; target device for baseline + QA |
| GitHub account + repo | M0/M1 | Source, Releases, and macOS CI; can start local git first |
| Free API accounts/keys: Genius, Last.fm, ListenBrainz, Discord, Spotify, Google Cast | M4–M5 | User creates and supplies keys; stored outside repo |
| AI translation key (paid, optional feature) | M4/M6 | User-supplied at runtime in app settings |
| Apple ID | M7 | Free; device testing/personal team |
| Apple Developer Program ($99/yr) | M7 | TestFlight, push, CarPlay entitlement; simulator/CI works without it |

**Not needed:** Vertex box, domain, Docker Hub, server credentials, bandwidth, `QOBUZ_ID_SECRET`.

---

## 12. M0 — start here

1. Record upstream base SHAs in `docs/UPSTREAM.md`; import `MissingCore/Music` (`dev`) into `apps/mobile` preserving AGPL notices; snapshot `320kbs-extension` → `reference/echo-saavn-320/` (MIT) and `lossless-extension` → `reference/echo-lossless/` (GPL-3.0).
2. Create root README, LICENSE (AGPL-3.0-only), NOTICE, ATTRIBUTIONS, ADRs (UI fork, Rust/UniFFI boundary, serverless direct sources, AGPL, iOS distribution, TrK0 branding).
3. Create Rust workspace: `crates/trk0-core`, `trk0-sources`, `trk0-crypto`, `trk0-recognition`, `trk0-uniffi` + RN module `apps/mobile/modules/trk0-core`; prove UniFFI echo call on Android + iOS Simulator.
4. Use the cloud Android CI workflow to build the unmodified MissingCore Android baseline APK (no local laptop builds); download the artifact, install it on the Android phone, and capture the baseline screen inventory + screenshots.
5. Use the cloud macOS CI workflow to build the unsigned iOS Simulator app once pushed to GitHub; fix first-run prebuild/CocoaPods issues from CI logs.
6. Create `docs/API_KEYS.md` and `docs/SOURCES.md` (porting map for 320k + lossless providers, on-device relay design, attribution rules).

**M0 exit criteria:** baseline MissingCore UI runs on the Android phone; Rust ↔ RN echo call passes; iOS Simulator CI build passes on cloud macOS; docs committed; brand updated in docs/config (`TrK0`, `com.trk0.music`).

---

*Sources: EchoMusicApp org repos (Echo-Music, 320kbs-extension, lossless-extension) READMEs/source; MissingCore/Music README, `docs/*`, `mobile/package.json`, `mobile/app.config.ts`; user decisions 2026-12-21 (TrK0 name, Android+iOS, Rust core + MissingCore UI, AGPL-3.0 no stores, full parity, built-in direct 320k/lossless, no Rooms, no hosting).*
