# M3–M6 one-day team execution plan

**Goal:** finish the remaining M3 work and all of M4, M5, and M6 on `feat/m3-m6-parity` in one focused day using parallel sub-agents, lead them as team lead, verify with VPS typecheck + Rust tests + CI, merge to `main`, then ship **`v1.0.0`** directly (no intermediate versions between `v0.2.0` and `v1.0.0`).

**Model rule:** every sub-agent runs on the lead's own model (`opencode/deepseek-v4.1-flash-free`).

**Non-goals / removed:** AI lyrics translation (removed from scope), TrK0 Rooms, hosted add-on servers/custom add-on URLs. iOS parity (M7) stays deferred; v1.0.0 is Android-first unless scope changes.

---

## Roles

| Role | Sub-agent type | Responsibility |
| --- | --- | --- |
| **Lead** | main thread (me) | Freeze contracts, split lanes, integrate, resolve conflicts, final verification, merge, tag `v1.0.0`, release. |
| **Instructor** | `plan` (read-only) | Turns each brief into a concrete checklist, verifies acceptance criteria and Definition of Done per lane before handoff, keeps the parity matrix updated with evidence. |
| **Rust Core & Sources Engineer** | `general` | M6: `trk0-sources` (JioSaavn 320 + DES, 6 lossless providers, racing/breaker/cache, loopback relay), `trk0-core` engine integration, UniFFI exports, Rust unit tests. Owns `crates/**`. |
| **Player & Lyrics Engineer** | `general` | M3 leftovers: built-in lyrics providers (LRCLIB + lyrics.ovh seeded), gapless/crossfade/speed/skip-silence gaps that can be closed in RN, sleep timer/queue audit. Owns `apps/mobile/src/modules/lyric/**`, player modules. |
| **Discovery & Library Engineer** | `general` | M4: Online Discover (Explore/Charts/Moods & Genres/Podcasts), TrK0 Flow autoplay wiring, blocked artists, CSV backup, Spotify import (paste track list → online search → playlist), Rewind share card. Owns `apps/mobile/src/modules/online/**`, `src/data/online/**`, discovery routes. |
| **Integrations Engineer** | `general` | M5: ListenBrainz + Last.fm scrobbling with offline outbox, Odesli/song.link sharing, source-status surfacing hooks, ringtone/Cast stubs where full native work is out of scope. Owns `src/data/scrobble/**`, new integration screens, new DB migration. |
| **Bridge & Sources UI Engineer** | `general` | New UniFFI methods wired through `Trk0CoreModule.kt` + `Trk0CoreModule.ts`; preference toggles (`prefer320`, `preferLossless`); playback resolution path in `replayGain/core/apply.ts`; Sources settings screen with provider health; Android cleartext-localhost config for the relay. Owns `apps/mobile/modules/trk0-core/**`, `src/stores/Preference/**`, `src/modules/online/screens/Sources*`, `src/modules/audio/replayGain/core/apply.ts`, `android/app/src/main/AndroidManifest.xml` + `res/xml/network_security_config.xml`. |
| **QA & Security Reviewer** | `test-writer`, `code-reviewer`, `security-auditor` | Adds missing tests, runs `cargo test --workspace` + `pnpm typecheck` on the VPS, reviews diffs, audits relay/URL/provider handling and secrets. Owns test files only. |
| **Docs & Release Manager** | `docs-writer` | README/CHANGELOG/PLAN/BUILD/parity-matrix updates with evidence; bump to `v1.0.0`; prepare release commands for the lead. |

---

## Frozen contracts (freeze in first 30 minutes)

### Rust ↔ UniFFI (Lane A + Lane E)

```text
Engine.resolve_best_stream(track_id, title, artist, duration_ms: Option<i64>,
                           prefer_lossless: bool, prefer_320: bool) -> StreamInfo
Engine.source_health() -> Vec<SourceHealth>
Engine.related_tracks(video_id, limit: Option<u32>) -> Vec<Track>   // M4 Flow autoplay
```

```text
SourceHealth { name: String, kind: String ("320kbps" | "lossless"),
               available: bool, failures: i64, last_error: Option<String> }
```

- `resolve_best_stream` order: lossless race → JioSaavn 320 → InnerTube fallback.
- `StreamInfo.source` values: `lossless:monochrome`, `lossless:qobuzdl`, `lossless:lastbabe`, `lossless:instable`, `lossless:deezer`, `lossless:eljohnzc`, `jiosaavn`, `innertube:VISIONOS` / `innertube:ANDROID_VR`.
- Relay URLs use `http://127.0.0.1:<port>/<token>/<base64url(target)>`; token checked on every request.
- JioSaavn tier mapping (trust reference code, not the stale docs table): `_12`=12, `_48`=48, `_96`=96, `_160`=160, `_320`=320 kbps (320 only when `more_info["320kbps"] == "true"`).

