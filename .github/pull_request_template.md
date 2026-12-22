## What changed

-

## Why

<!-- The user problem or issue this closes (e.g. Closes #123). -->

## Scope and boundaries

- [ ] MissingCore UI/player parity preserved (no ornamental redesign or upstream branding)
- [ ] Serverless boundary preserved — no hosted server, relay, add-on server URL manager, or Rooms
- [ ] Rust ↔ React Native bridge kept thin and typed (UniFFI bindings, no hand-written JSON protocol)
- [ ] AGPL-3.0-only notices and upstream attributions intact; no incompatible code imported
- [ ] No secrets, keystores, tokens, `.env` files, or personal data committed
- [ ] No Google Play / App Store links, store update flow, or unannounced analytics/crash reporting

## Verification

- [ ] `pnpm typecheck` in `apps/mobile` (if dependencies are available locally, otherwise note that CI must verify)
- [ ] `pnpm lint` / `pnpm test` (touched areas)
- [ ] `cargo test --workspace` (if Rust crates changed)
- [ ] Brand assets regenerated via `python3 brand/tools/build_brand.py` and `apply_brand.py` (if brand files changed)
- [ ] Screenshots attached for UI changes (when device/CI build evidence is available)
- [ ] Parity matrix updated only for rows verified with build/device evidence

## Notes for reviewers

<!-- Call out impact on auth, playback, data contracts, Android package config, iOS prebuild, or CI workflows. -->
