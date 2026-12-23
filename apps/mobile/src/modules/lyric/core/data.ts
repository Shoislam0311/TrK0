// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import * as v from "valibot";

import { getArtistsString } from "~/data/artist/utils";
import type { Track } from "~/data/track/types";

import { APP_VERSION } from "~/constants/Config";
import { Links } from "~/lib/web-browser";
import { FormSchema } from "~/modules/form/utils";
import type { LyricProvider } from "./constants";

//#region Schema
export const LyricProviderEntrySchema = v.object({
  name: FormSchema.NonEmptyString,
  endpoint: v.pipe(
    v.string(),
    v.trim(),
    v.url(),
    v.check(
      (endpoint) => /^https?:\/\//i.test(endpoint),
      "Expected an HTTP or HTTPS URL.",
    ),
  ),
  isJSONResponse: v.boolean(),
  headers: v.string(),
  traversedFields: v.array(FormSchema.NonEmptyString),
});
//#endregion

/** NetEase needs a search request followed by a lyric request. */
async function fetchNeteaseLyrics(track: Track, signal: AbortSignal) {
  const query = encodeURIComponent(
    [track.name, getArtistsString(track.artists, "")].filter(Boolean).join(" "),
  );
  const headers = {
    "User-Agent": `TrK0 ${APP_VERSION} (${Links.GitHub})`,
    Referer: "https://music.163.com/",
  };

  const searchRes = await fetch(
    `https://music.163.com/api/search/get?s=${query}&type=1&limit=5`,
    { headers, signal },
  );
  if (!searchRes.ok) return null;
  const searchData = await searchRes.json();
  const songs = (searchData?.result?.songs ?? []).slice(0, 3);
  if (songs.length === 0) return null;

  // Try a few top matches; the first match may be an instrumental/cover with
  // empty lyrics while a later result has the actual lyric.
  for (const song of songs) {
    if (!song?.id) continue;
    try {
      const lyricRes = await fetch(
        `https://music.163.com/api/song/lyric?id=${song.id}&lv=1&kv=1&tv=-1`,
        { headers, signal },
      );
      if (!lyricRes.ok) continue;
      const lyricData = await lyricRes.json();
      const lyrics = lyricData?.lrc?.lyric;
      if (typeof lyrics === "string" && lyrics.trim()) return lyrics;
    } catch (err) {
      if (signal.aborted) return null;
      console.log("[Lyrics] NetEase lyric fetch failed.", err);
    }
  }
  return null;
}

export async function fetchLyricFromProvider(
  track: Track,
  { id, endpoint, headers, isJSONResponse, traversedFields }: LyricProvider,
  signal: AbortSignal,
): Promise<string | null> {
  if (id === "builtin-netease") {
    return fetchNeteaseLyrics(track, signal);
  }

  const response = await fetch(populateEndpointString(track, endpoint), {
    headers: HTTPHeaders.merge(HTTPHeaders.parse(headers), {
      "Content-Type": isJSONResponse ? "application/json" : "text/plain",
      "User-Agent": `TrK0 ${APP_VERSION} (${Links.GitHub})`,
    }),
    signal,
  });
  if (!response.ok) return null;
  const data = await (isJSONResponse ? response.json() : response.text());

  // Return response as we expect it to be a string.
  if (!isJSONResponse) return data || null;

  try {
    // Search endpoints return an array of candidates; try each until one has
    // the requested field (e.g. LRCLIB search where the first hit has no
    // word-synced file but a later one does).
    const candidates = Array.isArray(data) ? data : [data];
    for (const candidate of candidates) {
      let traversalObj = candidate;
      for (const fieldName of traversedFields) {
        if (traversalObj == null) break;
        traversalObj = traversalObj[fieldName];
        if (Array.isArray(traversalObj)) traversalObj = traversalObj[0];
      }
      if (typeof traversalObj === "string" && traversalObj.trim()) {
        return traversalObj;
      }
    }
    return null;
  } catch (err) {
    console.log(err);
    return null;
  }
}

/** A list of helpers for creating an HTTP `Headers` object. */
export const HTTPHeaders = {
  /** Merge in an object of "headers". This is due to the keys in `Headers` being normalized. */
  merge: (headers: Headers, additionalHeaders: Record<string, string>) => {
    for (const [key, value] of Object.entries(additionalHeaders)) {
      headers.set(key, value);
    }
    return headers;
  },
  /** Parse a list of "Key: Value" pairs. */
  parse: (headers: string) => {
    return new Headers(
      headers
        .split("\n")
        .map((entry) => {
          const trimmedValue = entry.trim();
          if (!trimmedValue) return undefined;
          const [_key, ..._value] = trimmedValue.split(":");
          const key = _key?.trim();
          const value = _value.join(":").trim();
          if (!key || !value) return undefined;
          return [key, value] satisfies [string, string];
        })
        .filter((entry) => entry !== undefined),
    );
  },
};

/** Replace placeholders in the API endpoint string. */
export function populateEndpointString(track: Track, endpoint: string) {
  const { name, artists, albumName, duration } = track;
  return endpoint
    .replace("%name%", encodeURIComponent(name))
    .replace("%artistName%", encodeURIComponent(getArtistsString(artists, "")))
    .replace("%albumName%", encodeURIComponent(albumName ?? ""))
    .replace("%duration%", `${Math.round(duration)}`);
}
