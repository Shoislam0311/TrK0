// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { Directory, File, Paths } from "expo-file-system";
import { eq } from "drizzle-orm";

import { downloadBestTrack, resolveBestStream } from "@trk0/core";
import { getArtistsString } from "~/data/artist/utils";
import { preferenceStore } from "~/stores/Preference/store";

import { db } from "~/db";
import { tracks } from "~/db/schema";
import { getTrack } from "~/data/track/api";

export const DownloadDirectory = Paths.join(Paths.document, "downloads");

const EXTENSIONS: Record<string, string> = {
  "audio/webm": ".webm",
  "audio/mp4": ".m4a",
  "audio/mp3": ".mp3",
  "audio/mpeg": ".mp3",
};

function extensionFor(mimeType: string) {
  const base = mimeType.split(";")[0]?.trim().toLowerCase() ?? "";
  return EXTENSIONS[base] ?? ".m4a";
}

/**
 * Download an online track to app storage and remember the local file path.
 * The downloaded file becomes the preferred source on future plays.
 */
export async function downloadOnlineTrack(trackId: string) {
  const track = await getTrack(trackId);
  if (!track?.externalId) {
    throw new Error("Track is not downloadable.");
  }

  const dir = new Directory(DownloadDirectory);
  if (!dir.exists) dir.create({ intermediates: true });

  const { preferLossless, prefer320 } = preferenceStore.getState();
  const artist =
    getArtistsString(track.artists, "") || track.onlineArtist || "";
  const durationMs =
    track.duration > 0 ? Math.round(track.duration * 1000) : null;
  const stream = await resolveBestStream(
    track.externalId,
    track.name,
    artist,
    durationMs,
    preferLossless,
    prefer320,
  );
  const safeId = track.externalId.replace(/[^a-zA-Z0-9_-]/g, "");
  const destPath = `${DownloadDirectory}/${safeId}${extensionFor(stream.mimeType)}`;
  const info = await downloadBestTrack(
    track.externalId,
    track.name,
    artist,
    durationMs,
    preferLossless,
    prefer320,
    destPath,
  );

  await db
    .update(tracks)
    .set({
      downloadPath: `file://${info.path}`,
      size: info.bytes,
      format: stream.mimeType.split(";")[0]?.trim().toLowerCase() || null,
      bitrate: stream.bitrateKbps ? stream.bitrateKbps * 1000 : null,
    })
    .where(eq(tracks.id, trackId));

  return { trackId, path: info.path, bytes: info.bytes };
}

/** Returns all downloaded online tracks. */
export function getDownloadedTracks() {
  return db.query.tracks.findMany({
    where: (fields, { and, eq, isNotNull }) =>
      and(eq(fields.source, "youtube"), isNotNull(fields.downloadPath)),
    orderBy: (fields, { asc }) => asc(fields.name),
  });
}

/**
 * Download every not-yet-downloaded online track in a list.
 * Returns the number of newly downloaded and skipped tracks.
 */
export async function downloadOnlineTracks(trackIds: string[]) {
  const uniqueIds = [...new Set(trackIds)];
  if (uniqueIds.length === 0) return { downloaded: 0, skipped: 0 };

  const rows = await db.query.tracks.findMany({
    where: (fields, { and, eq, inArray }) =>
      and(eq(fields.source, "youtube"), inArray(fields.id, uniqueIds)),
    columns: { id: true, downloadPath: true },
  });

  let downloaded = 0;
  let skipped = 0;
  for (const track of rows) {
    if (track.downloadPath) {
      skipped++;
      continue;
    }
    await downloadOnlineTrack(track.id);
    downloaded++;
  }
  return { downloaded, skipped };
}

/** Remove the downloaded file and clear the local path for a track. */
export async function deleteDownloadedTrack(trackId: string) {
  const track = await getTrack(trackId);
  if (track?.downloadPath) {
    try {
      const file = new File(track.downloadPath.replace(/^file:\/\//, ""));
      if (file.exists) file.delete();
    } catch {}
  }
  await db
    .update(tracks)
    .set({ downloadPath: null })
    .where(eq(tracks.id, trackId));
}
