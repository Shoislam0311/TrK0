# M3–M6 lane results

Live notes from the parallel build. Lead integrates from here.

## Lane A — Rust sources (M6)

### A1 `trk0-sources` (`saavn`, `lossless`, `http`)
Status: in progress. `http.rs` draft exists; `saavn.rs`/`lossless.rs` pending.

### A2 `relay.rs`
Status: complete, not yet compiled.

- `crates/trk0-sources/src/relay.rs` — only file added.
- Public API: `RelayServer::start() -> Result<Arc<RelayServer>, SourceError>`,
  `RelayServer::relay_url(&self, target: &str) -> String`.
- Binds `127.0.0.1:0`, per-session token in the path, HTTPS targets only in
  release; 403/400/405/416 paths covered.
- Parallel range relay: 64 KiB first chunk flushed early, ≤45 chunks,
  6 worker threads, ordered writer, cancel flag on client write failure.
- 8 offline tests with a mock threaded origin (no internet).
- **Lead step:** add `pub mod relay;` + `pub use relay::RelayServer;` to
  `crates/trk0-sources/src/lib.rs` — until then `relay.rs` is an orphan
  module and its tests do not run.
- Known limits: no seek cache; bounded memory is per chunk not per response;
  token falls back to xorshift if `/dev/urandom` is unavailable; on-device
  loopback playback still needs a real device.

### A3 core engine + UniFFI
Status: in progress. `engine.rs` source fields, `resolve_best_stream`,
`source_health`, `related_tracks`, `client.next()`, `parse_related_tracks`
landed; UniFFI records/methods pending.

## Lane B — lyrics providers (M3)
Status: complete.

- Seed once in `core/store.ts` `_init` via `hasSeededProviders`.
- Defaults: `builtin-lrclib-synced`, `builtin-lrclib-plain`, `builtin-lyrics-ovh`.
- Deletion is permanent by design; no restore action.
- `%duration%` sends `0` when duration is unknown (LRCLIB may miss).

## Lane C — discovery / import (M4)
Status: screens + helpers written, pending final button swap and report.

- `modules/online/screens/OnlineDiscoverView.tsx` — Explore, Charts,
  Moods & Genres, Podcasts, plus Spotify Import row.
- `modules/online/screens/SpotifyImportView.tsx` — `Title - Artist` lines,
  sequential search, `online:import-<ts>` playlist, summary + matched rows.
- `modules/backup/CSV.ts` — RFC4180 export/parse, duration in seconds.
- Not covered: blocked artists, Flow autoplay (lead wires Flow), Rewind share.

## Lane D — scrobbling / share (M5)
Status: in progress (store, scrobble client + local MD5 test, settings view,
TrackSheet share action).

- Outbox lives in the persisted zustand store (AsyncStorage), **not** SQLite;
  `0022_scrobbles.sql` is dropped from the plan.
- Tokens persist in plaintext AsyncStorage — acceptable for a local-only app,
  must be documented in the privacy note.
- Last.fm session key is pasted into settings; no OAuth flow in scope.

## Lane E — bridge / Sources UI
Status: in progress. TS wrappers, Kotlin `AsyncFunction`s, preference fields
and `ToggleableKey` union done; `apply.ts` resolution, Sources UI and the
localhost cleartext config pending.

- Fallback policy: `resolveBestStream` failure falls back to InnerTube so
  playback never breaks on a dead provider.
- `flowAutoplay` exists in the preference store but is deliberately not on the
  Sources screen.

## Release blocker (v0.2.0 dry-run)

`minifyReleaseWithR8` failed on `java.awt.Component` referenced by
`com.sun.jna.Native.getWindowHandle0`. Fixed with `-dontwarn java.awt.**` and
`-dontwarn javax.swing.**` in `apps/mobile/android/app/proguard-rules.pro`.
Dry-run needs a re-run to confirm.
