# Built-in direct sources

> TrK0 has **no extension servers**. Audio is resolved on-device by three built-in catalogs in `crates/trk0-sources` — **JioSaavn** (licensed, up to 320 kbps), **Audius** (public catalog) and **SoundCloud** (public catalog, HLS/AAC) — and, when the user signs in, by YouTube Music's signed-in InnerTube player. Anonymous YouTube Music (InnerTube) is used for **browsing and metadata** and only tried for streaming as a last resort. No account cookie is bundled in the APK: the session comes from the user's own sign-in on their device.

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

## YouTube Music (signed-in account)

| Fact | Detail |
| --- | --- |
| Sign-in | Echo Music–style on-device flow in **Settings → YouTube Music account** (also offered on the splash/onboarding screen and Online Home): Google sign-in in an allowlisted in-app WebView (`accounts.google.com/ServiceLogin?continue=https%3A%2F%2Fmusic.youtube.com`, masked UA, Google/YouTube hosts kept in-app, others opened externally) or paste the `music.youtube.com` cookie header. `cookie`, `visitorData` and `dataSyncId` are captured from `window.yt.config_` on sign-in; `SAPISID`/`__Secure-3PAPISID` is required. |
| Storage | Cookie header, identifiers and the imported profile (name, handle, local photo file) are stored on-device (`expo-sqlite/kv-store` + app documents); never sent to a TrK0 server and never bundled in the APK. Signing out deletes the cookie/profile/photo, clears the engine cache and wipes WebView cookies/storage/form data. Echo Music–style session lifecycle: WebView login keeps the WebView cookie jar alive and startup/foreground revalidation refreshes rotated WebView cookies (`getWebViewCookies`) before validating; `account/account_menu` `logged_in=0` marks the session expired and clears the stored session/profile/WebView cookies instead of showing a false signed-in state; sign-in rejects an already-expired cookie. |
| Account profile | `POST /youtubei/v1/account/account_menu` (authenticated `WEB_REMIX`) reads `activeAccountHeaderRenderer.accountName`, `channelHandle` and `accountPhoto.thumbnails`. The app downloads the photo to local storage and shows it in Settings and the account screens. |
| Auth headers | `Cookie`, `Authorization: SAPISIDHASH <unix_ts>_<sha1("<ts> <SAPISID> https://music.youtube.com")>`, `X-Goog-Visitor-Id`, `X-Goog-AuthUser: 0`, `X-Origin: https://music.youtube.com`, `X-Goog-Api-Format-Version: 1`. The request `user` object is left empty: sending `onBehalfOfUser` (even with a captured `dataSyncId`) makes `browse`/`search`/`next`/`account_menu` return HTTP 400 `invalid argument`; `dataSyncId` is kept on-device only. |
| Player request | InnerTube `POST /youtubei/v1/player?prettyPrint=false` with `videoId`, `contentCheckOk`, `racyCheckOk`, and `playbackContext.contentPlaybackContext.signatureTimestamp` (read from `youtube.com/watch?v=...` `"STS"` or the player `base.js` `signatureTimestamp` and cached) for clients that need it. |
| Client cascade | `VISIONOS` → `ANDROID_VR 1.65.10` → `TVHTML5` (login) → `ANDROID_VR 1.43.32` → `IPADOS` → `IOS` → `WEB_CREATOR` (login) → `WEB_REMIX` (login). The first client returning a direct HTTPS `adaptiveFormats`/`formats` audio URL wins; `signatureCipher`-only rows are skipped. Clients that do not accept login credentials (`VISIONOS`, `ANDROID_VR`, `IOS`/`IPADOS`) receive the cookie-less anonymous `visitorData`: `VISIONOS` rejects the account-bound id with HTTP 400 `Precondition check failed` but returns complete direct audio URLs with the anonymous one. |
| Format choice | Playback picks the highest-bitrate direct audio; downloads prefer `audio/mp4` (AAC) when offered, otherwise fall back to the best audio format. `StreamInfo.source` is `youtube`, with `expires_in_seconds` from `streamingData.expiresInSeconds` (default 6 h). |
| Lyrics | `POST /youtubei/v1/next` finds the `MUSIC_PAGE_TYPE_TRACK_LYRICS` tab browseId, then `browse` via the `ANDROID_MUSIC 7.21.50` client reads `timedLyricsModel.timedLyricsData` and emits `[mm:ss.cc]line` LRC; plain fallback reads `musicDescriptionShelfRenderer`. Works anonymously too. |
| Personalization | Home (`FEmusic_home`) is fetched with the same signed-in headers, so shelves are personalized. Each home page carries only ~3 shelves, so the engine follows the continuation token (up to four extra pages) to fill 12 shelves, dedupes repeated items and caches the full feed before truncating per request. Home cache key includes the auth state (`home:<lang>:<region>:<auth|anon>`) and signing in/out clears all cached entries. |
| Radio recommendations | `POST /youtubei/v1/next` with `videoId` + `playlistId=RDAMVM<videoId>` returns about 50 `playlistPanelVideoRenderer` rows (seed first, then deduped tracks with title, artist(s), album/year byline, duration and artwork). `related_tracks` puts YouTube Music radio first when the YouTube source is enabled (seed omitted, title-deduped, video-description bylines filtered) and tops up with enabled catalog graphs only when the requested limit is not met — no extra catalog requests after the ~49 radio rows. A forced default source restricts recommendations to that source (YouTube default → YouTube radio only; catalog default → that catalog radio only); cache key `related:v5:<preferred>:…`. |
| Artist pages | Top songs has a `bottomEndpoint` "Show all" playlist (`VL...`) plus every carousel (Albums, Singles & EPs, Videos, Live performances) exposes a `moreContentButton.browseEndpoint` with `browseId` + `params`. `Engine::browse` detects the artist header (`musicImmersiveHeaderRenderer`), fetches those endpoints and their continuation tokens (up to 10 pages / 500 items each, deduped) so albums/singles/videos/all songs are complete instead of the initial 5–10 rows, removes the duplicate "Top songs" shelf, and caches under `browse:v2:`. The app requests up to 500 items and renders full wrapped grids inline. |
| Limits | Some clients (e.g. `TVHTML5`, `WEB_CREATOR`) are only tried when signed in. Age-restricted/paid streams may still require a PoToken/BotGuard attestation (not implemented). Anonymous playback is bot-gated on many networks, so anonymous resolution runs last and failures fall through cleanly. |

