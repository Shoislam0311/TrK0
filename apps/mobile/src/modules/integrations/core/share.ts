// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import type { Track } from "~/data/track/types";

const ODESLI_URL = "https://api.song.link/v1-alpha.1/links";
/** Odesli is a nicety — don't hold the share sheet on it. */
const ODESLI_TIMEOUT_MS = 4000;

/**
 * Link to share for a track, or `null` for local tracks.
 * Always falls back to the YouTube Music URL if Odesli is unavailable.
 */
export async function getTrackShareUrl(track: Track): Promise<string | null> {
  if (track.source !== "youtube" || !track.externalId) return null;

  const ytMusicUrl = `https://music.youtube.com/watch?v=${track.externalId}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), ODESLI_TIMEOUT_MS);

  try {
    const res = await fetch(
      `${ODESLI_URL}?url=${encodeURIComponent(ytMusicUrl)}&userCountry=US`,
      { signal: controller.signal },
    );
    if (!res.ok) return ytMusicUrl;
    const data = (await res.json()) as { pageUrl?: unknown };
    return typeof data.pageUrl === "string" && data.pageUrl
      ? data.pageUrl
      : ytMusicUrl;
  } catch {
    return ytMusicUrl;
  } finally {
    clearTimeout(timeout);
  }
}
