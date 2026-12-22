// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import type { Trk0Track } from "@trk0/core";

import { saveOnlineList } from "~/data/online/api";
import { onlineTrackListId } from "~/data/online/queries";
import { PlaybackControls } from "~/stores/Playback/actions";

/** Persist a single online track and immediately play it. */
export async function playOnlineTrack(track: Trk0Track) {
  const listId = onlineTrackListId(track.id);
  const saved = await saveOnlineList({
    id: listId,
    name: track.title,
    tracks: [track],
  });
  await PlaybackControls.playFromList({
    source: { type: "playlist", id: listId },
    trackId: saved.trackIds[0],
  });
}
