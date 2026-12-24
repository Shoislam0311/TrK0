// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import type { Trk0Track } from "@trk0/core";

import type { LibraryTrack } from "~/data/online/library";
import { saveOnlineList } from "~/data/online/api";
import { PlaybackControls } from "~/stores/Playback/actions";

/** Persist a list of local online-library rows and start playback at `trackId`. */
export async function playLibraryTracks(
  id: string,
  name: string,
  tracks: LibraryTrack[],
  trackId?: string,
) {
  if (tracks.length === 0) return;
  const saved = await saveOnlineList({
    id,
    name,
    tracks: tracks.map((track): Trk0Track => ({
      id: track.externalId ?? track.id.replace(/^yt-/, ""),
      title: track.name,
      artist: track.onlineArtist ?? "",
      album: track.onlineAlbum,
      genre: track.onlineGenre ?? null,
      durationMs: track.duration ? track.duration * 1000 : null,
      thumbnailUrl: track.altArtwork,
      artistId: null,
      albumId: null,
    })),
  });
  const index = Math.max(
    0,
    tracks.findIndex((track) => track.id === trackId),
  );
  const startKey = saved.trackIds[index] ?? saved.trackIds[0];
  if (!startKey) return;
  await PlaybackControls.playFromList({
    source: { type: "playlist", id: saved.id },
    trackId: startKey,
  });
}
