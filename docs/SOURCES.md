# Built-in direct sources

> TrK0 has **no extension servers**. Audio is resolved on-device by three built-in catalogs in `crates/trk0-sources`: **JioSaavn** (licensed, up to 320 kbps), **Audius** (public catalog) and **SoundCloud** (public catalog, HLS/AAC). YouTube Music (InnerTube) is used for **browsing and metadata only** — it never resolves audio.

The JioSaavn reference snapshot lives in `reference/echo-saavn-320/` (MIT); the historical lossless snapshot stays in `reference/echo-lossless/` (not compiled). Licenses are preserved in [NOTICE](../NOTICE) and [ATTRIBUTIONS.md](../ATTRIBUTIONS.md).

## JioSaavn (up to 320 kbps)

**Reference:** `reference/echo-saavn-320/` (`src/common/helpers/fetch.helper.ts`, `src/modules/song/...`).

| Fact | Detail |
| --- | --- |
| Base endpoint | `https://www.jiosaavn.com/api.php` |
| Common query params | `__call=<endpoint>`, `_format=json`, `_marker=0`, `api_version=4`, `ctx=web6dot0` |
| Authentication | No API key, no account, no secret |
| Quality tiers | `_12` / `_48` / `_96` / `_160` / `_320` variants of the decrypted media URL; TrK0 picks the highest tier the track offers, gated by the "Prefer 320kbps" setting |
| Media URL | DES-ECB decrypted with the shared upstream key (`38346591`) |

**Resolution (`resolve_best_stream`)** tries, in order:

1. **Exact id** (`song.getDetails` for 8-char JioSaavn song ids).
2. **Search** by `title + artist` with metadata scoring; cover/karaoke/remix/instrumental variant markers that are not in the requested title are rejected.
3. **Artist catalog** (`resolve_by_metadata` fallback): `search.getArtistResults` → `artist.getArtistPageDetails` → top songs, the artist's `Let's Play` playlist, then albums/singles. This is what finds the real recording for global catalog music, where JioSaavn's public search returns mostly covers/instrumentals.
4. **Audius** (next section).

The returned URL points directly at JioSaavn's CDN (`audio/mp4`). No proxy, no server.

## Audius (public catalog)

| Fact | Detail |
| --- | --- |
| Base endpoint | `https://api.audius.co/v1` |
| Search | `GET /tracks/search?query=...&app_name=TrK0&limit=10` |
| Stream | `GET /tracks/<id>/stream?app_name=TrK0` (302 to a signed creator-node MP3) |
| Authentication | None — public discovery API, no account or token |
| Matching | Title/artist/duration score; non-streamable, `policy: SNIP` previews, and bad-id rows are dropped |
| Exact id | `GET /tracks/<id>?app_name=TrK0` for 4–7 char Audius ids |

Audius covers independent, electronic and remix-heavy catalogs that JioSaavn does not carry.

## SoundCloud (public catalog)

| Fact | Detail |
| --- | --- |
| Base endpoint | `https://api-v2.soundcloud.com` |
| Auth | Public web `client_id` read from the SoundCloud page runtime config (`__NEXT_DATA__` → `runtimeConfig.clientId`), cached 12 h and refreshed on 401/403; legacy JS-bundle scrape kept as fallback |
| Search | `GET /tracks?q=...&client_id=...` with metadata scoring (`MIN_SCORE = 25`); variant titles, blocked/snipped/unstreamable tracks are rejected |
| Stream | Progressive transcoding preferred; HLS (fMP4/AAC ~160 kbps) resolved to media playlist segments |
| Downloads | HLS segments are assembled in Rust (`init.mp4` + `*.m4s` → `.m4a`) |
| Exact id | Numeric SoundCloud track id tried before JioSaavn/Audius id predicates because id shapes overlap |

SoundCloud covers independent/Pakistani/regional catalog music missing from JioSaavn and Audius (for example `Tere Pyar Main` by Kaavish when the YouTube id is not in either catalog).

## Stream resolution order

1. Exact SoundCloud id (numeric) → exact JioSaavn id → exact Audius id.
2. JioSaavn metadata search → JioSaavn artist catalog.
3. Audius metadata search.
4. SoundCloud metadata search (and SoundCloud radio top-up for recommendations).

Source cache key is versioned (`source:v4:<mode>:<format>:<lang>:<region>:<trackId>:<fingerprint>`), where the fingerprint hashes title, artist and duration so a match resolved from missing or stale metadata is never reused for the same video. `invalidateStreamCache(trackId)` deletes the cached stream row and every `source:%:<trackId>%` KV entry so a retry resolves fresh.

## Recommended queue (`related_tracks`)

Every recommended track comes from a catalog that can actually stream, and resolves by id on the next request. The engine caches the list under `related:v3:<lang>:<region>:<trackId>:<title>:<artist>:<limit>` for 10 minutes.

**JioSaavn** (`saavn::related_tracks`) builds a radio from the seed:

1. Resolve the seed (id, search, or artist catalog) and its artist profile (top songs, `Let's Play` playlist, albums/singles, similar artists).
2. **Familiar** pool: album mates (weight 70), then same artist's top songs and `Let's Play` playlist (weight 60).
3. **Discovery** pool: top songs / `Let's Play` playlist of up to two similar artists (weight 45), album recommendations (`reco.getAlbumReco`, weight 30), and the seed language's trending chart (`content.getTrending`, weight 18 — only when the seed already matched in the catalog).
4. Candidates are filtered: no karaoke/instrumental/cover/remix/slowed/nightcore/music-box variants, no instrumental-language rows, no tracks tagged with a different language than the seed, durations 20 s–20 min, no duplicate ids or title keys.
5. Selection alternates familiar and discovery (familiar first), interleaves artists within each pool, and never puts the same artist three times in a row.

**Audius** (`audius::related_tracks`) follows Audius' own radio graph: the seed's `/related` tracks, more tracks from the seed's artist, then tracks from related artists (`/users/<id>/related`). If the seed is not an Audius id it falls back to a same-artist search. Snipped previews and duplicate titles are dropped, and artists rotate.

Audius runs first when the seed is an Audius id, otherwise JioSaavn runs first and Audius is the fallback when JioSaavn returned nothing. In the app, **Start Radio** (track sheet) replaces the queue with the seed plus recommendations, and **TrK0 Flow** (on by default) extends the queue before it runs out and when it ends.

## Failure behavior

- JioSaavn / Audius / SoundCloud `NotFound` falls through to the next source; if nothing matches, `resolve_best_stream` returns `NotFound` with provider errors.
- `sourceHealth()` reports `jiosaavn` (`320kbps`), `audius` (`public`) and `soundcloud` (`public`).
- InnerTube `LOGIN_REQUIRED` no longer affects playback because InnerTube audio resolution was removed.
- The app auto-skips online tracks whose stream resolution fails (bounded to 5 distinct failures per run) so queue/Flow don't dead-stop; local files are never auto-skipped.

---

`See also`

[README](../README.md) · [Hosting](./HOSTING.md) · [Plan](./PLAN.md) · [API keys](./API_KEYS.md) · [ADR 0003](./agency/adr/0003-serverless-direct-sources.md)
