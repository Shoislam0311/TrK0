# Built-in direct sources

> TrK0 has **no extension servers**. The JioSaavn 320 kbps resolver and Audius client are re-implemented in `crates/trk0-sources` and run inside the app on Android and iOS.

The JioSaavn reference snapshot lives in `reference/echo-saavn-320/` (MIT); the historical lossless snapshot stays in `reference/echo-lossless/` (not compiled). Licenses are preserved in [NOTICE](../NOTICE) and [ATTRIBUTIONS.md](../ATTRIBUTIONS.md).

## 320 kbps source (JioSaavn)

**Reference:** `reference/echo-saavn-320/` (`src/common/helpers/fetch.helper.ts`, `src/modules/song/...`).

| Fact | Detail |
| --- | --- |
| Base endpoint | `https://www.jiosaavn.com/api.php` |
| Common query params | `__call=<endpoint>`, `_format=json`, `_marker=0`, `api_version=4`, `ctx=web6dot0` |
| User-Agent | Rotates per request from a built-in desktop-browser list (upstream constants) |
| Authentication | No API key, no account, no secret |
| Quality tiers | `downloadUrl` chain (`_12` = 320 kbps, `_96` = 160 kbps, `_48` = 96 kbps, `_24` = 48 kbps); TrK0 selects the highest available tier up to 320 kbps AAC |

**Rust design (`crates/trk0-sources/src/saavn/`):**

1. Search by title + artist (+ duration match scoring) using JioSaavn's search endpoint.
2. Fetch song details/links for the best-matching song ID.
3. Pick the highest-bitrate URL available and return a `ResolvedSource { url, codec, bitrate_kbps, provider: "jiosaavn", ... }`.
4. Cache track-to-match and resolved URL (with expiry) in local storage.
5. The native player fetches audio directly from JioSaavn's CDN — no proxy, no server.

**Failure behavior:** fall back to the next match, then to normal YouTube Music playback; surface source status in the Sources settings panel.

## Audius (public catalog)

| Fact | Detail |
| --- | --- |
| Base endpoint | `https://api.audius.co/v1` |
| Search | `GET /tracks/search?query=...&app_name=TrK0&limit=10` |
| Stream | `GET /tracks/<id>/stream?app_name=TrK0` (302 to a signed creator-node MP3) |
| Authentication | None — public discovery API, no account or token |
| Matching | Title/artist/duration score; non-streamable and bad-id rows are dropped |

Audius covers independent, electronic and remix-heavy catalogs that JioSaavn does not carry. Its `/stream` endpoint is stable and redirects per request, so the returned URL is safe to cache for the short TTL.

## Stream resolution order

1. **JioSaavn** (`prefer_320` controls the 320-tier cap) — licensed label catalog, `audio/mp4`.
2. **Audius** — public catalog, `audio/mpeg`.
3. **YouTube Music InnerTube** — `VISIONOS` then `ANDROID_VR` anonymous player clients with a homepage `visitorData`; direct URLs are preferred, and `prefer_mp4` picks AAC for downloads.

Source cache key is versioned (`source:v3:`) so stale results from older resolver versions are never reused.

## Failure behavior

- JioSaavn / Audius `NotFound` falls through to the next source.
- InnerTube `LOGIN_REQUIRED` from flagged/datacenter IPs falls back to the direct sources; on a normal mobile network InnerTube resolves the rest of the catalog.
- `sourceHealth()` reports `jiosaavn` (`320kbps`) and `audius` (`public`).

---

`See also`

[README](../README.md) · [Hosting](./HOSTING.md) · [Plan](./PLAN.md) · [API keys](./API_KEYS.md) · [ADR 0003](./agency/adr/0003-serverless-direct-sources.md)
