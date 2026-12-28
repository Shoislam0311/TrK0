# Changelog

All notable changes to TrK0 are documented in this file. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project intends to follow [Semantic Versioning](https://semver.org/) once public releases begin.

## [1.3.5] - 2026-12-28

Signed-in YouTube Music playback, per-source toggles, audio source switcher, YouTube Music radio, full artist catalogs, profile photo import, lyrics fixes, in-app legal/docs and Home-feed fixes (verified live with a real account session).

### Added

- **Per-source audio toggles**: **Settings → Audio Sources** now has switches for YouTube Music, JioSaavn, Audius and SoundCloud (persisted on-device, all enabled by default). Disabled sources are skipped for streams, downloads and radio/Flow recommendations; turning the YouTube audio source off keeps YouTube Music metadata, Home and lyrics working. Turning off everything returns a clear "no audio sources enabled" error.
- **YouTube Music radio recommendations**: Flow and Start Radio now use YouTube Music's auto-radio (`/next` with `RDAMVM<videoId>`) as the first recommendation source when YouTube is enabled — about 50 tailored tracks with title/artist/duration/artwork, seed removed and deduped — topping up/failing over to enabled catalog graphs. Verified live against multiple seeds. Cache key bumped to `related:v4`.
- **Audio source switcher (per-track + global default)**: a new **Audio source** button (lyrics overlay actions and track sheet) opens a radio sheet that probes every enabled source for the current track exactly like the lyrics source sheet — unavailable or disabled sources are disabled/unclickable, enabled available sources are listed first — and selecting one sets a per-track override and reloads the current track immediately. **Settings → Audio Sources** gains a **Default source** selector (Auto or any enabled source). Playback, downloads and the Rust engine honor both overrides (new FFI `setPreferredSource`, `resolveBestStreamWithSource`, `resolveDownloadStreamWithSource`, `downloadBestTrackWithSource`); stream cache key is now `source:v5:<source>:...`.
- **Better recommendations**: YouTube Music radio (`RDAMVM…`) is the primary engine for Flow / Start Radio (auto-radio, seed removed, deduped, description-style video bylines filtered) and no longer waits on catalog top-up requests when it already covers the requested limit (live latency dropped from ~7–8 s to ~1.5–2.4 s). A forced **Default source** keeps recommendations playable on that source: YouTube default uses only YouTube radio, a catalog default uses only that catalog's radio graph; `related:v5` cache key includes the preference.
- **Echo Music–style cookie lifecycle**: WebView sessions keep their WebView cookie jar and startup/foreground validation refreshes rotated cookies (`__Secure-3PSIDTS` etc.) from the jar before checking the account; `account/account_menu` `logged_in=0` now reports `YouTube session expired` and the app clears the stored session/profile/WebView cookies with a "session expired" toast instead of showing a false signed-in state; sign-in rejects an already-expired cookie while still keeping stored sessions offline on network errors.
- **Full artist catalogs**: artist pages now fetch the "Show all" songs playlist and every shelf "More" endpoint (Albums, Singles & EPs, Videos, Live performances) with continuation pages, dedupe items, cache under `browse:v2`, and render complete wrapped grids inline instead of the top 5/10 rows. Live check on Arijit Singh: **150 songs**, **195 albums**, **500 singles/EPs**, **150 videos**, **15 live performances** (up from 5/10 rows).
- **Echo Music–style account auth & profile import**: allowlisted in-app Google sign-in WebView (Google/YouTube hosts stay in-app, others open externally; masked UA; cookie + `visitorData` + `dataSyncId` captured; WebView cache/storage/form data cleared), cookie-paste fallback, and account validation via `account/account_menu`. Display name, handle and profile photo are imported and stored on-device (photo saved as a local file) and shown in Settings and account screens; signing out removes the cookie, profile photo, WebView cookies/storage and cached data.
- **Sign-in prompts**: the splash/onboarding screen now explains that signing in unlocks most audio playback, YouTube Music radio and on-device profile photo import, with a **Sign in to YouTube Music** button; signed-out users also get a sign-in card on Online Home.
- **In-app legal & docs**: License, Terms of Use, Privacy Policy, Changelog, Attributions & Notices, Android Auto guide and Lyrics Providers guide are bundled inside the app, plus a new **About TrK0** settings screen listing projects/technologies used (MissingCore/Music, Echo Music, Rust + UniFFI, React Native + Expo, YouTube Music InnerTube, JioSaavn, Audius, SoundCloud, lyrics/scrobbling providers) and linking to in-app package licenses. License/source external redirects were removed from these screens.
- **Docs & legal updates**: Terms of Use and Privacy Policy cover optional YouTube Music sign-in, on-device cookie storage, imported profile photo, sign-out deletion and per-source toggles; README, SOURCES.md, API_KEYS.md, PLAN.md To-Do, parity matrix and the website were updated.

### Fixed

- **Signed-in YouTube playback**: `VISIONOS` requires a cookie-less (anonymous) `visitorData`. Sending the account-bound visitor id made it answer HTTP 400 `Precondition check failed`, so the cascade fell to `ANDROID_VR` URLs that return HTTP 403 past ~1 MiB (and downloads failed). The engine now fetches and caches an anonymous visitor id for clients that do not accept login credentials; signed-in resolution then returns complete direct audio URLs from `VISIONOS`. Live check: full MP4 download 4,901,334 bytes, HTTP 206 at 0 / 1 MiB / 2 MiB offsets, parsed duration 302.71 s vs 302.713 s expected.
- **Session bootstrap**: stopped forcing `SOCS=CAISEw` on homepage bootstrap requests (it redirected `music.youtube.com` to the consent page, losing the WEB_REMIX API key/client version), always refresh `visitorData` from API responses, and stopped sending `onBehalfOfUser` from the WebView-captured `dataSyncId` (it caused HTTP 400 on browse/search/next/account requests).
- **Lyrics YAML/TTML parsing**: LRCLIB and lrc.red `lyricsfile` YAML documents with `lines: []` and a `plain: |-`/`plain: |` block now render clean plain lyrics instead of raw YAML/metadata (e.g. *Tumi Esechhile Parshu*); timed YAML keeps word timings; plain LRC `[ti:]`/`[ar:]` headers are stripped; namespace-less TTML is parsed; the word-synced provider skips plain-only YAML so synced/plain providers win; provider and cached lyrics are normalized before validation/caching.
- **Stale embedded lyrics on downloads**: for online tracks (including downloaded files), fresh provider lyrics are now tried before old embedded file tags; when a provider result replaces cached lyrics on a downloaded track, the embedded lyrics tag is refreshed so offline playback no longer shows old wrong lyrics.
- **Audio source sheet fixes**: **Auto** stays selectable when a per-track override is active (never trapped if all probes fail), and switching the source of the currently playing track preserves the playback position instead of restarting at 0:00.
- **Lyrics cache + NetEase cleanup**: migration `lyric-providers-v135` removes any lingering NetEase provider (matched by id, name or endpoint), resets an override pointing at a removed provider, and clears cached lyrics for all online tracks so every song refetches clean lyrics with the fixed parser and validator.
- **Crowded Home feed**: `home()` now follows YouTube Music continuation tokens (up to four extra pages), dedupes repeated items across shelves and caches the full feed before truncating per request. Live check with the signed-in session: **12 shelves / 103 unique items / 0 duplicates** (previously 3 shelves / ~30 items), with auth/anon cache isolation verified.

### Changed

- Docs: `docs/SOURCES.md` documents the anonymous-visitor player rule and Home continuation fetching.
- Version bumped to `1.3.5` (versionCode `1305`).

## [1.3.4] - 2026-12-28

Signed-in YouTube Music playback, timed lyrics, personalized Home and matching fix.

### Added

- **Signed-in YouTube Music**: new **Settings → YouTube Music account** screen signs in through Google in an in-app WebView or accepts a pasted `music.youtube.com` cookie header. The cookie (`SAPISID` / `__Secure-3PAPISID` required) plus optional `visitorData` / `dataSyncId` are stored on-device only; requests use `SAPISIDHASH` authorization (`Authorization: SAPISIDHASH <ts>_<sha1>`), `Cookie`, `X-Goog-Visitor-Id` and `X-Goog-AuthUser`. No account cookie or secret is bundled in the APK.
- **YouTube Music playback**: with a signed-in session the Rust engine resolves the exact YouTube audio through InnerTube `/player` using the client cascade `VISIONOS → ANDROID_VR 1.65.10 → TVHTML5 → ANDROID_VR 1.43.32 → IPADOS → IOS → WEB_CREATOR → WEB_REMIX`, including signature-timestamp lookup for clients that require it. Downloads prefer MP4/AAC when offered. Signed-in resolution runs before the built-in catalogs; when YouTube fails for a track, playback still falls back to **JioSaavn → Audius → SoundCloud**. Anonymous users keep the catalog-first order and try YouTube Music last.
- **Personalized Home**: the Home feed is requested with the signed-in session and cached under an auth-aware key (`home:<lang>:<region>:<auth|anon>`); signing in or out clears the engine cache and all app queries so stale shelves/streams never leak across sessions.
- **YouTube Music lyrics provider**: built-in `builtin-ytmusic` provider fetches timed synced lyrics (LRC via `ANDROID_MUSIC` browse) with plain-lyrics fallback, validated against track metadata by the existing lyric matcher. Seeded default order is now lrc.red → LRCLIB (word-synced) → LRCLIB (synced) → YouTube Music → LRCLIB (plain) → Better Lyrics. Existing installs are migrated with `lyric-providers-v134`.
- **Multi-artist matching fix (v1.3.3 follow-up)**: catalog search now also tries the full title/artist pair, a parenthetical-stripped title (e.g. `Kesariya (From "Brahmastra")`), and each credited artist individually; matching still scores against the original metadata. Generic artist words (`music`, `records`, `official`, `productions`, …) no longer count as artist overlap, and a duration difference over 30 s now penalizes the candidate by 40 points, so covers/edits with similar names are rejected instead of returned as the wrong song.

### Changed

- **Sources settings**: the provider health panel lists YouTube Music (`account` when signed in, `optional` otherwise) alongside `jiosaavn`, `audius` and `soundcloud`, and the copy explains the signed-in playback priority.
- **Engine**: `trk0-crypto` gains a dependency-free SHA-1 helper for `SAPISIDHASH`; `trk0-uniffi` exposes `setYoutubeSession`, `clearYoutubeSession`, `hasYoutubeSession` and `youtubeLyrics`; the React Native module adds `getWebViewCookies` / `clearWebViewCookies` and hydration at startup.
- Version bumped to `1.3.4` (versionCode `1304`).

## [1.3.3] - 2026-12-27

Playback-reliability, lyrics and SoundCloud update.

### Added

- **SoundCloud source**: third built-in no-login audio source (JioSaavn → Audius → SoundCloud) with the public `client_id` read from the SoundCloud page runtime config and cached, exact-id and search resolution, variant/unstreamable filtering, HLS (fMP4/AAC) download assembly, catalog radio top-up and related tracks. Source MIME now follows the resolved codec (AAC → `audio/mp4`, MP3 → `audio/mpeg`).
- **Failed-stream auto-skip**: online tracks whose stream resolution fails now advance to the next queue item automatically (bounded to 5 distinct failures, never wrapping into a loop, never skipping local files).

### Changed

- **NetEase lyrics provider removed** — it returned Chinese lyrics/credits for non-Chinese tracks. Existing installs are migrated (`lyric-providers-v133`); cached lyrics with NetEase Chinese credit lines or clearly wrong script are cleared so lookup refetches from lrc.red/LRCLIB/Better Lyrics. Built-in provider order is now **lrc.red → LRCLIB (word-synced, synced, plain) → Better Lyrics**.
- **Lyrics validation**: every provider result and cached lyric is checked against track metadata and script before display or caching (mismatched LRC tags, Latin-only lyrics for non-Latin titles, Chinese lyrics for non-CJK tracks). Same-title candidates without an artist credit are rejected; matching now penalizes cross-script mismatch consistently.
- **Lyrics source override is per-track** instead of persisting globally across every song, and the source sheet only enables providers that return a valid match.
- **Romanization fixes from multi-language song checks**: Gurmukhi long-ī sign and vowel glides (`ਵਾਲ਼ੀਏ` -> `vaaliye`), Arabic `ي`/`ة`/ayn and consonantal-yeh vowels (`قلبي` -> `qalabi`), Dravidian long e/o and word-final anusvara (`ನಿನ್ನಿಂದಲೇ`/`హృదయం` -> `ninnindale`/`hridayam`), Malayalam chillus/`ന്റ`/`റ്റ` (`നിന്റെ` -> `ninte`, `കാറ്റും` -> `kaattum`), Bengali conjuncts and common-word overrides (`শুকনো পাতার নূপুর পায়ে` -> `shukno patar nupur paye`), Marathi `ऱ` and Hindi conjunct schwa (`प्रभा` -> `prabha`, `अप्सरा` -> `apsara`), plus final-vowel shortening before trailing punctuation (`कोई?` -> `koi?`).
- **Home, artists and downloads**: Home feed Quick picks items no longer repeat in later shelves; bulk download now reports failures even when some tracks were already downloaded and counts missing/non-online ids as failed; artist/genre group pages gained bulk download; playlist/album track sheets now support download/remove and online artist links instead of local-only edit/hide actions; search playlist rows show the playlist icon; the track sheet no longer keeps a stale download state across tracks.
- Version bumped to `1.3.3` (versionCode `1303`).

## [1.3.2] - 2026-12-26

Audio-source, recommendations, lyrics, romanization and online-library update. Audio now resolves only through the built-in JioSaavn (up to 320 kbps) and Audius catalogs — InnerTube is metadata-only — and the recommended queue is a catalog radio.

### Changed

- **Audio sources**: InnerTube is now metadata-only (search, home, browse). Stream resolution uses **JioSaavn** (exact id → search → artist catalog) and **Audius** (exact id → search). InnerTube player resolution was removed after the anonymous player endpoint became bot-gated (`LOGIN_REQUIRED`) on both mobile networks and datacenter IPs.
- **Recommended queue**: `related_tracks` is rebuilt as a catalog radio. JioSaavn uses album mates, the artist's top songs and `Let's Play` playlist, similar artists, album recommendations and the language's trending chart; Audius uses its related-track and related-artist graph. Cover/karaoke/remix/instrumental/preview variants and cross-language tracks are filtered, artists rotate, and every recommendation resolves by id. Cache key is `related:v3:`.
- **Start Radio**: online track sheet now has a Start Radio action that replaces the queue with the seed plus its recommendations. TrK0 Flow is on by default (migration `flow-autoplay`) and de-duplicates against the current queue.
- **Stream cache**: versioned `source:v4:` key with a title/artist/duration fingerprint; `invalidateStreamCache` clears a track's cached streams so retries resolve fresh.
- **Source health / settings**: copy now states that YouTube Music is metadata-only; the "Prefer 320kbps" toggle only picks the 320 kbps JioSaavn tier.
- Version bumped to `1.3.2` (versionCode `1302`).

### Fixed

- **Romanization**: Japanese kanji now resolve through the full JMdict common-word table + KANJIDIC2 jouyou readings (lazy-loaded, ~470 KB) with longest-match, verb/adjective stem inflection and okurigana handling, so lines like Lemon's lyrics romanize instead of staying Japanese. Hindi schwa syncope and word-final vowel shortening fixed (`मुझको इतना` -> `mujhko itna`, `में` -> `mein`, `तेरा` -> `tera`, `बताए` -> `bataaye`). Urdu/Sindhi gain a common-word lexicon plus consonant-cluster vowel insertion (`دل کی بات` -> `dil ki baat`, `میں` -> `mein`).
- **Lyrics parsing**: LRCLIB word-sync `lyricsfile` parser rewritten to be indentation-tolerant and monotonic, with quoted-scalar and empty-line handling; LRC drops empty A2 lines and wider credit lines; TTML background-vocal role detection and Apple Music word-timing regression tests added.
- **Lyric cache validation**: mismatch detection reads `[al:]` album tags too and only re-fetches (never deletes) cached lyrics when the evidence is unambiguous.
- **Online fallback shelves**: the empty "Top songs" chart shelf was replaced by song-search fallback feeds (`FALLBACK_FEEDS`), fixing an empty Home when the YouTube Music feed fails.
- **Collections**: tapping a track in an artist page's "Top songs"/"Videos" shelf now plays the shelf instead of opening an empty collection.
- **Multi-artist credits**: InnerTube track parsing keeps the full artist credit (`A, B & C`) instead of only the first linked artist.
- **Downloads**: media downloads now retry once on transient network/429/5xx failures (partial `.part` files are still removed on failure), and concurrent taps for the same track share one in-flight download instead of racing.
- **Lyrics providers**: replaced lyrics.ovh with **lrc.red** (word-timed LRC A2) in the default provider order. Existing installs are migrated, and cached lyrics whose LRC tags clearly belong to another song are cleared so automatic lookup can fetch the correct match again.
- **Lyrics matching**: provider search hits are scored against title, artist, album, and duration, so covers, unrelated longer titles, and remixes no longer beat the correct recording.
- **Romanization**: fully offline now (Google Translate removed). Removed reliance on `String.prototype.normalize`, fixed composed/decomposed nukta letters in Devanagari, Bengali and Gurmukhi, fixed Gujarati long-ī, Assamese `ৰ/ৱ`, Gurmukhi addak, Malayalam chillus, Odia/Tamil/Telugu/Kannada missing letters, Sindhi/Arabic punctuation, decomposed two-sign vowels, ZWJ/ZWNJ leaks and the broken script-range regex. Added offline Cyrillic, Greek, Hebrew, Chinese (pinyin-pro), Korean (aromanize) and a curated Japanese kanji reading map; unknown kanji lines stay intact instead of half-romanizing.
- **TTML parsing**: rewrote the parser for word spans, split words, background vocals, metadata/credits, translation/romanization roles, XML entities (single-pass), nested metadata divs, comments, quoted and namespaced attributes, monotonic word timestamps, and plain-second, offset, clock and hour timestamps. LRC and TTML lines are sorted chronologically; LRC supports hour timestamps.
- **LRC parsing**: supports CRLF files, repeated lines with multiple leading timestamps, wider provider credits, and hour timestamps.
- **Track runtime**: home items parse their duration token (with validation), and the player records the reported duration (race-guarded against track transitions), fixing `0:00 → 0:00` runtime display.
- **Playback**: fixed offline downloaded-track playback (`file://` handling), guarded async stream loads against stale selections, and fixed JioSaavn artist parsing (`artistMap.primary_artists` / `Artist - Album` subtitle) plus a stronger wrong-artist penalty so covers no longer outrank the original. Source cache bumped to `v2` to drop bad cached streams.
- **Artists & recommendations**: artist pages now include album/single/playlist shelves, online artist names are tappable from Now Playing, and Flow/related-track ranking prefers the same artist while filtering karaoke/instrumental and down-ranking covers/remixes.

## [1.3.1] - 2026-12-23

Online-library and playback bug-fix release.

### Fixed

- **Downloads**: `file://` URIs were being passed to the Rust downloader, which expects filesystem paths. Single-track and whole-playlist downloads now work, skip already-downloaded tracks, and continue on individual failures with a partial-result summary.
- **Search playback / mini player**: the mini player is now visible on Search, Downloads, History, Online Home, Collections and Groups, while staying hidden on Now Playing, Settings, forms and utility screens.
- **Automatic queue**: tapping a song in Search or Online Home now queues the surrounding result list instead of only playing one track.
- **Artists and Genres**: derived lists now use only listened + downloaded online tracks, so Artists no longer shows the entire catalog and Genres is no longer empty after listening.
- **Genre persistence**: online genre metadata is preserved when a later search result lacks a genre and is now saved with downloads too.
- **TTML lyrics**: metadata blocks and lines such as Date, Info and By are stripped from subtitle lyrics; LRC provider credit lines are also hidden.
- **Romanization**: online Google Transliteration upgrade (Hindi, Bengali, Urdu, Japanese, Sinhala, Armenian, Ethiopic, Myanmar, Khmer and more) with long-lyric chunking, merged-line delimiter retry, CJK word-line fallback and offline fallback; Unicode NFC and nukta handling fix decomposed Indic/Arabic forms.
- **Downloaded lyrics**: embedded lyrics are now read back for downloaded online tracks, so lyrics already inside the file appear offline even without a cached database entry.
- **Lyrics UI**: removed the redundant edit control from the Now Playing lyric overlay while keeping fullscreen; karaoke moved into the overlay.
- **Lyrics providers**: added **NetEase Cloud Music** (line-synced, often already romanized) and **Better Lyrics** (syllable TTML) providers, with a migration for existing installs. The lyrics source sheet now checks each provider for the current track, lists available sources first, and disables unavailable ones.
- **Performance**: reduced Home feed queries, added query caching to on-device library screens, and removed avoidable refetches.

### Added

- **Home feed**: now combines YouTube Music's real home shelves (playlists, albums, artists and song mixes) with Spotify-style local shelves — Quick picks, Jump back in, Your artists and Your genres — and falls back to charts/curated searches only if the home feed is unavailable.
- **Lyrics with downloads**: downloading an online track now fetches its lyrics and embeds them in the audio file (ID3v2 `USLT`, MP4 `©lyr`, Vorbis `LYRICS`), so the lyrics travel with the song and work offline. Download streams prefer MP4/AAC over WebM/Opus so tagging works reliably.

### Changed

- Version bumped to `1.3.1` (versionCode `1301`).

## [1.3.0] - 2026-12-23

Online-first library update: downloads everywhere, on-device history, derived artists/genres, playlists with export, lyrics automation/romanization, and UI polish.

### Added

- **Downloads section**: new nav tab organizing downloaded music into Songs, Artists, Genres, and Playlists, with per-track download actions across Search/Collection and track details.
- **On-device History**: new nav tab with listened Songs, Artists, and Genres derived from play events inside TrK0.
- **Artists & Genres from listening**: nav Artists and Genres are now derived from listened/downloaded online tracks; tapping opens a playable group screen.
- **On-device playlists + export**: save online tracks to playlists, download a whole playlist in one tap, and export as M3U or CSV ready for Spotify (Exportify) and YouTube Music importers.
- **Automatic lyrics**: lyrics are fetched automatically when a track changes and cached per track.
- **Karaoke mode**: a focused fullscreen lyric view with larger active-line highlighting, one-tap from Now Playing or Lyrics settings.
- **Crossfade**: optional 0–12 second fade-out/fade-in between tracks in Playback settings.
- **Offline Latin-script romanization**: non-Latin lyrics (Devanagari, Bengali, Gurmukhi, Gujarati, Odia, Tamil, Telugu, Kannada, Malayalam, Arabic/Urdu, and more) can be transliterated offline into Latin script with a toggle; timings are preserved.
- **Polished Offline Screen**: branded full-screen offline state with Retry and Go to Downloads; Downloads and History remain usable offline.
- **New loading indicator**: replaced the three-dot loader with a branded animated music glyph.
- **Bulk downloads**: one-tap download for user playlists, skipping tracks that are already downloaded.
- **Crowded Online Home**: multiple playable trending/chart sections aggregated and deduped.
- **Genre metadata for online tracks**: JioSaavn language/genre now flows through Rust/UniFFI into the local DB (`online_genre`, migration 0022).

### Changed

- Removed local-music tabs/navigation and the old onboarding scanning flow; onboarding is now app-update settings + continue.
- Removed cluttered Search/Browse/Discover/Import/Downloads/Scanning shortcuts from Settings; kept sources, scrobbling, appearance, playback, lyrics, audio effects, and links.
- **Audio Effects fixed**: equalizer initialization now retries until the native audio session exposes settings, applies persisted enabled/preset/custom bands, and avoids duplicate "Custom" presets.

### Fixed

- Online track album/artist metadata now resolves in playlist detail views.
- Version bumped to `1.3.0` (versionCode `1300`).

## [1.2.1] - 2026-12-22

### Fixed

- **Wrong-artist matches**: when a same-title song by a different artist was in
  the JioSaavn results, it could outrank the requested track. Artist mismatch
  now scores far below a correct (or partial, e.g. multi-artist credit) match.

## [1.2.0] - 2026-12-22

Online playback, lyrics, and feed improvements.

### Fixed

- **Online streaming**: playback now always resolves through the built-in direct sources (JioSaavn 320 kbps / lossless when enabled) before falling back to InnerTube, because YouTube's anonymous player endpoint is bot-gated ("Sign in to confirm you're not a bot"). Works out of the box; `Prefer 320 kbps` defaults on.
- **Online downloads** now use the best available source (`download_best_track`).
- **Lyrics on online tracks**: embedded/adjacent lyric lookups were throwing on `trk0://online/...` URIs and aborting lyric discovery — guarded so online provider search always runs.
- **Lyrics coverage**: built-in providers now use LRCLIB's fuzzy `/api/search` (with array-candidate fallback) instead of strict `/api/get`, plus lyrics.ovh.

### Added

- **Word-by-word lyrics**: new built-in `LRCLIB (word-synced)` provider parses LRCLIB's `lyricsfile` word timings and renders per-word highlighting.
- **Richer Online Home**: "Top songs" two-column grid from YouTube Music charts plus denser sections (up to 20 sections × 20 items).
- **Faster startup**: for existing users the library scan now runs in the background instead of blocking the UI; the Online feed opens immediately. Onboarding still shows scan progress.

## [1.1.0] - 2026-12-22

Online-first update and release-stability fix.

### Fixed

- **Online engine on release builds**: R8 minification was stripping/renaming UniFFI-generated Kotlin bindings and JNA classes, so every `Trk0Core.initialize` call failed with `NoClassDefFoundError` and all online features (search, home, browse, streaming, sources health) were unusable. Added ProGuard keep rules for `uniffi.**`, `com.sun.jna.**`, `expo.modules.trk0core.**`, and native methods.
- Flow autoplay now has a toggle in Playback settings.

### Added

- **Three ABIs**: release builds now ship `armeabi-v7a`, `arm64-v8a`, and `x86_64` APKs.
- **Online-first navigation**: Online is the default first tab/home screen; library tabs (Home, Folders, Playlists, Albums, Artists, Genres) remain available and configurable. Existing installs are migrated to add the Online tab.

## [1.0.0] - 2026-12-22

Final Android release. Direct, serverless music streaming with built-in 320 kbps (JioSaavn) + multi-provider lossless audio resolved in the Rust engine — no hosted servers, Rooms, add-on URLs, or AI lyrics translation.

### Added

- **Built-in direct sources** (M6): JioSaavn 320 kbps DES-ECB client and six lossless providers (monochrome, qobuzdl, instable, deezer, eljohnzc, lastbabe) with parallel racing, circuit breakers, HMAC public IDs, stream validation, and a localhost-only token-authenticated range relay for throttled hosts.
- **Engine** (M6): `resolve_best_stream` (lossless → relay → JioSaavn 320 → InnerTube fallback), `source_health`, `related_tracks` for Flow autoplay, plus UniFFI bindings.
- **Lyrics** (M3): LRCLIB synced/plain and lyrics.ovh seeded as built-in providers on first launch; user-editable provider manager.
- **Discovery & library** (M4): Online Discover (Explore/Charts/Moods & Genres/Podcasts), Spotify-style list import, CSV import/export helper, Flow autoplay via `relatedTracks` on queue end.
- **Integrations** (M5): ListenBrainz + Last.fm scrobbling with offline outbox, song.link sharing, listening stats, TrK0 Rewind.
- **Android bridge** (M6): `resolveBestStream`, `sourceHealth`, `relatedTracks` via UniFFI; `prefer320`/`preferLossless`/`flowAutoplay` preferences; Sources settings screen with provider health panel; localhost-only cleartext network config for the loopback relay.

### Changed

- Version bumped to `1.0.0` (versionCode `1000`); `v0.2.0` remains the only pre-v1.0 release — no intermediate versions.
- Playback resolves through built-in sources when `prefer320`/`preferLossless` is on, falling back to InnerTube automatically.

## [Unreleased]

### Added

- **M0 foundation** — monorepo with the MissingCore/Music fork in `apps/mobile`, the Rust workspace (`trk0-core`, `trk0-sources`, `trk0-crypto`, `trk0-recognition`, `trk0-uniffi`), and the thin Expo/UniFFI bridge module.
- Cloud CI workflows for Rust tests + UniFFI bindings smoke, Android debug APK builds, and unsigned iOS Simulator builds.
- Brand kit (`brand/`) with dot-matrix wordmark and symbol masters, app icons, adaptive icons, splash/bootsplash assets, widget previews, notification icon, and in-app placeholder glyphs.

## [0.2.0] - 2026-12-22

Early Android release (M2 + M3 checkpoint). First public APK and the only pre-v1.0 release — the next version is `v1.0.0`, published once M3–M6 and the parity matrix are complete. No intermediate versions.

### Added

- **M2 Rust core** (`crates/trk0-core`): anonymous InnerTube client for search, home, album/artist/playlist browse, and stream resolution; tolerant response parsers; SQLite cache with expiry/prune/clear; bounded HTTP retries; atomic size-limited downloads.
- **Stream resolution**: `VISIONOS` → `ANDROID_VR` player fallback with `visitorData`, returning direct playable audio URLs; per-play resolution with cached stream qualities.
- **UniFFI engine** (`crates/trk0-uniffi`): exported `Engine` object with typed records and flat `EngineError` mapping; generated Kotlin bindings wired into the Expo module.
- **Android core bridge**: coroutine-based Expo module API for search, home, browse, stream resolve, downloads, cache, and version info.
- **Online streaming UI**: Online Home, Online Search (songs/albums/artists/playlists), Online Collection (browse + play all + download collection), and Downloads manager with storage totals and delete confirmation.
- **Online library persistence**: schema migration `0021_online_tracks.sql` adding track source/external ID/download path columns and `online_list` storage.
- **Quality/source badges** on Now Playing, Track details, online collections, and downloads (codec, bitrate, Hi-Res, Stream/Downloaded).
- **Release workflow** (`.github/workflows/release.yml`): builds Android release APKs (`arm64-v8a`, `x86_64`) on `v*` tags, signs with repository keystore secrets (debug-key fallback warning), and publishes a GitHub Release.

### Changed

- Stream playback resolves a fresh URL (or local download) right before loading; failed stream loads show a toast and retry once on playback error.
- Gapless/preload guards stream-resolution failures; waveform analysis only runs on local files.
- Now Playing metadata, played-from navigation, Android Auto, scanning/cleanup, and playback error handlers are safe for online tracks.
- Local Tracks and local search lists exclude online tracks.
- Downloaded files that were removed externally fall back to streaming.
- Widget artwork passes through remote artwork URLs.

### Fixed

- Android Kotlin build: disambiguated zero-arg `Coroutine` overloads in the Expo module.
- Downloads list sorts stably by name and handles collection download stop-on-error progress.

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
