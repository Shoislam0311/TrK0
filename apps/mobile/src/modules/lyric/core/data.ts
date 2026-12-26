// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import * as v from "valibot";

import { getArtistsString } from "~/data/artist/utils";
import type { Track } from "~/data/track/types";

import { APP_VERSION } from "~/constants/Config";
import { Links } from "~/lib/web-browser";
import { FormSchema } from "~/modules/form/utils";
import type { LyricProvider } from "./constants";
import {
  MIN_LYRIC_SCORE,
  cleanArtistName,
  cleanTrackTitle,
  scoreLyricCandidate,
  type LyricMatchCandidate,
} from "./matching";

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

type JsonObject = Record<string, unknown>;

function asJsonObject(value: unknown): JsonObject | null {
  return value != null && typeof value === "object" && !Array.isArray(value)
    ? (value as JsonObject)
    : null;
}

function firstStringField(obj: JsonObject, keys: string[]) {
  for (const key of keys) {
    const value = obj[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

function artistField(obj: JsonObject) {
  const direct = firstStringField(obj, [
    "artistName",
    "artist_name",
    "artist",
    "singer",
  ]);
  if (direct) return direct;

  const rawArtists = obj.artists ?? obj.artist;
  if (!Array.isArray(rawArtists)) {
    const nested = asJsonObject(rawArtists);
    const name = nested ? firstStringField(nested, ["name"]) : null;
    return name;
  }
  const names = rawArtists
    .map((entry) => {
      if (typeof entry === "string") return entry.trim();
      const nested = asJsonObject(entry);
      return nested ? firstStringField(nested, ["name"]) : null;
    })
    .filter((name): name is string => Boolean(name));
  return names.length > 0 ? names.join(", ") : null;
}

function albumField(obj: JsonObject) {
  const direct = firstStringField(obj, ["albumName", "album_name", "album"]);
  if (direct) return direct;
  const nested = asJsonObject(obj.album);
  return nested ? firstStringField(nested, ["name", "title"]) : null;
}

type DurationUnit = "auto" | "ms" | "s";

function durationMsField(obj: JsonObject, unit: DurationUnit) {
  const rawMs = obj.durationMs ?? obj.duration_ms;
  if (typeof rawMs === "number" && Number.isFinite(rawMs) && rawMs > 0) {
    return Math.round(rawMs);
  }
  const raw = obj.duration ?? obj.length;
  const value =
    typeof raw === "number"
      ? raw
      : typeof raw === "string"
        ? Number(raw)
        : Number.NaN;
  if (!Number.isFinite(value) || value <= 0) return null;
  if (unit === "ms") return Math.round(value);
  if (unit === "s") return Math.round(value * 1000);
  // Custom schemas vary; values above 100k are almost certainly milliseconds.
  return Math.round(value > 100_000 ? value : value * 1000);
}

function extractCandidateMetadata(
  value: unknown,
  durationUnit: DurationUnit,
): LyricMatchCandidate | null {
  const obj = asJsonObject(value);
  if (!obj) return null;
  const title = firstStringField(obj, [
    "trackName",
    "title",
    "name",
    "songName",
    "song_name",
  ]);
  if (!title) return null;
  return {
    title,
    artist: artistField(obj),
    album: albumField(obj),
    durationMs: durationMsField(obj, durationUnit),
  };
}

/** Order search hits by metadata match, dropping clearly wrong tracks. */
function rankCandidates<T>(
  track: Track,
  items: T[],
  durationUnit: DurationUnit = "auto",
) {
  const scored = items.map((item, index) => {
    const metadata = extractCandidateMetadata(item, durationUnit);
    const score = metadata ? scoreLyricCandidate(track, metadata) : null;
    return { item, index, score };
  });
  // Opaque custom-provider responses keep their original order.
  if (!scored.some((entry) => entry.score !== null)) return scored;
  return scored
    .filter((entry) => entry.score === null || entry.score >= MIN_LYRIC_SCORE)
    .sort((a, b) => {
      if (a.score === null && b.score === null) return a.index - b.index;
      if (a.score === null) return 1;
      if (b.score === null) return -1;
      return b.score - a.score || a.index - b.index;
    });
}

function providerUserAgent() {
  return `TrK0 ${APP_VERSION} (${Links.GitHub})`;
}

/** Clean provider search queries without mutating the stored track. */
function searchTrack(track: Track): Track {
  return {
    ...track,
    name: cleanTrackTitle(track.name),
    artists:
      track.artists
        ?.map(cleanArtistName)
        .filter((artist) => artist.length > 0) ?? track.artists,
  };
}

/** NetEase needs a search request followed by a lyric request. */
async function fetchNeteaseLyrics(rawTrack: Track, signal: AbortSignal) {
  const track = searchTrack(rawTrack);
  const query = encodeURIComponent(
    [track.name, getArtistsString(track.artists, "")].filter(Boolean).join(" "),
  );
  const headers = {
    "User-Agent": providerUserAgent(),
    Referer: "https://music.163.com/",
  };

  const searchRes = await fetch(
    `https://music.163.com/api/search/get?s=${query}&type=1&limit=5`,
    { headers, signal },
  );
  if (!searchRes.ok) return null;
  const searchData = await searchRes.json();
  const songs: unknown[] = Array.isArray(searchData?.result?.songs)
    ? searchData.result.songs
    : [];
  const ranked = rankCandidates(track, songs, "ms").slice(0, 3);
  if (ranked.length === 0) return null;

  // Try a few top matches; the first match may be an instrumental/cover with
  // empty lyrics while a later result has the actual lyric.
  for (const { item } of ranked) {
    const song = asJsonObject(item);
    const id = song?.id;
    if (typeof id !== "number" && typeof id !== "string") continue;
    try {
      const lyricRes = await fetch(
        `https://music.163.com/api/song/lyric?id=${id}&lv=1&kv=1&tv=-1`,
        { headers, signal },
      );
      if (!lyricRes.ok) continue;
      const lyricData = await lyricRes.json();
      //? Keep the native lyric only. `tlyric` is a translation and `romalrc`
      //? is a romanization; if the native lyric is missing, let the next
      //? provider run instead of substituting a translation.
      const lyrics = lyricData?.lrc?.lyric;
      if (typeof lyrics === "string" && lyrics.trim()) return lyrics;
    } catch (err) {
      if (signal.aborted) return null;
      console.log("[Lyrics] NetEase lyric fetch failed.", err);
    }
  }
  return null;
}

/** Base URL of the configured lrc.red endpoint (`https://lrc.red/...`). */
function lrcRedBase(endpoint: string) {
  try {
    const url = new URL(endpoint);
    // Mirrors may live under a path prefix (https://host/lrc/search.json);
    // keep everything up to the search endpoint's directory.
    const dir = url.pathname.replace(/\/?search\.json$/, "/");
    return `${url.origin}${dir}`;
  } catch {
    return "https://lrc.red/";
  }
}

/** lrc.red needs a metadata search followed by an ISRC lyric request. */
async function fetchLrcRedLyrics(
  rawTrack: Track,
  signal: AbortSignal,
  configuredHeaders: Headers,
  endpoint: string,
) {
  const track = searchTrack(rawTrack);
  const headers = HTTPHeaders.merge(configuredHeaders, {
    "User-Agent": providerUserAgent(),
  });
  const base = lrcRedBase(endpoint);
  const cleanQuery = (value: string) => value.replace(/['’`]/g, "").trim();
  const artist = getArtistsString(track.artists, "");
  const titleQuery = cleanQuery(track.name);
  const fullQuery = cleanQuery([track.name, artist].filter(Boolean).join(" "));
  const queries = [...new Set([fullQuery, titleQuery].filter(Boolean))];

  let hits: unknown[] = [];
  for (const query of queries) {
    try {
      const response = await fetch(
        `${base.replace(/\/$/, "")}/search.json?q=${encodeURIComponent(query)}`,
        { headers, signal },
      );
      if (!response.ok) continue;
      const data = await response.json();
      const rawHits = asJsonObject(data)?.hits;
      if (Array.isArray(rawHits)) hits = rawHits;
      if (rankCandidates(track, hits, "s").length > 0) break;
    } catch (err) {
      if (signal.aborted) return null;
      console.log("[Lyrics] lrc.red search failed.", err);
      return null;
    }
  }

  const ranked = rankCandidates(track, hits, "s").slice(0, 3);
  for (const { item } of ranked) {
    const isrc = firstStringField(asJsonObject(item) ?? {}, ["isrc"]);
    if (!isrc) continue;
    try {
      const response = await fetch(
        `${base.replace(/\/$/, "")}/s/${encodeURIComponent(isrc)}.lrc`,
        { headers, signal },
      );
      if (!response.ok) continue;
      const text = await response.text();
      if (text.trim()) return text;
    } catch (err) {
      if (signal.aborted) return null;
      console.log("[Lyrics] lrc.red lyric fetch failed.", err);
    }
  }
  return null;
}

const PROVIDER_TIMEOUT_MS = 5_000;

export async function fetchLyricFromProvider(
  track: Track,
  provider: LyricProvider,
  signal: AbortSignal,
): Promise<string | null> {
  if (signal.aborted) return null;
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  signal.addEventListener("abort", onAbort, { once: true });
  const timeout = setTimeout(() => controller.abort(), PROVIDER_TIMEOUT_MS);
  try {
    return await fetchLyricFromProviderInner(
      track,
      provider,
      controller.signal,
    );
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener("abort", onAbort);
  }
}

async function fetchLyricFromProviderInner(
  track: Track,
  { id, endpoint, headers, isJSONResponse, traversedFields }: LyricProvider,
  signal: AbortSignal,
): Promise<string | null> {
  if (id === "builtin-netease") {
    return fetchNeteaseLyrics(track, signal);
  }
  if (id === "builtin-lrcred") {
    return fetchLrcRedLyrics(
      track,
      signal,
      HTTPHeaders.parse(headers),
      endpoint,
    );
  }

  const queryTrack = id.startsWith("builtin-") ? searchTrack(track) : track;
  const response = await fetch(populateEndpointString(queryTrack, endpoint), {
    headers: HTTPHeaders.merge(HTTPHeaders.parse(headers), {
      "Content-Type": isJSONResponse ? "application/json" : "text/plain",
      "User-Agent": providerUserAgent(),
    }),
    signal,
  });
  if (!response.ok) return null;
  const data = await (isJSONResponse ? response.json() : response.text());

  // Return response as we expect it to be a string.
  if (!isJSONResponse) return data || null;

  try {
    // Search endpoints return an array of candidates; try the best metadata
    // match first and skip clearly mismatched tracks. If the hit has an empty
    // requested field (e.g. LRCLIB without word-sync), the next match is tried.
    const candidates: unknown[] = Array.isArray(data) ? data : [data];
    const durationUnit: DurationUnit = id.startsWith("builtin-lrclib")
      ? "s"
      : id === "builtin-lrcred"
        ? "s"
        : id === "builtin-netease"
          ? "ms"
          : "auto";
    // Only built-in responses carry predictable metadata keys; custom
    // providers keep their original response order.
    const ranked = id.startsWith("builtin-")
      ? rankCandidates(track, candidates, durationUnit)
      : candidates.map((item, index) => ({ item, index, score: null }));
    for (const { item: candidate } of ranked) {
      let traversalObj: unknown = candidate;
      for (const fieldName of traversedFields) {
        if (traversalObj == null) break;
        traversalObj = (traversalObj as JsonObject)[fieldName];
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
