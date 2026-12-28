// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { Links } from "~/lib/web-browser";

//#region Lyric Provider Form
export const LyricProviderEndpointPlaceholders = [
  "%name%",
  "%artistName%",
  "%albumName%",
  "%duration%",
] as const;
//#endregion

export interface LyricProvider {
  id: string;
  name: string;
  endpoint: string;
  /** We expect either JSON or Plain Text response from the endpoint. */
  isJSONResponse: boolean;
  /** Additional HTTP headers to pass with the request. It'll be a list of "Key: Value" pairs. */
  headers: string;
  /** List of fields we need to go through to get to the field with the lyrics. */
  traversedFields: string[];
}

/** True for removed providers (NetEase) matched by id, name or endpoint. */
export function isRemovedLyricProvider(
  provider: Pick<LyricProvider, "id" | "name" | "endpoint">,
) {
  return /netease|music\.163\.com/i.test(
    `${provider.id} ${provider.name} ${provider.endpoint}`,
  );
}

/**
 * Providers seeded on first hydration so lyrics work without any user setup.
 * Users can still edit, reorder, or delete them like any other provider.
 */
export const DefaultLyricProviders: LyricProvider[] = [
  {
    id: "builtin-lrcred",
    name: "lrc.red",
    // Special-cased in `fetchLyricFromProvider` (search + ISRC LRC lookup).
    endpoint: "https://lrc.red/search.json?q=%name%",
    isJSONResponse: true,
    headers: `User-Agent: TrK0 (${Links.GitHub})`,
    traversedFields: [],
  },
  {
    id: "builtin-lrclib-word",
    name: "LRCLIB (word-synced)",
    endpoint:
      "https://lrclib.net/api/search?track_name=%name%&artist_name=%artistName%",
    isJSONResponse: true,
    headers: `User-Agent: TrK0 (${Links.GitHub})`,
    traversedFields: ["lyricsfile"],
  },
  {
    id: "builtin-lrclib-synced",
    name: "LRCLIB (synced)",
    endpoint:
      "https://lrclib.net/api/search?track_name=%name%&artist_name=%artistName%",
    isJSONResponse: true,
    headers: `User-Agent: TrK0 (${Links.GitHub})`,
    traversedFields: ["syncedLyrics"],
  },
  {
    id: "builtin-ytmusic",
    name: "YouTube Music",
    // Special-cased in `fetchLyricFromProvider` (next → timed/plain lyrics browse).
    endpoint: "https://music.youtube.com/",
    isJSONResponse: false,
    headers: `User-Agent: TrK0 (${Links.GitHub})`,
    traversedFields: [],
  },
  {
    id: "builtin-lrclib-plain",
    name: "LRCLIB (plain)",
    endpoint:
      "https://lrclib.net/api/search?track_name=%name%&artist_name=%artistName%",
    isJSONResponse: true,
    headers: `User-Agent: TrK0 (${Links.GitHub})`,
    traversedFields: ["plainLyrics"],
  },
  {
    id: "builtin-better-lyrics",
    name: "Better Lyrics",
    endpoint:
      "https://api.betterlyrics.org/getLyrics?s=%name%&a=%artistName%&al=%albumName%&d=%duration%",
    isJSONResponse: true,
    headers: `User-Agent: TrK0 (${Links.GitHub})`,
    traversedFields: ["ttml"],
  },
];

//#region Store
export interface LyricStore {
  /** Determines if the store has been hydrated from AsyncStorage. */
  _hasHydrated: boolean;
  /** Get a more accurate initial state. */
  _init: (state: LyricStore) => Promise<void>;

  /** If lyrics will be displyad over the artwork on the Now Playing screen. */
  visible: boolean;
  /**
   * If embedded lyrics are checked. Useful in the situation where the embedded
   * lyrics check results in undesirable results.
   */
  checkEmbedded: boolean;
  /** List of online providers we can get lyrics from. */
  providers: LyricProvider[];
  /** If we've seeded `DefaultLyricProviders` into `providers`. */
  hasSeededProviders: boolean;
  /** The online provider currently selected for displaying lyrics. */
  selectedProviderId: string | null;
  /** Track the provider override belongs to; null means no override. */
  selectedProviderTrackId: string | null;

  /** If we should adjust the "Now Playing" screen layout to fit more lyrics. */
  fullscreen: boolean;
  /** If non-Latin lyrics are displayed in Latin transliteration. */
  romanize: boolean;
  /** If lyrics are shown in the large, focused karaoke presentation. */
  karaoke: boolean;
}

export const PersistedFields: string[] = [
  "visible",
  "checkEmbedded",
  "providers",
  "hasSeededProviders",
  "selectedProviderId",
  "selectedProviderTrackId",
  "romanize",
  "karaoke",
] satisfies Array<keyof LyricStore>;
//#endregion
