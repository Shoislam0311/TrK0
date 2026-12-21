# TrK0 — Built-in direct sources (porting map)

TrK0 has **no extension servers**. The logic from Echo's 320 kbps and lossless helper services is re-implemented in `crates/trk0-sources` and runs inside the app on Android and iOS. Reference snapshots live in `reference/echo-saavn-320/` (MIT) and `reference/echo-lossless/` (GPL-3.0); their licenses and notices are preserved.

## 1. 320 kbps source (JioSaavn)

**Reference:** `reference/echo-saavn-320/` (`src/common/helpers/fetch.helper.ts`, `src/modules/song/...`).

**Key facts from the reference:**
- Base endpoint: `https://www.jiosaavn.com/api.php`
- Common query params: `__call=<endpoint>`, `_format=json`, `_marker=0`, `api_version=4`, `ctx=web6dot0`
- Desktop-browser `User-Agent` rotates per request from a built-in list in the upstream constants
- No API key, no account, no secret
- Song results expose a `downloadUrl` chain with quality tiers (e.g. `_12` = 320 kbps, `_96` = 160 kbps, `_48` = 96 kbps, `_24` = 48 kbps); TrK0 selects the highest available tier (up to 320 kbps AAC)

**Rust design (`crates/trk0-sources/src/saavn/`):**
1. Search by title + artist (+ duration match scoring) using JioSaavn's search endpoint.
2. Fetch song details/links for the best-matching song ID.
3. Pick the highest-bitrate URL available; return a `ResolvedSource { url, codec, bitrate_kbps, provider: "jiosaavn", ... }`.
4. Cache track→match and resolved URL (with expiry) in SQLite.
5. Audio is fetched by the native player directly from JioSaavn's CDN. No proxy, no server.

**Failure behavior:** fall back to the next match, then to normal YouTube Music playback; show source status in the Sources settings panel.

## 2. Lossless source (six public providers)

**Reference:** `reference/echo-lossless/` — `src/providers/{qobuzdl,lastbabe,monochrome,remote-addon,instable,racing,breaker}.ts`, `src/relay.ts`, `src/config.ts`.

| Provider key | Base URL (from upstream config) | Search / stream contract | Notes |
|---|---|---|---|
| `qobuzdl` | `https://qobuz-dll.foreyou.workers.dev` | `/api/get-music?q=...&offset=0`; `/api/download-music?track_id=...&quality=27` (FLAC) or `5` | JSON; returns direct URL |
| `lastbabe` | `https://lastbabe.velixir.run` | `/search?q=...`; `/stream/<id>?quality=...` | Has a SHA-256 proof-of-work challenge/mint flow; returns a signed descriptor (`manifest: "v1"`, encrypted flag) rather than a bare URL |
| `monochrome` | `https://tracks.monochrome.st` | `/search/tracks?q=...&limit=10`; stream URL `/track/<id>` | Stream host throttles single connections (~0.9 Mbps), below hi-res bitrate → needs parallel range relay |
| `deezer` | `https://dzr.tabs-vs-spaces.wtf` | Remote add-on protocol (`RemoteAddonProvider`) | |
| `eljohnzc` | `https://eljohnzc-addon.de.deplexo.com/4433c7caff7fd070309e` | Remote add-on protocol | |
| `instable` | `https://instable.arcod.xyz` | `/api/search?q=...`; `/api/player/stream/<id>?quality=...` | JSON; returns URL + format/quality |

**Key facts from the reference:**
- Provider racing: queries run in parallel; first usable result wins.
- Per-source circuit breaker (thresholds, cooldown; Monochrome uses a short cooldown).
- Signed/opaque IDs in the upstream server are handled internally; **no server-side `QOBUZ_ID_SECRET` deployment secret is needed**. TrK0 keeps a random per-install key inside the Rust engine if ID signing is required.
- `STREAM_PROXY_HOSTS` in the server version decided which hosts to relay through `/play`. In TrK0 this becomes: which hosts use the **on-device loopback relay** (default: hosts known to throttle, e.g. `tracks.monochrome.st`).
- Parallel relay: up to 6 concurrent Range requests, bounded subrequest count, ordered streaming output with cache TTL semantics kept in memory only.

**Rust design (`crates/trk0-sources/src/lossless/`):**
- Module per provider implementing a common `LosslessProvider` trait (`search`, `resolve`, `capabilities`).
- `RacingResolver`: parallel search/resolve, health-weighted ordering, circuit breakers, per-provider timeouts (reference defaults: 6 s request timeout, 1 upstream retry, 300 s cache TTL).
- `ResolvedSource` may be either a direct URL or a `LoopbackRelay` descriptor.

## 3. On-device loopback relay (not a server)

For throttled hosts, the app starts a local HTTP server inside the app process:

- Binds `127.0.0.1` on an ephemeral port (`TcpListener::bind("127.0.0.1:0")`), never `0.0.0.0` or `[::]`.
- Requires a random per-session bearer token in the URL path (or header) so other local apps cannot use it.
- Serves byte ranges to the native player (`Range: bytes=...`); internally fetches the upstream file as parallel Range requests (default 6), reorders chunks, and applies backpressure so memory stays bounded.
- Stops fetching on pause/seek/cancel; shuts down when playback ends or the app is backgrounded without an active player session.
- Adds no internet relay and sends no data anywhere except the chosen public provider.
- Must be verified under Android foreground playback service and iOS background audio mode (M6 exit criteria).

## 4. Settings surface (replaces add-on server manager)

- Toggle: **320 kbps source** on/off; **Lossless source** on/off.
- Quality preference: Automatic / Best available / Data saver.
- Provider priority + enable/disable per provider, with live health state (healthy / cooldown / unavailable) and last error.
- No custom add-on server URLs, no `server.json`, no hosted manifests.

## 5. Security and privacy checklist for sources

- All provider URLs are compile-time HTTPS constants; no user-supplied URL fetching.
- Response sizes/timeouts bounded; JSON parsing strict; no HTML error pages treated as data.
- Circuit breakers prevent hammering dead providers; logs never include tokens or full stream URLs.
- Loopback relay binds `127.0.0.1` only, token-authenticated, ephemeral port, closes with playback.
- Attribution to MIT (320 kbps) and GPL-3.0 (lossless) references retained in `NOTICE`, `ATTRIBUTIONS.md`, and in-app credits.
- IPv4-only providers (e.g. LastBabe on IPv6-only networks) degrade gracefully because the other providers race in parallel.

## 6. Test plan (M6)

1. Rust unit tests with recorded fixtures for each provider's parse/normalize logic.
2. Integration tests against live providers (opt-in, not CI-blocking), measuring search hit rate and time-to-first-byte.
3. Loopback relay tests: range ordering, cancellation, bounded memory, token rejection.
4. Device E2E: resolve + play 320 kbps and lossless on Android phone and iOS Simulator for a set of known tracks; verify fallback to YouTube Music when a provider is disabled/failing.
5. Battery/memory benchmark during relay playback versus direct playback.
