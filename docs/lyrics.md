# Lyrics

TrK0 displays lyrics that are user-owned, locally stored, or served by a provider that explicitly grants the necessary rights. You are responsible for ensuring a provider permits use in third-party apps.

## How lyrics are found

Lyrics can be attached in two ways:

1. **Manually** — by writing out the lyrics or importing a `.lrc` or `.txt` file containing the lyrics.
2. **Automatically** — TrK0 looks for lyrics whenever the active track changes (no need to open the Now Playing screen first), in this order:
   1. Embedded lyrics in the audio file.
   2. An adjacent `.lrc` file with the same name as the playing track (excluding the extension). `.txt` files are not read automatically for security reasons.
   3. **Configured** lyrics providers (built-in providers are seeded by default and can be reordered, edited, or removed).

If a "Manage Lyrics" button appears, none of the automatic methods found lyrics.

## Romanization and karaoke

- **Romanization** — non-Latin lyrics can be displayed in readable Latin script without translation, entirely on-device. Line/word timestamps are preserved. The engine covers Hindi/Devanagari, Bengali + Assamese, Punjabi/Gurmukhi, Gujarati, Odia, Tamil, Telugu, Kannada, Malayalam, Urdu/Sindhi, Arabic, Cyrillic, Greek, Hebrew, Chinese (Hanyu Pinyin with polyphonic context), Korean (pronunciation-aware via aromanize) and Japanese kana + common kanji (curated reading dictionary; unknown kanji lines stay intact rather than being half-romanized). Examples: `आज की रात` → **aaj ki raat**, `নিটোল পায়ে রিনিক-ঝিনিক` → **nitol paye rinik-jhinik**, `봄날` → **bomnal**, `사랑해` → **saranghae**, `月亮代表我的心` → **yue liang dai biao wo de xin**, `夢ならばどれほどよかったでしょう` → **yumenarabadorehodoyokattadeshou**, `Привет` → **Privet**.
- **Karaoke mode** — a focused fullscreen lyric presentation with larger text and stronger active-word highlighting. Enable it from the karaoke button inside the lyrics overlay or `Settings > Lyrics > Karaoke mode`.
- Romanization can be toggled independently in Lyrics settings or from the lyric overlay.
- **Lyrics travel with downloads** — when you download an online track, TrK0 fetches its lyrics and embeds them in the audio file's lyrics tag (`USLT` for MP3/ID3v2, `©lyr` for MP4/M4A, `LYRICS` for FLAC/Ogg/Opus), so the lyrics stay with the song and work offline. The romanized view remains one tap away in the lyric overlay.
- Built-in providers are ordered by quality and availability: **lrc.red** (word-timed LRC A2) → **LRCLIB** (word-synced, synced) → **YouTube Music** (timed LRC via the signed-in or anonymous player data, plain fallback) → **LRCLIB** (plain) → **Better Lyrics** (syllable TTML). Search results are scored against title, artist, album, and duration so a closer recording is preferred; same-title hits without an artist credit, variant recordings, and mismatched searches are skipped. Returned and cached lyrics are also validated against the track metadata and script (mismatched LRC tags, Latin-only lyrics for non-Latin titles, Chinese lyrics for non-CJK tracks), and the source override is scoped to the current track. NetEase Cloud Music was removed in v1.3.3 because it returned Chinese lyrics/credits for non-Chinese tracks; v1.3.5 migration `lyric-providers-v135` removes any lingering NetEase entry (matched by id, name or endpoint), resets an override pointing at it and clears all cached lyrics for online tracks so every song refetches clean lyrics with the fixed parser and validator. The YouTube Music provider was added in v1.3.4 (`lyric-providers-v134`).

When one or more lyric providers are defined, open the source sheet on the Now Playing screen. TrK0 checks each provider for the current track, lists providers that have lyrics first, and disables providers that do not have a match for that track. If a provider finds nothing, cached lyrics are shown instead.

## [🧪 Experimental] Lyrics Providers

Lyrics providers are the only way to display lyrics from online sources. Fetching from an online source can take a moment.

> [!IMPORTANT]
> Built-in providers are community services TrK0 queries directly from your device. You can remove, reorder, or replace them, and you are responsible for ensuring any provider you use is permitted in your jurisdiction. lrc.red requests identify TrK0 with its version and project link.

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
| `LRC` | Every line starts with `[mm:ss.ms]` or `[mm:ss]`; repeated lines can list multiple leading timestamps (`[mm:ss][mm:ss]text`). Metadata and provider credit lines are ignored. |
| `LRC A2` | In addition to `LRC`: supports word/syllable timestamps with square or angle brackets (for example `[mm:ss.ms]`, `<mm:ss.ms>`). |
| `LRCLIB / lrc.red lyricsfile` | YAML `version: '1.0'` documents with `metadata`, timed `lines` (line + word timings kept) and/or a `plain: |-` block. Plain-only documents (`lines: []` + `plain:`) render as clean plain lyrics with no YAML/metadata; the word-synced provider skips plain-only files so synced/plain providers win. |
| `TTML` | Supports Apple/Better Lyrics/lrc.red-style TTML (with or without the `http://www.w3.org/ns/ttml` namespace), including plain-second, clock, and offset timestamps, word spans, XML entities, and single-quoted attributes. Metadata/credits, translations, and romanization blocks are skipped; background vocals (`ttm:role="x-bg"`) render as their own timed line. Plain LRC responses with `[ti:]`/`[ar:]` metadata strip those tags. |

## Attribution

- [lrc.red](https://lrc.red) — word-timed LRC lyrics search and ISRC lyric endpoints.
- This guide adapts documentation from [MissingCore/Music](https://github.com/MissingCore/Music) (AGPL-3.0-only).

---

`See also`

[README](../README.md) · [Privacy](../PRIVACY.md) · [Plan](./PLAN.md) · [Upstream](./UPSTREAM.md)
