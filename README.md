<p align="center">
  <img src="brand/png/readme-banner-1280x320.png" alt="TrK0" width="720">
</p>

# TrK0

TrK0 is an unofficial, ad-free, open-source music app for **Android and iOS**. It pairs the exact frontend and player experience of [MissingCore/Music](https://github.com/MissingCore/Music) with a Rust engine and the complete Echo Music feature set.

**Serverless by design:** TrK0 runs no servers. 320 kbps and lossless audio are resolved directly inside the app, and there is no group-listening relay.

**Distribution:** Android APKs are published on [GitHub Releases](https://github.com/Shoislam0311/TrK0/releases) (no Google Play listing). iOS builds target TestFlight / self-build once signing is configured. No App Store listing.

**License:** AGPL-3.0-only · **Source:** [github.com/Shoislam0311/TrK0](https://github.com/Shoislam0311/TrK0)

## Status

**M0 — Foundation (in progress).** Nothing is released yet. Public v1.0 ships only when every item in the parity matrix is complete.

## Repository layout

```
TrK0/
├── apps/mobile/                  # MissingCore/Music fork (React Native / Expo, AGPL-3.0-only)
├── brand/                        # TrK0 brand kit: SVG/PNG masters, board, build tools
├── crates/
│   ├── trk0-core/                # Rust engine: streaming, search, downloads, DB, stats, Link
│   ├── trk0-sources/             # Built-in direct 320 kbps + lossless resolvers, loopback relay
│   ├── trk0-crypto/              # Stream signature/decipher helpers
│   ├── trk0-recognition/         # On-device audio recognition (Android; iOS uses ShazamKit)
│   └── trk0-uniffi/              # UniFFI interface → Kotlin + Swift bindings
├── reference/
│   ├── echo-saavn-320/           # Upstream snapshot: EchoMusicApp/320kbs-extension (MIT)
│   └── echo-lossless/            # Upstream snapshot: EchoMusicApp/lossless-extension (GPL-3.0)
├── docs/
│   ├── PLAN.md                   # Product and build plan
│   ├── BRAND.md                  # Brand palette, mark usage, asset inventory
│   ├── BUILD.md                  # Cloud CI build + install notes
│   ├── HOSTING.md                # Serverless decision (no hosting required)
│   ├── SOURCES.md                # 320 kbps + lossless porting map
│   ├── API_KEYS.md               # Accounts and keys checklist
│   ├── UPSTREAM.md               # Tracked upstream commits
│   ├── PRIVACY.md                # Privacy policy
│   └── agency/                   # ADRs, parity matrix, quality artifacts
└── scripts/                      # Build, codegen and release helpers
```

## Documentation

- [docs/PLAN.md](docs/PLAN.md) — final product and build plan
- [docs/BRAND.md](docs/BRAND.md) — TrK0 brand board, palette, and asset usage
- [docs/BUILD.md](docs/BUILD.md) — cloud-only build and install guide
- [docs/HOSTING.md](docs/HOSTING.md) — why no server is needed
- [docs/SOURCES.md](docs/SOURCES.md) — how direct 320 kbps and lossless work
- [docs/API_KEYS.md](docs/API_KEYS.md) — keys to collect later
- [docs/PRIVACY.md](docs/PRIVACY.md) — privacy policy
- [docs/agency/parity-matrix.md](docs/agency/parity-matrix.md) — v1.0 release checklist
- [NOTICE](NOTICE) and [ATTRIBUTIONS.md](ATTRIBUTIONS.md) — upstream credits

## Contributing

- Report bugs and request features in [GitHub Issues](https://github.com/Shoislam0311/TrK0/issues).
- Builds run in GitHub Actions only; see [docs/BUILD.md](docs/BUILD.md).

## License

TrK0 is licensed under **AGPL-3.0-only** (see [LICENSE](LICENSE)). Forked and reference upstream code keeps its own license and notices; see [NOTICE](NOTICE) and [ATTRIBUTIONS.md](ATTRIBUTIONS.md).

TrK0 is not affiliated with MissingCore, Echo Music, YouTube, Google, JioSaavn, Qobuz, or any audio provider. It is provided for personal, lawful use; users are responsible for complying with the terms of services they use.
