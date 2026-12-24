// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import type { Trk0HomeItem, Trk0Track } from "@trk0/core";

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
  const match = subtitle.match(
    /(?:^|\D)(?:(\d{1,2}):)?(\d{1,3}):(\d{2})(?!\d)/,
  );
  if (!match) return null;
  const hours = match[1] ? Number(match[1]) : 0;
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  if (minutes >= 60 || seconds >= 60) return null;
  const totalMs = (hours * 3600 + minutes * 60 + seconds) * 1000;
  return totalMs > 0 ? totalMs : null;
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

export function uniqueTracks(tracks: Trk0Track[], seen = new Set<string>()) {
  return tracks.filter((track) => {
    if (!track.id || seen.has(track.id)) return false;
    seen.add(track.id);
    return true;
  });
}
