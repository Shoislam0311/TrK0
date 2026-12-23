# Contributing

Contributions should make the app more dependable, not merely more complicated. Preserve MissingCore’s UI and player parity, the serverless boundary, the shared Rust engine, and the TrK0 visual identity.

## Ground rules

- **Builds are cloud-only.** Compiling Rust cross-targets, Gradle, CocoaPods, and Xcode all run in GitHub Actions. Local work is limited to source editing, documentation, and lightweight static checks. Do not add scripts or instructions that require a full local Android/iOS/Rust build toolchain.
- **Serverless only.** TrK0 ships no server, no relay service, no hosted add-on, no Rooms backend, and no custom add-on server URL manager. Source logic lives in `crates/trk0-sources` and runs inside the app.
- **AGPL-3.0-only.** All product code is licensed under AGPL-3.0-only. Keep upstream notices intact. Do not import code under a license that is incompatible with AGPL-3.0-only.
- **TrK0 identity.** Use only the assets and rules in [docs/BRAND.md](./docs/BRAND.md). Do not introduce MissingCore, Nothing, Glyph, or Echo branding into product UI, metadata, icons, strings, or store-like surfaces. Copyright notices belong in license and credits files.
- **No upstream links or store flows.** In-app links point to `https://github.com/Shoislam0311/TrK0`. Do not add Google Play/App Store links, store update flows, upstream Sentry DSNs, or analytics without an explicit, disclosed decision.
- **No secrets.** Never commit `.env` files, keystores, tokens, signing material, or private keys.

## Prerequisites

You only need a full toolchain if you choose to run lightweight checks locally; CI is authoritative.

| Tool | Version | Notes |
| --- | --- | --- |
| Node.js | 26.x (see `apps/mobile/.nvmrc`) | Matches CI |
| pnpm | 11 (set by CI) | `apps/mobile/pnpm-lock.yaml` is the lockfile |
| Yarn | 4.13.0 via Corepack | Only needed for the git-hosted audio module prepare script in CI |
| Rust | stable | Workspace tests and UniFFI bindings generation |
| JDK | 21 | CI Android job only |
| Android SDK / NDK | Preinstalled on the CI runner; CMake 3.31.6 installed by CI | CI Android job only |
| Xcode | `macos-latest` defaults | CI iOS Simulator job only |

## Quick start

```bash
git clone https://github.com/Shoislam0311/TrK0.git
cd TrK0
```

Read these before changing code:

- [docs/PLAN.md](./docs/PLAN.md) — architecture, scope, milestones, quality gates.
- [docs/BUILD.md](./docs/BUILD.md) — cloud CI workflows, artifacts, bridge layout.
- [docs/BRAND.md](./docs/BRAND.md) — brand geometry, palette, asset generation.
- [docs/SOURCES.md](./docs/SOURCES.md) — direct 320 kbps and lossless design.
- [docs/agency/parity-matrix.md](./docs/agency/parity-matrix.md) — v1.0 release checklist.
- [docs/agency/adr/](./docs/agency/adr/) — accepted architecture decisions.

Useful static checks when dependencies are available:

```bash
cd apps/mobile
pnpm install --frozen-lockfile
pnpm typecheck        # tsc --noEmit — must pass
pnpm lint             # expo lint — must pass when touched files are covered
pnpm test             # jest — run when tests exist for your change

cd ../..
cargo test --workspace # Rust tests — if a Rust toolchain is available
```

Brand assets are generated, not hand-edited:

```bash
python3 brand/tools/build_brand.py
python3 brand/tools/apply_brand.py
```

## Repository layout

| Path | Purpose |
| --- | --- |
| `apps/mobile/` | MissingCore/Music fork — React Native/Expo app. Keep fork diffs minimal and isolated. |
| `crates/` | Rust workspace: `trk0-core`, `trk0-sources`, `trk0-crypto`, `trk0-recognition`, `trk0-uniffi`. |
| `brand/` | Brand masters, review board, and asset generator scripts. |
| `reference/` | Unmodified upstream snapshots — reference only; never shipped or modified. |
| `docs/` | Product, build, brand, source, and quality documents. |
| `scripts/` | Build, codegen, and release helpers. |
| `.github/workflows/` | Cloud Android/iOS CI. |

## Branching

`main` is the release line. Open a pull request from a short-lived branch:

| Prefix | Use for |
| --- | --- |
| `feat/` | New behavior (e.g. `feat/sleep-timer`) |
| `fix/` | Bug corrections (e.g. `fix/widget-refresh`) |
| `docs/` | Markdown-only changes (e.g. `docs/readme-refresh`) |
| `brand/` | Brand assets and icon wiring (e.g. `brand/splash-colors`) |
| `ci/` | Workflows and build scripts (e.g. `ci/cmake-version`) |
| `chore/` | Tooling, dependencies, cleanup |
| `test/` | Test coverage and harness changes |

Keep branches rebased on `main` so history stays linear.

## Commit convention

