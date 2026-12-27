// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import type { Trk0HomeItem, Trk0Track } from "@trk0/core";
import type { MediaType } from "~/stores/Playback/types";

/**
 * Fallback feeds used only when YouTube Music's home feed is unavailable.
 * YouTube Music charts aren't used because their browse response carries no
 * playable song ids, so the shelves are filled from song search instead.
 */
export const FALLBACK_FEEDS = [
  { id: "top", labelKey: "feat.online.topSongs", query: "popular songs" },
  {
    id: "trending",
    labelKey: "feat.online.trendingNow",
    query: "trending songs",
  },
  { id: "new", labelKey: "feat.online.newReleases", query: "new songs" },
  { id: "viral", labelKey: "feat.online.viralHits", query: "viral hits" },
  { id: "pop", labelKey: "feat.online.popPicks", query: "pop hits" },
] as const;

/** Pulls the artist name out of a home-feed subtitle like "Artist • 2.6B plays". */
export function homeTrackArtist(subtitle: string) {
  const segment = subtitle
    .split("•")
    .map((part) => part.trim())
    .find(
      (part) =>
        part &&
        !/^(song|video)$/i.test(part) &&
        !/^\d+:\d+(?::\d+)?$/.test(part) &&
        !/\b(plays|views)$/i.test(part),
    );
  return segment ?? "";
}

/** Reads a `m:ss` or `h:mm:ss` duration token from a home-item subtitle. */
export function homeTrackDurationMs(subtitle: string) {
  for (const rawSegment of subtitle.split("•")) {
    const segment = rawSegment.trim();
    const match = segment.match(/^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})$/);
    if (!match) continue;
    const hours = match[1] ? Number(match[1]) : 0;
    const minutes = Number(match[2]);
    const seconds = Number(match[3]);
    if (minutes >= 60 || seconds >= 60) continue;
    const totalMs = (hours * 3600 + minutes * 60 + seconds) * 1000;
    if (totalMs > 0) return totalMs;
  }
  return null;
}

export function homeItemToTrack(item: Trk0HomeItem): Trk0Track | null {
  if (item.kind !== "track") return null;
  return {
    id: item.id,
    title: item.title,
    artist: homeTrackArtist(item.subtitle),
    album: null,
    durationMs: homeTrackDurationMs(item.subtitle),
    thumbnailUrl: item.thumbnailUrl,
    artistId: null,
    albumId: null,
    genre: null,
  };
}

/** Index of the first all-track shelf used as the Quick picks grid. */
export function quickPickShelfIndex(
  sections: ReadonlyArray<{ items: ReadonlyArray<{ kind: string }> }>,
) {
  return sections.findIndex(
    (section) =>
      section.items.length >= 3 &&
      section.items.every((item) => item.kind === "track"),
  );
}

/** Converts the playable items of a home/collection section, skipping shelves. */
export function homeItemsToTracks(items: Trk0HomeItem[]) {
  return uniqueTracks(
    items.map(homeItemToTrack).filter((track): track is Trk0Track => !!track),
  );
}

/** Media type used for a non-playable home/collection shelf item. */
export function homeItemMediaType(kind: string): MediaType {
  if (kind === "album" || kind === "artist" || kind === "playlist") {
    return kind;
  }
  return "playlist";
}

export function uniqueTracks(tracks: Trk0Track[], seen = new Set<string>()) {
  return tracks.filter((track) => {
    if (!track.id || seen.has(track.id)) return false;
    seen.add(track.id);
    return true;
  });
}
