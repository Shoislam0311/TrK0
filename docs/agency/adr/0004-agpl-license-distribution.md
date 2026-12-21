# ADR 0004 — AGPL-3.0-only license and store-free distribution

- **Status:** Accepted
- **Date:** 2026-12-21

## Context

Forking MissingCore/Music (AGPL-3.0-only) requires TrK0 to be distributed under AGPL-3.0-only. Echo Music is GPL-3.0, which is compatible with AGPL-3.0 for the combined work. AGPL conflicts with App Store / Play Store distribution terms and DRM, and the user explicitly chose no stores and no monetization.

## Decision

- TrK0 mobile app is **AGPL-3.0-only**. Source is published.
- Reference/ported code retains its licenses: 320 kbps reference is MIT (c) 2024 Sumit Kolhe; lossless reference is GPL-3.0-only. Notices stay in `NOTICE`, `ATTRIBUTIONS.md`, license files, and the in-app credits screen.
- Distribution:
  - Android: signed APK (universal + ABI splits) via GitHub Releases; optional F-Droid later.
  - iOS: self-build and TestFlight once an Apple Developer Program membership exists.
  - No App Store, no Play Store, no monetization.
- No official YouTube/YouTube Music API key; streaming uses InnerTube as an unofficial client. The app shows an "unofficial, not affiliated" disclaimer.

## Consequences

- No store review or store fees, but users sideload APKs / use TestFlight.
- CarPlay needs Apple's entitlement approval independent of distribution.
- All source modifications must remain publicly available under AGPL-3.0-only.
