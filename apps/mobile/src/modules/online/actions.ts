// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { relatedTracks, type Trk0Track } from "@trk0/core";

import { getTrack } from "~/data/track/api";
import { getArtistsString } from "~/data/artist/utils";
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

/**
 * Start a radio from an online track: the seed followed by recommended
 * tracks from the built-in catalogs (album mates, same artist, similar
 * artists, recommended albums, trending chart, Audius related graph).
 * Replaces the current queue with the radio, like Spotify/YouTube Music.
 */
export async function startRadioFromTrack(trackId: string): Promise<boolean> {
  const track = await getTrack(trackId).catch(() => undefined);
  if (!track || track.source !== "youtube") return false;
  const externalId = track.externalId ?? track.id.replace(/^yt-/, "");
  const artist =
    getArtistsString(track.artists, "") || track.onlineArtist || "";
  const related = await relatedTracks(
    externalId,
    track.name,
    artist,
    track.onlineGenre ?? null,
    25,
  );
  if (related.length === 0) return false;
  const seed: Trk0Track = {
    id: externalId,
    title: track.name,
    artist,
    album: track.onlineAlbum,
    durationMs: track.duration > 0 ? track.duration * 1000 : null,
    thumbnailUrl: track.altArtwork,
    artistId: null,
    albumId: null,
    genre: track.onlineGenre ?? null,
  };
  const tracks = [seed, ...related.filter((entry) => entry.id !== seed.id)];
  await playOnlineTracks({
    tracks,
    startTrackId: seed.id,
    id: `online-track:radio:${externalId}`,
    name: `${track.name} Radio`,
  });
  return true;
}
