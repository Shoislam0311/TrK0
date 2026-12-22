# v1.0 Parity Matrix

> **Source of truth for release scope.** Public v1.0 ships only when every row below is checked and signed off. **Status:** M0 foundation complete in cloud CI; M2 streaming core + targeted M3 player hardening shipped in early Android release `v0.2.0`. Rows stay unchecked until fully verified with device evidence; iOS is deferred.

**Removed by design:** TrK0 Rooms / group listening, hosted add-on servers, custom add-on server URLs, and AI lyrics translation. Platform constraints are documented, not cuts.

**Legend:** ☐ not started · ◐ in progress · ☑ done + verified · N/A documented platform equivalent

## A. Playback & streaming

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
- [ ] Set song as ringtone (Android; iOS platform equivalent guidance)
- [ ] Android Auto + Apple CarPlay (CarPlay entitlement requires Apple approval)
- [ ] Google Cast + AirPlay (iOS platform equivalent)
- [ ] Canvas animations
- [ ] App updates from GitHub Releases

## B. Player UX & lyrics

- [ ] Exact MissingCore Now Playing screen and controls
- [ ] Vinyl-record seekbar on Now Playing (24 s per rotation; optional 1.8 s "Standard Vinyl Speed" toggle)
- [ ] Dotted seekbar, dotted dividers, play/pause ring, transitions, haptics
- [ ] Artwork-based ambient background + dynamic colour (opt-in)
- [ ] Up Next / queue sheet with drag reorder
- [ ] Hide player thumbnail; crop album art
- [ ] Multi-provider synced lyrics (LRCLIB, BetterLyrics, KuGou, Paxsenix, YouLyPlus, SimpMusic, Unison) with provider manager
- [ ] Word-by-word lyrics + lyric animations
- [ ] Full-screen lyrics / player modes and missing-lyrics states

## C. Library & personalization

- [ ] Tracks, Albums, Artists (multi-artist), Genres, Playlists, Favorites, Recently Played
- [ ] Folder browsing
- [ ] Local metadata editor (DB-level, non-destructive)
- [ ] Multi-select via long-press (~0.5 s): favorite, add to playlist, create & add, remove, hide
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
- [ ] Home-screen widgets: 4 widget variants + monochrome media widget + Pulse visualiser (Android: existing stack rebranded; iOS: WidgetKit)
- [ ] iOS Live Activities / Dynamic Island / Lock Screen controls (iOS platform equivalent)

## D. Discovery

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

## E. Audio Lab & built-in direct sources

- [ ] Built-in 320 kbps direct source (JioSaavn client in Rust; highest available AAC bitrate up to 320 kbps; track matching + cache)
- [ ] Built-in lossless direct sources (6 public providers; parallel racing; circuit breaker; provider priority/health/fallback)
- [ ] On-device loopback range relay for throttled lossless hosts (localhost only, token-authenticated)
- [ ] Sources settings: enable/disable 320 kbps and Lossless, quality preference, provider priority, health display (no server URLs)
- [ ] 10-band EQ with presets + AutoEq profiles (MissingCore-style UI extended)
- [ ] Spatial audio suite: 8D reverb, stereo widening, crossfeed, bass boost, virtualiser
- [ ] USB DAC bit-perfect output + Hi-Res Bluetooth telemetry (Android; iOS class-compliant USB DAC via AVAudioSession)
- [ ] End-to-end 320 kbps + lossless playback directly from device on Android + iOS

## F. Integrations & platform

- [ ] Last.fm + ListenBrainz scrobbling with offline outbox
- [ ] Discord Rich Presence
- [ ] Share as song.link (Odesli) + share as card
- [ ] TrK0 Link LAN pairing (6-digit code), library/playlist/preference sync, playback handoff/remote; mDNS `_trk0._tcp`; mobile-to-mobile, protocol ready for future desktop
- [ ] Community translations / i18n
- [ ] Open-source licenses & credits screen
- [ ] Optional Firebase analytics/crash reporting (off by default)

## G. Shell, identity & DX

- [ ] Rebrand entire app to TrK0 (`com.trk0.music`, icon, strings); no upstream trademarks in product UI or metadata
- [ ] Screens/UX parity audit vs MissingCore baseline (screenshot comparison)
- [ ] Echo feature audit (row-by-row sign-off)
- [ ] Settings with live preview cards, diagnostics, storage manager, source status

## Removed by design (not release gates)

- TrK0 Rooms / Listen Together and its relay.
- Self-hosted 320 kbps / lossless extension servers, add-on server URL manager, `server.json`, and hosted infrastructure. Replaced by the built-in direct sources in §E.
- AI lyrics translation (user-supplied LLM keys).

---

`See also`

[README](../../README.md) · [Plan](../PLAN.md) · [Sources](../SOURCES.md) · [M0 status](./m0-status.md)
