# TrK0 — Accounts, keys and tokens checklist

Most of TrK0 works with no keys at all. The items below are optional integrations or build/release prerequisites. **Never commit secrets.** App-side user keys are entered in app settings and stored in encrypted storage. CI keys live in GitHub Actions secrets.

## Core — no key required

| Service | Method | Notes |
|---|---|---|
| YouTube Music | InnerTube (unofficial web/mobile API + account sign-in) | No official public streaming API key exists |
| 320 kbps | Direct JioSaavn public web API from `crates/trk0-sources` | No key, no server |
| Lossless | Direct public providers (Qobuz-DL, LastBabe, Monochrome, Deezer bridge, Eljohnzc, Instable) | No key; races providers directly from the device |
| Lyrics | LRCLIB, BetterLyrics, KuGou, Paxsenix, YouLyPlus, SimpMusic, Unison | Some providers may optionally use tokens/cookies |
| Share links | Odesli / song.link | Free |
| Music DNA fallback | Wikipedia API | Free |
| Music recognition (iOS) | ShazamKit | Native framework |
| TrK0 Link | mDNS + local HTTP/WebSocket | No server |
| Updates | GitHub Releases API | Free |

## Accounts / keys to collect later

| Service | What is needed | Used for | Needed by | Status |
|---|---|---|---|---|
| GitHub | Account + repository (public for AGPL + free macOS CI) | Source, Releases, Actions | M0 (local git works first) | ☐ user to confirm |
| Android device | Phone with USB debugging (already available) | Baseline install + QA | M0 | ☐ connect when building |
| Genius | API client token (developer account) | Music DNA | M4 | ☐ |
| Last.fm | API key + shared secret + user auth | Scrobbling | M5 | ☐ |
| ListenBrainz | User token | Scrobbling | M5 | ☐ |
| Discord | Application ID | Rich Presence | M5 | ☐ |
| Spotify Developer | Client ID + secret + redirect URI | Playlist import | M5 | ☐ |
| Google Cast | Cast app ID + registered device | Chromecast | M5 | ☐ |
| AI translation provider | User-supplied OpenAI-compatible key (paid, runtime setting) | AI lyrics translation | M4/M6 | ☐ optional feature, runtime key |
| Firebase | `google-services.json` + `GoogleService-Info.plist` | Optional analytics/crash reporting | Optional | ☐ |
| Apple ID | Free Apple ID (personal team, 7-day device builds) | Device testing | M7 | ☐ not yet created |
| Apple Developer Program | $99/year membership | TestFlight, push, CarPlay entitlement | M7 | ☐ |
| Signing key (Android) | Upload/signing keystore generated locally, backed up offline | Signed APK releases | M8 | ☐ generate at M8 |

## Explicitly NOT needed

- No Vertex box, VPS, domain, DNS, TLS certificate, Docker Hub account, or bandwidth allowance.
- No `QOBUZ_ID_SECRET` deployment secret (any ID signing is internal to the app).
- No Google Cloud / Oracle / Firebase Blaze / Play Store / App Store console (App Store omitted by AGPL decision).
- No official YouTube Data API key (it does not provide streaming).

## Secret handling rules

- Never commit `.env`, API keys, keystores, tokens, or certificates.
- GitHub Actions secrets hold the Android signing keystore and any CI-only values.
- Runtime user keys (AI translation, scrobbling tokens) go in the app's encrypted storage, never in logs, crashes, or backups in plaintext.
- Before creating a release, grep the tree for accidentally committed secrets and review CI logs for leakage.
