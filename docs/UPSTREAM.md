# Upstream tracking

TrK0 imports upstream code as snapshots and records the exact base commit for every source. Update this file whenever an upstream base is re-synced.

## Tracked bases

| Upstream | Branch | Commit | Imported | TrK0 location | License | How used |
| --- | --- | --- | --- | --- | --- | --- |
| [MissingCore/Music](https://github.com/MissingCore/Music) | `dev` | `5f85d1fa45a755466d57f53cac1273d0d472496e` | 2026-12-21 | `apps/mobile/` | AGPL-3.0-only | Forked app (upstream `mobile/` directory + repo LICENSE, README, THIRD_PARTY notices) |
| [EchoMusicApp/320kbs-extension](https://github.com/EchoMusicApp/320kbs-extension) | default (`main`) | `f45eff0e6c5c2e22396d20a9fedc6ae6b0e8ee0b` | 2026-12-21 | `reference/echo-saavn-320/` | MIT | Snapshot used as porting reference for `crates/trk0-sources` |
| [EchoMusicApp/lossless-extension](https://github.com/EchoMusicApp/lossless-extension) | default (`main`) | `6a99428c7f74a28dbb59ff3b1bef5e7311ee01e9` | 2026-12-21 | `reference/echo-lossless/` | GPL-3.0-only | Snapshot used as porting reference for `crates/trk0-sources` |
| [EchoMusicApp/Echo-Music](https://github.com/EchoMusicApp/Echo-Music) | `main` | `f6d0318c51d8e92686fb696e8b9f746a1105e99f` | 2026-12-21 (reference only) | none | GPL-3.0-only | Feature and protocol reference for Echo parity |

## Import notes

- **MissingCore/Music:** only upstream `mobile/` was placed at `apps/mobile/`. Upstream repo-level `LICENSE`, `README.md`, and `THIRD_PARTY.md` were retained inside `apps/mobile/` as `LICENSE`, `UPSTREAM_README.md`, and `UPSTREAM_THIRD_PARTY.md`. Upstream `.git` history was not imported (tarball snapshot); the base commit is recorded here and in `NOTICE`.
- **Extension snapshots:** source trees copied without `.git`, `node_modules`, or build output. They remain unmodified as references; TrK0 does not ship or run these servers.
- **Echo-Music:** reference only. No Kotlin app code from it is shipped; behavior is re-implemented in Rust.
- **Attribution:** keep `NOTICE`, `ATTRIBUTIONS.md`, upstream license files, and in-app credits current whenever a base changes.

## Sync policy

1. Never auto-merge upstream changes into TrK0.
2. Keep the MissingCore fork diff minimal and isolated: identity/branding, iOS shims, the Rust bridge, and new features behind modules.
3. Before syncing a newer MissingCore commit, diff upstream against the tracked base, review branding/iOS/bridge conflict points, then update this table, `NOTICE`, and `ATTRIBUTIONS.md`.
4. If an upstream reference snapshot changes, update the SHA here and re-check the Rust port for protocol drift.
5. Upstream licenses must remain compatible with AGPL-3.0-only. Do not import code under an incompatible license.
6. Branding from upstream (MissingCore, Nothing, Echo, Glyph) must not return to product UI, metadata, icons, or strings — see [ADR 0006](./agency/adr/0006-branding.md).

## Verify current upstream heads

```bash
git ls-remote https://github.com/MissingCore/Music.git refs/heads/dev
git ls-remote https://github.com/EchoMusicApp/320kbs-extension.git HEAD
git ls-remote https://github.com/EchoMusicApp/lossless-extension.git HEAD
git ls-remote https://github.com/EchoMusicApp/Echo-Music.git refs/heads/main
```

---

`See also`

[README](../README.md) · [Attributions](../ATTRIBUTIONS.md) · [Notice](../NOTICE) · [Plan](./PLAN.md) · [Contributing](../CONTRIBUTING.md)
