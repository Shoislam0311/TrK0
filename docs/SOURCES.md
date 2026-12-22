# Built-in direct sources

> TrK0 has **no extension servers**. The logic from Echo Music's 320 kbps and lossless helper services is re-implemented in `crates/trk0-sources` and runs inside the app on Android and iOS.

Reference snapshots live in `reference/echo-saavn-320/` (MIT) and `reference/echo-lossless/` (GPL-3.0); their licenses and notices are preserved in [NOTICE](../NOTICE) and [ATTRIBUTIONS.md](../ATTRIBUTIONS.md).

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

## Lossless source (six public providers)

**Reference:** `reference/echo-lossless/` — `src/providers/{qobuzdl,lastbabe,monochrome,remote-addon,instable,racing,breaker}.ts`, `src/relay.ts`, `src/config.ts`.

| Provider key | Base URL (upstream config) | Search / stream contract | Notes |
| --- | --- | --- | --- |
| `qobuzdl` | `https://qobuz-dll.foreyou.workers.dev` | `/api/get-music?q=...&offset=0`; `/api/download-music?track_id=...&quality=27` (FLAC) or `5` | JSON; returns direct URL |
| `lastbabe` | `https://lastbabe.velixir.run` | `/search?q=...`; `/stream/<id>?quality=...` | SHA-256 proof-of-work challenge/mint flow; returns a signed descriptor (`manifest: "v1"`, encrypted flag) rather than a bare URL |
| `monochrome` | `https://tracks.monochrome.st` | `/search/tracks?q=...&limit=10`; stream URL `/track/<id>` | Stream host throttles single connections (~0.9 Mbps), below hi-res bitrate → uses the parallel range relay |
| `deezer` | `https://dzr.tabs-vs-spaces.wtf` | Remote add-on protocol (`RemoteAddonProvider`) | |
| `eljohnzc` | `https://eljohnzc-addon.de.deplexo.com/4433c7caff7fd070309e` | Remote add-on protocol | |
| `instable` | `https://instable.arcod.xyz` | `/api/search?q=...`; `/api/player/stream/<id>?quality=...` | JSON; returns URL + format/quality |

**Key facts from the reference:**

- **Racing:** provider queries run in parallel; the first usable result wins.
- **Circuit breakers:** per-source thresholds, cooldowns, and retry limits; Monochrome uses a short cooldown.
- **Signing:** upstream server IDs were signed with `QOBUZ_ID_SECRET`. TrK0 needs no server secret; it generates and keeps a random per-install key inside the Rust engine if ID signing is required.
- **Relay selection:** upstream's `STREAM_PROXY_HOSTS` decided which hosts used `/play`. In TrK0, the equivalent is the set of hosts that use the **on-device loopback relay** (default: hosts known to throttle, such as `tracks.monochrome.st`).
- **Parallel range download:** up to 6 concurrent range requests, bounded subrequest count, ordered streaming output, cache TTL semantics kept in memory only.

**Rust design (`crates/trk0-sources/src/lossless/`):**

- One module per provider implementing a shared `LosslessProvider` trait (`search`, `resolve`, `capabilities`).
- `RacingResolver`: parallel search/resolve, health-weighted ordering, circuit breakers, and per-provider timeouts (reference defaults: 6 s request timeout, 1 upstream retry, 300 s cache TTL).
- `ResolvedSource` may be a direct URL or a `LoopbackRelay` descriptor.

## On-device loopback relay

For throttled hosts, the app starts a local HTTP server inside the app process. It is not an internet server.

- Binds **`127.0.0.1`** on an ephemeral port (`TcpListener::bind("127.0.0.1:0")`) — never `0.0.0.0` or `[::]`.
- Requires a random per-session bearer token in the path (or header) so other local apps cannot use it.
- Serves byte ranges to the native player (`Range: bytes=...`); internally fetches the upstream file using parallel range requests (default 6), reorders chunks, and applies backpressure so memory stays bounded.
- Stops fetching on pause, seek, or cancel; shuts down when playback ends or the app is backgrounded without an active player session.
- Sends no data anywhere except the chosen public provider.
- Must be verified under the Android foreground playback service and iOS background audio mode (M6 exit criteria).

## Settings surface

The Sources settings screen replaces a hosted add-on manager:

- Toggles for the **320 kbps source** and the **Lossless source**.
- Quality preference: Automatic / Best available / Data saver.
- Per-provider enable/disable and priority, with live health state (healthy / cooldown / unavailable) and last error.
- No custom add-on server URLs, no `server.json`, no hosted manifests.

## Security and privacy checklist

- [ ] All provider URLs are compile-time HTTPS constants; no user-supplied URL fetching.
- [ ] Response sizes and timeouts are bounded; JSON parsing is strict; HTML error pages are never treated as data.
- [ ] Circuit breakers prevent hammering dead providers; logs never include tokens or full stream URLs.
- [ ] Loopback relay binds `127.0.0.1` only, is token-authenticated, uses an ephemeral port, and closes with playback.
- [ ] Attribution to MIT (320 kbps) and GPL-3.0 (lossless) references is retained in `NOTICE`, `ATTRIBUTIONS.md`, and in-app credits.
- [ ] IPv4-only providers degrade gracefully because the other providers race in parallel.

## Test plan (M6)

1. Rust unit tests with recorded fixtures for each provider's parse and normalize logic.
2. Opt-in integration tests against live providers (not CI-blocking), measuring search hit rate and time-to-first-byte.
3. Loopback relay tests: range ordering, cancellation, bounded memory, token rejection.
4. Device E2E: resolve and play 320 kbps and lossless on an Android phone and the iOS Simulator for a set of known tracks; verify fallback to YouTube Music when a provider is disabled or failing.
5. Battery and memory benchmark during relay playback versus direct playback.

---

`See also`

[README](../README.md) · [Hosting](./HOSTING.md) · [Plan](./PLAN.md) · [API keys](./API_KEYS.md) · [ADR 0003](./agency/adr/0003-serverless-direct-sources.md)
