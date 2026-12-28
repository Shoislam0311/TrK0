# Privacy Notice

**Effective date: December 28, 2026**

TrK0 is an open-source, ad-free, serverless music app for Android and iOS. TrK0 operates no servers and does not run a hosted relay, account system, analytics service, or advertising network. This notice explains what information is used, why it is used, where it lives, and the controls available to you.

| `INFORMATION` | `WHY IT IS USED` | `WHERE IT LIVES` |
| --- | --- | --- |
| Audio files you choose | Local library browsing and playback. | On your device in the folders you select. TrK0 never uploads your files. |
| Library index, playlists, favorites, playback history, settings, and listening stats | App functionality, personalization, and TrK0 Rewind. | On your device only, in local app storage. |
| Cached artwork, lyrics, track matches, and resolved stream URLs | Faster repeat loads and optional offline access. | On your device only, in the app cache and local database. |
| Optional integration settings and tokens (for example Last.fm, ListenBrainz, Discord, Spotify, Genius, casting, or an AI lyrics provider) | Enables features you explicitly configure. | On your device in app storage; sent only to the service you configured. |
| Optional YouTube Music account session (cookie header + visitor/data-sync ids) | Enables signed-in YouTube Music playback, radio recommendations, timed lyrics and a personalized Home feed. | On your device in app storage (unencrypted, like integration tokens); sent only to YouTube/Google endpoints when you use those features. Signing out deletes it. |
| Optional YouTube Music profile (display name, handle, profile photo) | Shows which YouTube Music account is signed in and displays your profile photo inside the app. | The photo is requested from Google/YouTube and saved as a local file in app storage on this device; TrK0 never uploads it anywhere. Signing out deletes it. |
| Search and playback queries | Resolves metadata, streams, lyrics, or share links you request. | Sent directly from your device to the relevant third-party endpoint (for example YouTube/InnerTube, JioSaavn, a lossless provider, a lyrics provider, Odesli, or Wikipedia). |
| TrK0 Link sync data | Library, playlist, preference sync, and playback handoff between your own devices. | Sent directly between your devices over your local network. It is not routed through a TrK0 server. |
| App update check | Checks GitHub Releases for a newer version. | A direct request to the GitHub API; no account is required. |
| Crash and error data | Not collected by TrK0. | Official builds from this repository do not enable third-party crash reporting by default. If a build enables an error-reporting integration, the build configuration and release notes will disclose it before use. |

## Your controls

TrK0 has no TrK0 account to create or delete. You control your data directly on your device:

- Uninstalling the app removes its local app data. Audio files you added remain in your music folders.
- Clear cached data, or remove downloads and imports, from the app's storage settings.
- Sign out of YouTube Music to delete the stored session cookie, account profile and saved profile photo, and to clear the in-app WebView login storage. You can also revoke the session from your Google Account.
- Disable individual audio sources in Settings → Audio Sources, or remove optional lyric providers and integrations you configured.
- Revoke permissions (storage, notifications, local network, microphone for recognition) at any time in your device settings.

## Network requests

TrK0 does not send your library or listening history to a TrK0 server. Optional features make requests directly from your device to third-party services you choose to use:

- **Built-in audio sources and search** — direct requests to public music metadata and stream endpoints (for example JioSaavn, Audius, SoundCloud) when you play or search online. You can turn each audio source off in Settings → Audio Sources.
- **YouTube Music account (optional)** — when you sign in, YouTube/Google endpoints receive the requests needed for your session's account profile, playback, radio recommendations, lyric lookup and Home feed. The profile photo is downloaded from Google's image host and stored on your device. The cookie, identifiers and photo stay only on your device and are deleted on sign-out.
- **Lyrics providers** — only the providers you configure in the app.
- **App updates** — GitHub Releases, with no account required.
- **Optional integrations** — services you explicitly enable with your own keys or account, such as Last.fm, ListenBrainz, Discord, Spotify, or casting.
- **Community and support links** — Discord, Telegram, Patreon, and other links listed in [SUPPORT.md](./SUPPORT.md) open the third-party service directly. TrK0 does not send app data or add tracking parameters to them.

Those third-party services receive the request data needed to answer the query (for example a track title, artist, or IP address) under their own privacy policies. TrK0 does not control them and does not operate a proxy for them.

## Permissions

TrK0 requests only the permissions required for local playback, notifications, widgets, and optional features you enable (such as local networking for TrK0 Link or microphone access for music recognition). You can revoke permissions in your device settings or uninstall the app.

## Children

TrK0 is not directed at children and does not knowingly collect personal information from anyone. TrK0 operates no server and no TrK0 account system; optional YouTube Music sign-in data stays on-device and is not sent to TrK0 contributors.

## Changes

Updates to this policy are published in this repository. Continued use of a new release after an update constitutes acceptance of the revised policy.

## Services involved

TrK0 uses no TrK0-hosted service. Depending on the features you enable, your device may contact GitHub (updates and source), YouTube/InnerTube and public audio or lyrics providers, Odesli/song.link, Wikipedia, or optional integrations and casting services you configure. Review their independent notices for details about their respective practices.

For privacy questions, open an issue at <https://github.com/Shoislam0311/TrK0/issues>.

---

`See also`

[README](./README.md) · [Support](./SUPPORT.md) · [Privacy](./PRIVACY.md) · [Terms](./TERMS.md) · [Security](./SECURITY.md) · [Contributing](./CONTRIBUTING.md) · [Code of Conduct](./CODE_OF_CONDUCT.md)

---

TrK0 is not affiliated with MissingCore, Echo Music, YouTube, Google, JioSaavn, Qobuz, Deezer, Last.fm, ListenBrainz, Discord, Spotify, Genius, Apple, or any other service mentioned in this repository.
