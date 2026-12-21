# ADR 0002 — Rust shared engine with UniFFI and a thin RN bridge

- **Status:** Accepted
- **Date:** 2026-12-21

## Context

Both Android and iOS need the same non-UI logic: InnerTube client, search/discovery, stream resolution, direct sources, lyrics aggregation, downloads, database, stats, recommendations, Spotify import, scrobbling, backups, and Link sync. Duplicating this in Kotlin and Swift would multiply bugs and memory use.

## Decision

- One Rust workspace under `crates/`:
  - `trk0-core` — main engine and domain logic
  - `trk0-sources` — built-in direct 320 kbps + lossless resolvers and loopback relay
  - `trk0-crypto` — signature/decipher helpers
  - `trk0-recognition` — Android audio recognition (iOS uses ShazamKit)
  - `trk0-uniffi` — UniFFI interface generating Kotlin and Swift bindings
- A thin React Native TurboModule/Expo Module at `apps/mobile/modules/trk0-core` exposes the generated bindings to JS with a small, typed, async API.
- Native audio stays on each platform: Android Media3/ExoPlayer via the existing audio module; iOS AVPlayer/AVAudioEngine via a new Swift module.
- UniFFI handles serialization and type mapping; no hand-written JSON protocol over the bridge.

## Consequences

- One implementation of shared logic; binary size grows modestly per ABI.
- Bridge API must stay narrow and stable; changing it requires regenerating Kotlin/Swift bindings.
- Rust build tooling (`cargo-ndk`, iOS targets, XCFramework) is part of the build pipeline from M0.
- Performance and memory claims must be measured against budgets each milestone.
