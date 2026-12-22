# Hosting

> **Decision:** TrK0 is **100% serverless**. There is no TrK0-operated server of any kind, and no hosting is required.

## Summary

| Topic | Decision |
| --- | --- |
| Servers / VPS / relay | **None** |
| Rooms relay | **Removed** — no group-listening feature |
| 320 kbps add-on server | **Not used** — built into the app (`crates/trk0-sources`) |
| Lossless add-on server | **Not used** — built into the app (`crates/trk0-sources`) |
| Domain / DNS / TLS / reverse proxy | Not required |
| Docker / container images | Not required |
| Bandwidth / monthly traffic | Zero TrK0 bandwidth — audio flows directly between the device and the source |
| `QOBUZ_ID_SECRET` deployment secret | Not needed — any ID signing is internal to the app |
| Static / CI infrastructure | GitHub repository, Releases, optional Pages, and GitHub Actions (free for public repos, including macOS runners) |

## How audio is fetched without a server

### 320 kbps

`crates/trk0-sources` calls JioSaavn's public web API directly from the device (no key, no server), resolves the highest available AAC link (up to 320 kbps), and hands it to the native player, which fetches audio straight from the CDN.

### Lossless

`crates/trk0-sources` ports the six public providers from Echo's lossless add-on (Qobuz-DL, LastBabe, Monochrome, Deezer, Eljohnzc, Instable) into Rust and races them directly from the device.

For hosts that throttle a single connection (for example `tracks.monochrome.st`), the app runs a **loopback-only HTTP relay on the device**: `127.0.0.1`, random ephemeral port, app-process only, random per-session token. It downloads parallel range chunks and feeds the native player in order. It is unreachable from the network and is not an internet relay.

### Fallback

If a direct provider is unreachable (endpoint change, rate limit, IPv4-only provider on an IPv6-only network), the source engine races and falls back across the other providers and normal YouTube Music playback. Fixes ship as app releases via GitHub Releases. There is no TrK0 server to manage, patch, pay for, or keep awake.

## What lives outside the app

Everything else is free, third-party infrastructure used directly by the app or the device OS:

| Item | Purpose |
| --- | --- |
| GitHub repository + Releases | Source, signed APKs, update checks |
| GitHub Actions | Android and iOS cloud builds |
| GitHub Pages (optional) | Static landing or policy pages — not required for the app |
| Third-party APIs | YouTube/InnerTube, JioSaavn, lossless providers, lyrics providers, Odesli/song.link, Wikipedia, and optional integrations (Last.fm, ListenBrainz, Discord, Spotify, Genius, Cast) |

## Archived designs

The earlier Vertex IPv6-only Docker/Caddy/Rooms/add-on hosting design is intentionally dropped and remains only in git history. There is no domain, Docker Hub account, TLS setup, `server.json`, or IPv6 administration associated with TrK0.

---

`See also`

[README](../README.md) · [Sources](./SOURCES.md) · [Plan](./PLAN.md) · [ADR 0003](./agency/adr/0003-serverless-direct-sources.md)
