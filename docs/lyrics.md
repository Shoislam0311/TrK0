# Lyrics

TrK0 displays lyrics that are user-owned, locally stored, or served by a provider that explicitly grants the necessary rights. You are responsible for ensuring a provider permits use in third-party apps.

## How lyrics are found

Lyrics can be attached in two ways:

1. **Manually** — by writing out the lyrics or importing a `.lrc` or `.txt` file containing the lyrics.
2. **Automatically** — TrK0 looks for lyrics whenever the active track changes (no need to open the Now Playing screen first), in this order:
   1. Embedded lyrics in the audio file.
   2. An adjacent `.lrc` file with the same name as the playing track (excluding the extension). `.txt` files are not read automatically for security reasons.
   3. **User-provided** lyrics providers.

If a "Manage Lyrics" button appears, none of the automatic methods found lyrics.

## Romanization and karaoke

- **Romanization** — non-Latin lyrics can be displayed in readable Latin script without translation. TrK0 uses Google’s public transliteration field online for higher quality, falling back to an offline rule-based engine. Line/word timestamps are preserved. Examples: `आज की रात` → **aaj ki raat**, `নিটোল পায়ে রিনিক-ঝিনিক` → **nitol paye rinik-jhinik**.
- **Karaoke mode** — a focused fullscreen lyric presentation with larger text and stronger active-word highlighting. Enable it from the karaoke button inside the lyrics overlay or `Settings > Lyrics > Karaoke mode`.
- Romanization can be toggled independently in Lyrics settings or from the lyric overlay.
- **Lyrics travel with downloads** — when you download an online track, TrK0 fetches its lyrics and embeds them in the audio file's lyrics tag (`USLT` for MP3/ID3v2, `©lyr` for MP4/M4A, `LYRICS` for FLAC/Ogg/Opus), so the lyrics stay with the song and work offline. The romanized view remains one tap away in the lyric overlay.
- Built-in providers are ordered by availability: **NetEase Cloud Music** → **LRCLIB** (word/synced/plain) → **Better Lyrics** (syllable TTML) → **lyrics.ovh**. Existing installs receive new built-ins through a lyrics-provider migration.

When one or more lyric providers are defined, open the source sheet on the Now Playing screen. TrK0 checks each provider for the current track, lists providers that have lyrics first, and disables providers that do not have a match for that track. If a provider finds nothing, cached lyrics are shown instead.

## [🧪 Experimental] Lyrics Providers

Lyrics providers are the only way to display lyrics from online sources. Fetching from an online source can take a moment.

> [!IMPORTANT]
> For legal reasons, TrK0 does not ship preconfigured online lyric sources. You add providers you are licensed or permitted to query.

### Adding a lyrics provider

Open `Settings > Experimental Features > Lyrics Providers > +` and fill in:

| Field | Description |
| --- | --- |
| `Name` | A label for the provider entry. |
| `Endpoint` | The API URL. Use the supported placeholders (`%name%`, `%artistName%`, `%albumName%`, `%duration%`) as query parameter values. |
| `isJSONResponse` | Whether the response is JSON (an array or object). If `false`, the response body is treated as a lyrics string. |
| `Headers` | A list of `Key: Value` pairs sent with the query, for example `Authorization: Bearer ...` or `X-API-Key: ...`. |
| `Traversed Fields` | The object properties to follow to reach the lyrics, in order. Leave empty when `isJSONResponse` is `false`. |

Example endpoint:

```text
https://www.example.com/api/get?artist_name=%artistName%&track_name=%name%&album_name=%albumName%&duration=%duration%
```

Example traversed fields for a response shaped like:

```json
[
  {
    "id": 123456,
    "name": "Track name",
    "artistName": "Artist name",
    "albumName": "Album name",
    "duration": 123,
    "lyrics": {
      "plain": "...",
      "synced": "..."
    }
  }
]
```
enter, in exact order:

```text
lyrics
synced
```

If `isJSONResponse` is `false`, leave traversed fields empty because the response should be the lyrics themselves.

## Supported lyric formats

Unless a provided format is supported, lyrics render as a static string. For line-synchronized lyrics, clicking a line seeks to the start of that line. Word-synced lyrics highlight individual words and stay aligned with playback; clicking still seeks by line.

| Format | Notes |
| --- | --- |
| `LRC` | Every line starts with `[mm:ss.ms]` or `[mm:ss]`. Tags at the start of the lyrics with a similar format (for example `[ti:]`) are ignored. |
| `LRC A2` | In addition to `LRC`: supports word/syllable timestamps with square or angle brackets (for example `[mm:ss.ms]`, `<mm:ss.ms>`). |
| `LRCLIB lyricsfile` | Word-synced YAML from the built-in LRCLIB word-synced provider, including per-word timings. |
| `TTML` | Not every feature of `TTML` is supported. For example, inline assistant content (background vocals) renders as a separate line. |

## Attribution

This guide adapts documentation from [MissingCore/Music](https://github.com/MissingCore/Music) (AGPL-3.0-only).

---

`See also`

[README](../README.md) · [Privacy](../PRIVACY.md) · [Plan](./PLAN.md) · [Upstream](./UPSTREAM.md)
