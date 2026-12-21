# ADR 0001 — Fork MissingCore/Music for the exact UI

- **Status:** Accepted
- **Date:** 2026-12-21

## Context

TrK0 must ship the exact MissingCore/Music frontend and player experience, not an imitation. Re-creating the UI from screenshots would inevitably drift in layout, animations, haptics, and player behavior.

## Decision

Fork `MissingCore/Music` (`dev` branch) as `apps/mobile/` and keep it as the actual React Native/Expo app. Keep all modifications minimal and isolated:

- TrK0 identity: app name, icons, bundle/package ID `com.trk0.music`, strings, colors where branding requires.
- iOS platform shims for Android-only dependencies.
- New TrK0 features and streaming screens behind dedicated modules, written in the same visual language.
- Rust engine bridge under `modules/trk0-core`.

Track the base commit in `docs/UPSTREAM.md`; never auto-merge upstream.

## Consequences

- TrK0 inherits MissingCore's AGPL-3.0-only license (see ADR 0004).
- Upstream syncs are manual and diff-reviewed.
- MissingCore is Android-only, so iOS native work is ours (see ADR 0005).
- The initial import is a snapshot without upstream git history; the base commit is recorded in `NOTICE` and `docs/UPSTREAM.md`.