## Stream resolution order

Each source can be toggled independently in **Settings → Audio Sources** (YouTube Music, JioSaavn, Audius, SoundCloud; all enabled by default and persisted on-device). Disabled sources are skipped for streams and recommendations; disabling all sources makes resolution return `NotFound("no audio sources enabled")`.

**Default source and per-track switching**: Settings → Audio Sources also has a global default source (`Auto` or one enabled source, `set_preferred_source`). The Audio source sheet (button in the lyrics overlay actions and the track sheet) probes every enabled source for the current track (same availability model as the lyrics source sheet) — unavailable or disabled sources are shown disabled/unclickable — and selecting a source sets a per-track override via `resolve_best_stream_with_source` / `resolve_download_stream_with_source` / `download_best_track_with_source`. Selecting `Auto` removes the override and follows the global default. Stream cache key is `source:v5:<auto|source>:<mode><format>:...`; changing source settings clears the engine cache.

1. **Signed-in YouTube Music** `player` request (when YouTube is enabled and a session is configured; uses the track's YouTube video id directly).
2. Exact SoundCloud id (numeric, when SoundCloud enabled) → exact JioSaavn id (when enabled) → exact Audius id (when enabled).
3. JioSaavn metadata search → JioSaavn artist catalog (when enabled).
4. Audius metadata search (when enabled).
5. SoundCloud metadata search (when enabled).
6. Anonymous YouTube Music `player` request (when YouTube enabled and no session is configured).

Catalog matching tries the full title/artist pair, a parenthetical-stripped title, and each credited artist individually; generic artist words (`music`, `records`, `official`, …) do not count as artist overlap, and a >30 s duration mismatch costs 40 points.

Source cache key is versioned (`source:v4:<mode>:<format>:<lang>:<region>:<trackId>:<fingerprint>`), where the fingerprint hashes title, artist and duration so a match resolved from missing or stale metadata is never reused for the same video. `invalidateStreamCache(trackId)` deletes the cached stream row and every `source:%:<trackId>%` KV entry so a retry resolves fresh. Signing in or out clears the entire cache.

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

- Every provider `NotFound` falls through to the next source; if nothing matches, `resolve_best_stream` returns `NotFound` with provider errors.
- `sourceHealth()` reports `youtube` (`account` when signed in, `optional` otherwise, listed first when signed in), `jiosaavn` (`320kbps`), `audius` (`public`) and `soundcloud` (`public`). Settings toggles show each source's enabled state alongside its health.
- Anonymous InnerTube `LOGIN_REQUIRED` only affects playback when no session is configured; catalog results still play, and signed-in users resolve YouTube Music first.
- The app auto-skips online tracks whose stream resolution fails (bounded to 5 distinct failures per run) so queue/Flow don't dead-stop; local files are never auto-skipped.

---

`See also`

[README](../README.md) · [Hosting](./HOSTING.md) · [Plan](./PLAN.md) · [API keys](./API_KEYS.md) · [ADR 0003](./agency/adr/0003-serverless-direct-sources.md)
