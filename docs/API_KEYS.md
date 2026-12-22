# Accounts, keys & tokens

Most of TrK0 works with no keys at all. Everything below is either an optional integration or a maintainer/release prerequisite. **Never commit secrets.** User-supplied keys are entered in app settings and kept in local app storage; CI secrets live in GitHub Actions secrets.

## Core — no key required

| Service | Method | Notes |
| --- | --- | --- |
| YouTube Music | InnerTube (unofficial web/mobile API + account sign-in) | No official public streaming API key exists |
| 320 kbps | Direct JioSaavn public web API from `crates/trk0-sources` | No key, no server |
| Lossless | Direct public providers (Qobuz-DL, LastBabe, Monochrome, Deezer bridge, Eljohnzc, Instable) | No key; providers race directly on the device |
| Lyrics | LRCLIB, BetterLyrics, KuGou, Paxsenix, YouLyPlus, SimpMusic, Unison | Some providers may optionally use tokens/cookies |
| Share links | Odesli / song.link | Free |
| Music DNA fallback | Wikipedia API | Free |
| Music recognition (iOS) | ShazamKit | Native framework |
| TrK0 Link | mDNS `_trk0._tcp` + local HTTP | No server |
| Updates | GitHub Releases API | Free |

## Optional accounts and keys

| Service | What is needed | Used for | Target milestone |
| --- | --- | --- | --- |
| Genius | API client token (developer account) | Music DNA | M4 |
| Last.fm | API key + shared secret + user auth | Scrobbling | M5 |
| ListenBrainz | User token | Scrobbling | M5 |
| Discord | Application ID | Rich Presence | M5 |
| Spotify Developer | Client ID + secret + redirect URI | Playlist import | M5 |
| Google Cast | Cast app ID + registered device | Chromecast | M5 |
| AI translation provider | User-supplied OpenAI-compatible key (paid, optional runtime setting) | AI lyrics translation | M4 / M6 |
| Firebase (optional) | `google-services.json` + `GoogleService-Info.plist` | Optional analytics/crash reporting | Not enabled by default |
| Apple ID | Free personal team (7-day device builds) | iOS device testing | M7 |
| Apple Developer Program | $99/year membership | TestFlight, push, CarPlay entitlement | M7 |
| Android signing key | Keystore generated at release time, backed up offline | Signed APK releases | M8 |

## Not needed

- No VPS, Vertex box, domain, DNS, TLS certificate, Docker Hub account, or bandwidth allowance.
- No `QOBUZ_ID_SECRET` deployment secret — any ID signing is internal to the app.
- No Google Cloud / Oracle / Firebase Blaze / Play Store / App Store console (stores are excluded by the AGPL decision).
- No official YouTube Data API key — it does not provide streaming.

## Secret handling

- Never commit `.env` files, API keys, keystores, tokens, or certificates.
- GitHub Actions secrets hold any CI-only values. M0 CI requires no secrets (debug builds only).
- Runtime user keys go in app storage, never in logs, crash reports, or plaintext backups.
- Before a release, scan the tree for accidentally committed secrets and review CI logs for leakage. Report leaked credentials privately per [SECURITY.md](../SECURITY.md).

---

`See also`

[README](../README.md) · [Sources](./SOURCES.md) · [Build](./BUILD.md) · [Security](../SECURITY.md) · [Privacy](../PRIVACY.md)