Use [Conventional Commits](https://www.conventionalcommits.org/): `type: short imperative summary`.

```bash
feat: add TrK0 LoopbackRelay descriptor
fix: correct workspace detection in iOS workflow
docs: refresh README and root policies
chore: bump Expo SDK
ci: install CMake 3.31.6 for Android
```

Types: `feat`, `fix`, `docs`, `brand`, `test`, `refactor`, `chore`, `ci`, `revert`. One logical change per commit. Release commits are cut by maintainers only.

## Before you open a pull request

- Run the relevant checks if your environment supports them (typecheck, lint, tests, `cargo test --workspace`). Report what you ran and what CI must verify.
- Update docs when behavior, builds, brand, links, or scope changes.
- Check the [parity matrix](./docs/agency/parity-matrix.md) and mark rows only when verified on a build/device — never from a code change alone.
- Add or update an ADR in `docs/agency/adr/` for architecture, source, licensing, or distribution decisions.
- Keep new provider logic compiled-in, HTTPS-only, bounded, and tested with fixtures. No scraping at runtime in the app, no arbitrary user-supplied URL fetching.
- Keep UI changes aligned with the MissingCore visual system and [docs/BRAND.md](./docs/BRAND.md). Do not add upstream branding or ornamental redesigns.
- Do not commit `.env` files, Android keystores (`*.jks`, `*.key`, `*.p12`), access tokens, signing material, or personal data.

## A useful pull request

- Name the user problem first, then the behavior you changed.
- List the checks you ran, and any testing that still needs a device or cloud CI.
- Call out impact on authentication, playback, data contracts, Android package configuration (`app.config.ts`, `android/`), iOS prebuild config, or the Rust bridge.
- Keep visual changes aligned with the existing MissingCore player UI and TrK0 brand.
- Keep the PR small enough to review in one pass. Split unrelated changes.
- Link the issue it closes (`Closes #123`).

## Code review rules

Every PR needs one maintainer approval before merge. Reviewers check, in order:

1. **Correctness** — does it fix the stated problem without regressions? New behavior that can regress needs a test.
2. **Parity & architecture** — preserves MissingCore UI/player parity, the thin UniFFI/RN boundary, and serverless direct sources.
3. **Brand & legal** — no upstream marks or links in product UI; AGPL notices intact; no incompatible code; no secrets.
4. **Design bar** — matches the existing MissingCore player and [docs/BRAND.md](./docs/BRAND.md): readable contrast, clear hierarchy, restrained red accent.
5. **Hygiene** — CI green (typecheck, Rust tests, Android, iOS), no debug leftovers, no `console.log` in shipped code, docs updated.

Be direct and specific in review comments. Suggest the fix, not just the flaw. The author owns the rebase; the reviewer owns the bar.

## Community & support

Official community channels are shared with [Aniraku](https://github.com/Aniraku/Aniraku-App):

- Discord: [discord.com/invite/kFajq9R9Ft](https://discord.com/invite/kFajq9R9Ft) — questions, feedback, and release news.
- Telegram: [t.me/aniraku_updates](https://t.me/aniraku_updates) — release and maintenance updates.
- Voluntary support: [SUPPORT.md](./SUPPORT.md) — Patreon and USDT (BSC/BEP20) details.

Participation is governed by [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md). TrK0 is free and ad-free; support never changes access to features.

## Issues

Search existing issues before filing. A good report has: app version or commit, APK/architecture, Android or iOS version and device, steps to reproduce, expected versus actual behavior, and logs or a screen recording where relevant.

| Label | Meaning |
| --- | --- |
| `bug` | Broken behavior on a supported build |
| `enhancement` | New feature or improvement request |
| `playback` | Player, queue, lyrics, audio quality |
| `sources` | Built-in 320 kbps / lossless resolution, provider health |
| `ui` | Visual, accessibility, layout issue |
| `brand` | Icons, splash, assets, identity |
| `docs` | README, guides, policies |
| `good first issue` | Small, well-scoped, safe for first-time contributors |
| `needs repro` | Waiting on reproduction steps or logs |
| `security` | Handled privately — see [SECURITY.md](./SECURITY.md), do not post exploits |

Found a vulnerability? Do **not** open a public issue. Report it privately per [SECURITY.md](./SECURITY.md).

## Release process (maintainers)

TrK0 has no Google Play or App Store pipeline. Releases ship from tags through GitHub Actions:

1. Bump the version in `apps/mobile/app.config.ts`.
2. Add a [CHANGELOG.md](./CHANGELOG.md) entry describing the user-facing change.
3. Update the README install section and parity matrix.
4. Tag and push: `git tag vX.Y.Z && git push origin vX.Y.Z`.
5. CI builds signed Android APKs (universal + ABI splits) and publishes them to GitHub Releases. iOS builds remain simulator/unsigned until signing is configured; TestFlight uploads require an Apple Developer account.

Never hand-edit generated outputs — brand assets come from `brand/tools/`, and native project files generated by Expo prebuild should be regenerated, not patched ad hoc.

---

`See also`

[README](./README.md) · [Support](./SUPPORT.md) · [Plan](./docs/PLAN.md) · [Build](./docs/BUILD.md) · [Brand](./docs/BRAND.md) · [Security](./SECURITY.md) · [Privacy](./PRIVACY.md) · [Terms](./TERMS.md) · [Code of Conduct](./CODE_OF_CONDUCT.md)
