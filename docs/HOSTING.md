# TrK0 — Hosting Specification (v2.0 — Serverless)

> **Status:** No hosting required · **Date:** 2026-12-21
> **Decision:** TrK0 ships with **no TrK0-operated server of any kind**. The Vertex Proxmox KVM box is **not needed**.

---

## 1. Summary

| Topic | Decision |
|---|---|
| Servers / VPS / relay | **None** |
| Rooms relay | **Removed** — no group listening feature |
| 320 kbps add-on server | **Not used** — built directly into the app (`trk0-sources` in Rust) |
| Lossless add-on server | **Not used** — built directly into the app (`trk0-sources` in Rust) |
| Domain / DNS / TLS / Caddy | Not required for TrK0 |
| Docker / Docker Hub / container images | Not required for TrK0 |
| Vertex box (2 vCores / 4 GB / 50 GB / IPv6-only) | **Unused** — no dependency |
| Bandwidth / monthly traffic | **Zero TrK0 bandwidth** — audio goes directly between the phone and the audio source |
| `QOBUZ_ID_SECRET` deployment secret | Not needed — ID signing (if used) is internal to the app |
| Static/CI infrastructure | GitHub repo, Releases, optional Pages, Actions (free); cloud macOS CI for iOS builds |

---

## 2. How audio is fetched without a server

### 320 kbps
- `crates/trk0-sources` calls JioSaavn's public web API directly from the device (no key, no server), resolves the highest available AAC link (up to 320 kbps), and the native player fetches audio straight from JioSaavn's CDN.

### Lossless
- `crates/trk0-sources` ports the six public providers from Echo's lossless add-on (Qobuz-DL, LastBabe, Monochrome, Deezer, Eljohnzc, Instable) into Rust and races them directly from the device.
- For hosts that throttle a single connection (e.g. `tracks.monochrome.st`), the app runs a **loopback-only HTTP relay on the phone** (`127.0.0.1`, random port, app-process only) that downloads parallel Range chunks and feeds the native player in order. It is unreachable from the network and is not an internet relay.

### No server fallback
- If a direct provider is unreachable (endpoint change, rate limit, IPv4-only provider on an IPv6-only network), the source engine races/falls back across the other providers and built-in YouTube Music streaming. Fixes ship as app updates via GitHub Releases.
- There is no TrK0 server to manage, patch, expose, pay for, or keep awake.

---

## 3. What still lives outside the app (all free, third-party)

| Item | Purpose | Notes |
|---|---|---|
| GitHub repository + Releases | Source, signed APK, iOS build artifacts, app self-update checks | Public repo (AGPL-3.0) |
| GitHub Actions | Android build + cloud macOS CI for iOS Simulator builds | macOS runners included for public repos |
| GitHub Pages (optional) | Landing page, privacy/disclaimer docs | Static only; not required for the app to work |
| Third-party APIs | YouTube InnerTube, JioSaavn, lossless providers, lyrics providers, Odesli, Wikipedia, optional Last.fm/ListenBrainz/Discord/Spotify/Genius/Cast | Used directly by the app (or by native OS frameworks); optional integrations require user-supplied keys |

---

## 4. Old hosting plan — archived in git history only

The earlier Vertex IPv6-only Docker/Caddy/Rooms/extension hosting design is intentionally dropped. It is no longer part of the architecture, milestones, M0 tasks, or release gates. No domain, Docker Hub account, TLS setup, `server.json`, or IPv6 administration is needed.

---

*Last updated: 2026-12-21. Supersedes the Vertex hosting draft (v1.1) and the Oracle/GCP draft (v1.0).*
