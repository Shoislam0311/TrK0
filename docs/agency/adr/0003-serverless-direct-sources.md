# ADR 0003 — Serverless only: built-in direct sources, no Rooms

- **Status:** Accepted (supersedes earlier Vertex-hosted relay/extension plan and the LAN-only Rooms discussion)
- **Date:** 2026-12-21

## Context

The original plan hosted a Rooms WebSocket relay and two add-on servers (320 kbps and lossless) on a single IPv6-only Vertex box. Later review showed that:

- The 320 kbps helper is a thin wrapper over JioSaavn's public web API (no secret).
- The lossless helper is a client-side racing resolver over six public providers (no private server secret).
- The only server-like piece (parallel range relay for throttled lossless hosts) can run inside the app on localhost.
- Hosting introduced avoidable operational cost: IPv6-only reachability, Docker/registry quirks, bandwidth caps, TLS/domain setup, and admin access problems.
- The user decided to remove TrK0 Rooms entirely and to use built-in direct sources only.

## Decision

1. **No TrK0-operated servers of any kind.** No relay, VPS, domain, Docker Hub, Caddy, or extension hosting. The Vertex box is not used.
2. **320 kbps** is implemented in `crates/trk0-sources` as a direct JioSaavn client.
3. **Lossless** is implemented in `crates/trk0-sources` as direct multi-provider resolvers with racing and circuit breakers.
4. **On-device loopback relay** (bound to `127.0.0.1`, ephemeral port, per-session token) handles throttled lossless hosts; it is not reachable from the network.
5. **No TrK0 Rooms / group listening.** The feature is removed from the product, not deferred.
6. **No custom add-on server URLs** in the UI. Sources settings only control built-in sources, quality preference, provider priority, and health.
7. Third-party services (YouTube InnerTube, JioSaavn, lossless providers, lyrics providers, etc.) remain external dependencies used directly by the app.

## Consequences

- Zero hosting cost and no server operations or IPv6 constraints.
- Provider changes require an app update instead of a server deploy; provider racing/fallback mitigates outages.
- Loopback relay battery/memory/background behavior must be tested on both platforms.
- Feature parity excludes Rooms and hosted add-on servers; every other feature ships in v1.0.
