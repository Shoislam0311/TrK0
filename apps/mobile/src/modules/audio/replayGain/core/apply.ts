// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { getR128Gain } from "@missingcore/react-native-metadata-retriever";
import { resolveBestStream } from "@trk0/core";
import type { Track as AddTrack } from "react-native-audio-browser";

import type { Track } from "~/data/track/types";
import { getArtistsString } from "~/data/artist/utils";
import { recordStreamQuality } from "~/data/online/api";
import { playbackStore } from "~/stores/Playback/store";
import { preferenceStore } from "~/stores/Preference/store";
import { getEffectiveSource } from "~/modules/online/sourceSettings";

import { getImageUri, PlaceholderImageFile } from "~/lib/file-system";
import { getSafeUri } from "~/utils/string";
import { isNumber } from "~/utils/validation";

//! Only `applyReplayGainToTrack()` should be exported from this file to
//! minimize the risk of circular dependencies.

/** Returns a playable URI for a track: downloaded file or resolved stream. */
async function resolveTrackUri(track: Track) {
  if (track.source !== "youtube") return track.uri;
  if (track.downloadPath) {
    try {
      const { File } = await import("expo-file-system");
      // Expo File expects a `file://` URI (same form stored in the DB).
      const file = new File(track.downloadPath);
      if (file.exists) return track.downloadPath;
    } catch {}
  }
  if (!track.externalId) throw new Error("Online track has no provider id.");
  const trackId = track.externalId;
  const { prefer320 } = preferenceStore.getState();
  const source = getEffectiveSource(track.id);
  // Signed-in YouTube Music resolves first; otherwise JioSaavn, Audius and
  // SoundCloud resolve on-device with anonymous YouTube as a last resort.
  // A per-track override (or the global default) forces one enabled source.
  const stream = await resolveBestStream(
    trackId,
    track.name,
    getArtistsString(track.artists, ""),
    isNumber(track.duration) ? Math.round(track.duration * 1000) : null,
    false,
    prefer320,
    source === "auto" ? null : source,
  );
  // Cache codec/bitrate/genre metadata for quality badges once resolved.
  if (!track.format || !track.bitrate || !track.onlineGenre) {
    void recordStreamQuality(
      track.id,
      stream.mimeType,
      stream.bitrateKbps,
      stream.genre,
    ).catch(() => {});
  }
  return stream.url;
}

async function applyTrack(track: Track, apply: boolean): Promise<AddTrack> {
  const { preAmpWTags, preAmpWOTags } = playbackStore.getState();
  const isStream = track.source === "youtube";
  const src = await resolveTrackUri(track);

  let replayGain: number | null = null;
  try {
    if (apply && !isStream) replayGain = await getR128Gain(src);
  } catch {}
  const finalDB = isNumber(replayGain)
    ? replayGain + preAmpWTags
    : preAmpWOTags;

  return {
    src: getSafeUri(src),
    artwork: getImageUri(track.artwork) || PlaceholderImageFile,
    title: track.name,
    artist: getArtistsString(track.artists, "No Artist"),
    album: track.albumName || undefined,
    duration: track.duration,
    replayGain: finalDB,
  } satisfies AddTrack;
}

/** Returns a formatted Track object that AudioBrowser uses. */
export async function applyReplayGainToTrack(track: Track, apply = true) {
  try {
    return await applyTrack(track, apply);
  } catch (err) {
    // Stream resolution failed; surface a helpful message to callers/toasts.
    throw new Error(
      err instanceof Error
        ? `Could not resolve stream: ${err.message}`
        : "Could not resolve stream.",
    );
  }
}
