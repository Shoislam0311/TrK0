// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { db } from "~/db";
import { createLyric, updateLyric } from "~/data/lyric/api";
import type { Track } from "~/data/track/types";
import { DefaultLyricProviders } from "../core/constants";
import { lyricStore } from "../core/store";
import { normalizeLyricsText } from "../helpers/parser";
import { fetchLyricFromProvider } from "../core/data";
import { isAcceptableLyricForTrack } from "../core/matching";

/** Returns cached lyrics, or fetches and caches them from the configured providers. */
export async function getOrFetchTrackLyrics(track: Track) {
  const cached = await db.query.lyrics.findFirst({
    where: (fields, { eq }) => eq(fields.trackId, track.id),
    columns: { lyricText: true },
  });
  const cachedText = normalizeLyricsText(cached?.lyricText ?? "") ?? "";
  if (cachedText && isAcceptableLyricForTrack(track, cachedText)) {
    return cachedText;
  }

  const lyricState = lyricStore.getState();
  const providers =
    lyricState.providers.length > 0
      ? lyricState.providers
      : lyricState.hasSeededProviders
        ? []
        : DefaultLyricProviders;
  if (providers.length === 0) return null;

  // Each provider enforces its own 5s timeout, but downloads must not wait
  // for every provider to time out; 12s is the overall budget.
  const controller = new AbortController();
  const budget = setTimeout(() => controller.abort(), 12_000);
  for (const provider of providers) {
    try {
      const candidate = await fetchLyricFromProvider(
        track,
        provider,
        controller.signal,
      );
      const lyricText = normalizeLyricsText(candidate ?? "");
      if (!lyricText || !isAcceptableLyricForTrack(track, lyricText)) continue;
      clearTimeout(budget);
      try {
        if (cached) {
          await updateLyric(track.id, { lyricText });
        } else {
          await createLyric({ trackId: track.id, lyricText });
        }
      } catch (err) {
        console.log("[Lyrics] Could not cache fetched lyrics.", err);
      }
      return lyricText;
    } catch (err) {
      console.log(`[Lyrics] Provider "${provider.name}" failed.`, err);
    }
  }
  clearTimeout(budget);
  return null;
}
