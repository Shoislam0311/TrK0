// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import type { Trk0Track } from "@trk0/core";

import { saveOnlineList } from "~/data/online/api";
import { onlineTrackListId } from "~/data/online/queries";
import { PlaybackControls } from "~/stores/Playback/actions";

/** Persist a list and start playback at `startTrackId`. */
export async function playOnlineTracks(args: {
  tracks: Trk0Track[];
  startTrackId: string;
  id: string;
  name: string;
}) {
  if (args.tracks.length === 0) return;
  const saved = await saveOnlineList({
    id: args.id,
    name: args.name,
    tracks: args.tracks,
  });
  const index = Math.max(
    0,
    args.tracks.findIndex((track) => track.id === args.startTrackId),
  );
  // Resolve with the IDs that were just persisted: `playFromList` re-reads the
  // saved list from SQLite and matches the exact key we pass here.
  const startKey = saved.trackIds[index] ?? saved.trackIds[0];
  if (!startKey) return;
  await PlaybackControls.playFromList({
    source: { type: "playlist", id: saved.id },
    trackId: startKey,
  });
}

/** Persist a single online track and immediately play it. */
export async function playOnlineTrack(track: Trk0Track) {
  const listId = onlineTrackListId(track.id);
  await playOnlineTracks({
    tracks: [track],
    startTrackId: track.id,
    id: listId,
    name: track.title,
  });
}
