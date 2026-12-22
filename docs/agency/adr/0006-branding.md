# ADR 0006 — TrK0 branding and identifiers

- **Status:** Accepted
- **Date:** 2026-12-21

## Context

The project was previously nicknamed "Type0" and is built on MissingCore/Music and Echo Music. The product must not use upstream names or trademarks as its own identity.

## Decision

- Product name: **TrK0** (exact spelling/capitalization).
- Package / bundle ID: `com.trk0.music` on Android and iOS.
- Deep-link scheme: `trk0`.
- Feature names: TrK0 Find (recognition), TrK0 Flow (Echo Brain), TrK0 Link (Echo Connect/LAN sync), TrK0 Rewind (Wrapped recap), Pulse (visualiser).
- Rust crates: `trk0-core`, `trk0-sources`, `trk0-crypto`, `trk0-recognition`, `trk0-uniffi`; RN module `trk0-core`.
- Remove Nothing/Glyph/Echo/MissingCore branding from product UI, metadata, icons, strings, and store-like surfaces. Keep upstream copyright notices in license/credits files as required by AGPL.
- Brand assets (icon, splash, wordmark) are original works.

## Consequences

- Rebranding touches `app.config.ts`, Android project namespace/applicationId, assets, strings, deep links, widget labels, and docs.
- The initial rebrand (identity, identifiers, icons, splash, strings, links, and removal of upstream store/Sentry/branding assets) was executed during M0; remaining visual/string parity checks continue in M1.
- Upstream sync diffs become slightly larger around branding files; keep brand changes in isolated files where possible.