### DB migrations (single writer per number)

| Migration | Owner | Contents |
| --- | --- | --- |
| `0022_scrobbles.sql` | Integrations Engineer | `scrobble_outbox` (id, service, payload, attempts, created_at), `scrobble_settings` if stored in DB |
| `0023_blocked_artists.sql` | Discovery Engineer | `blocked_artists` (id, name, created_at) |

### Routes / settings (single writer per file)

- Lead edits `apps/mobile/src/navigation/routes.tsx` and `apps/mobile/src/navigation/screens/settings/View.tsx` after lanes land (to avoid collisions), using each lane's exported screen component.
- Translation keys: lanes add keys only to their own namespace section of the locale files; lead resolves conflicts.

### File ownership

| Lane | Writes |
| --- | --- |
| A Rust | `crates/**`, `scripts/**` (only if needed) |
| B Player/Lyrics | `apps/mobile/src/modules/lyric/**`, `apps/mobile/src/modules/audio/**`, playback store files |
| C Discovery | `apps/mobile/src/modules/online/**` (except `Sources*`), `apps/mobile/src/data/online/**`, `apps/mobile/src/modules/discovery/**` (new) |
| D Integrations | `apps/mobile/src/data/scrobble/**` (new), `apps/mobile/src/modules/integrations/**` (new), `apps/mobile/src/db/drizzle/0022_scrobbles.sql` + `0023_blocked_artists.sql` (C writes 0023, D writes 0022) |
| E Bridge/UI | `apps/mobile/modules/trk0-core/**`, `apps/mobile/src/stores/Preference/**`, `apps/mobile/src/modules/audio/replayGain/core/apply.ts`, `apps/mobile/android/app/src/main/AndroidManifest.xml`, `apps/mobile/android/app/src/main/res/xml/network_security_config.xml`, `apps/mobile/src/modules/online/screens/Sources*` |
| F QA | test files only; reports to lead |
| G Docs | `README.md`, `CHANGELOG.md`, `docs/**` |

---

## One-day schedule (parallel waves)

| Time | Wave | Work |
| --- | --- | --- |
| 0:00–0:30 | Setup | Lead freezes contracts + creates worktrees/branches; Instructor writes lane briefs with acceptance checks; push `feat/m3-m6-parity`. |
| 0:30–4:00 | Wave 1 (parallel) | A: Rust sources + relay + engine + UniFFI + tests. B: lyrics provider defaults + player gaps. C: discovery screens + Flow + blocked artists + import/backup. D: scrobbling outbox + share + integrations. E: bridge + preferences + Sources screen skeleton + localhost cleartext config. |
| 4:00–4:30 | Gate 1 | Lead merges contract surfaces; Instructor confirms each lane's unit tests/typecheck evidence; VPS: `cargo test --workspace` + `pnpm typecheck`. |
| 4:30–7:00 | Wave 2 | Finish cross-lane integration (E wires A's new bindings into apply.ts; C wires Flow to `related_tracks`; D hooks scrobble outbox into playback events; B/D add routes via lead), fix typecheck/tests. |
| 7:00–8:00 | Gate 2 | QA + security review; Instructor checks parity matrix evidence; fix findings. |
| 8:00–9:00 | Release prep | Docs update; version bump `1.0.0` (`app.config.ts`, `build.gradle`, `package.json`, `Config.ts`); push branch, run CI, fix failures. |
| 9:00–9:30 | Ship | Merge to `main`, tag `v1.0.0`, release workflow builds signed APKs + publishes GitHub Release (consent-gated); verify assets. |
| 9:30–10:00 | Close | Device QA if phone is connected; update parity/release notes; retro. |

---

## Definition of Done per lane

- `cargo test --workspace` green (Rust lanes) and `pnpm typecheck` green on VPS (app lanes).
- No secrets committed; provider URLs are compile-time HTTPS constants; relay binds `127.0.0.1` only.
- Rust code has fixture/unit tests for parsers, decryption, breaker/racing, relay ranges/token.
- Parity matrix rows updated with file paths/tests; only claim done with evidence.
- Lead/code-reviewer signs off each lane before merge.

## Known risks

- **Release workflow dry-run** was at `Build release APK`; if it fails, fix `.github/workflows/release.yml` before tagging `v0.2.0`.
- **No Android phone connected**: on-device QA (relay playback, ExoPlayer cleartext localhost, downloads) stays pending and must be flagged, not assumed.
- **Provider drift**: lossless endpoints may be rate-limited/down; racing + circuit breaker ensures graceful fallback to JioSaavn/InnerTube and health panel shows state.
- **Cloud build latency**: Android CI runs take ~30–50 min; start CI as soon as the branch compiles and fix forward.
