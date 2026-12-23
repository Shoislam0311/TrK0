// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { db } from "~/db";
import { createLyric } from "~/data/lyric/api";
import type { Track } from "~/data/track/types";
import { DefaultLyricProviders } from "../core/constants";
import { lyricStore } from "../core/store";
import { fetchLyricFromProvider } from "../core/data";

const FETCH_TIMEOUT_MS = 12_000;

/** Returns cached lyrics, or fetches and caches them from the configured providers. */
export async function getOrFetchTrackLyrics(track: Track) {
  const cached = await db.query.lyrics.findFirst({
    where: (fields, { eq }) => eq(fields.trackId, track.id),
    columns: { lyricText: true },
  });
  if (cached?.lyricText.trim()) return cached.lyricText;

  const lyricState = lyricStore.getState();
  const providers =
    lyricState.providers.length > 0
      ? lyricState.providers
      : lyricState.hasSeededProviders
        ? []
        : DefaultLyricProviders;
  if (providers.length === 0) return null;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    for (const provider of providers) {
      if (controller.signal.aborted) return null;
      try {
        const candidate = await fetchLyricFromProvider(
          track,
          provider,
          controller.signal,
        );
        const lyricText = candidate?.trim();
        if (!lyricText) continue;
        try {
          await createLyric({ trackId: track.id, lyricText });
        } catch (err) {
          console.log("[Lyrics] Could not cache fetched lyrics.", err);
        }
        return lyricText;
      } catch (err) {
        if (controller.signal.aborted) return null;
        console.log(`[Lyrics] Provider "${provider.name}" failed.`, err);
      }
    }
  } finally {
    clearTimeout(timeout);
  }
  return null;
}
