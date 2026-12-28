// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { Directory, File, Paths } from "expo-file-system";
import { eq } from "drizzle-orm";

import {
  downloadBestTrack,
  embedLyrics,
  resolveDownloadStream,
} from "@trk0/core";
import { getArtistsString } from "~/data/artist/utils";
import { preferenceStore } from "~/stores/Preference/store";
import { getEffectiveSource } from "~/modules/online/sourceSettings";
import { getOrFetchTrackLyrics } from "~/modules/lyric/helpers/fetchTrackLyrics";

import { db } from "~/db";
import { tracks } from "~/db/schema";
import { getTrack } from "~/data/track/api";

export const DownloadDirectory = Paths.join(Paths.document, "downloads");

const EXTENSIONS: Record<string, string> = {
  "audio/webm": ".webm",
  "audio/mp4": ".m4a",
  "audio/mp3": ".mp3",
  "audio/mpeg": ".mp3",
  "audio/flac": ".flac",
  "audio/ogg": ".ogg",
};

function extensionFor(mimeType: string) {
  const base = mimeType.split(";")[0]?.trim().toLowerCase() ?? "";
  return EXTENSIONS[base] ?? ".m4a";
}

/** Downloads in flight, so double taps don't run the same download twice. */
const inFlightDownloads = new Map<string, Promise<DownloadedTrack>>();

type DownloadedTrack = { trackId: string; path: string; bytes: number };

/**
 * Download an online track to app storage and remember the local file path.
 * The downloaded file becomes the preferred source on future plays.
 */
export function downloadOnlineTrack(trackId: string): Promise<DownloadedTrack> {
  const existing = inFlightDownloads.get(trackId);
  if (existing) return existing;
  const promise = downloadOnlineTrackInner(trackId).finally(() => {
    inFlightDownloads.delete(trackId);
  });
  inFlightDownloads.set(trackId, promise);
  return promise;
}

async function downloadOnlineTrackInner(
  trackId: string,
): Promise<DownloadedTrack> {
  const track = await getTrack(trackId);
  if (!track?.externalId) {
    throw new Error("Track is not downloadable.");
  }

  const dir = new Directory(DownloadDirectory);
  if (!dir.exists) dir.create({ intermediates: true });

  const { prefer320 } = preferenceStore.getState();
  const source = getEffectiveSource(track.id);
  const sourceOverride = source === "auto" ? null : source;
  const artist =
    getArtistsString(track.artists, "") || track.onlineArtist || "";
  const durationMs =
    track.duration > 0 ? Math.round(track.duration * 1000) : null;
  const stream = await resolveDownloadStream(
    track.externalId,
    track.name,
    artist,
    durationMs,
    false,
    prefer320,
    sourceOverride,
  );
  const safeId = track.externalId.replace(/[^a-zA-Z0-9_-]/g, "");
  const destPath = `${DownloadDirectory}/${safeId}${extensionFor(stream.mimeType)}`;
  // The Rust downloader expects a filesystem path, not a `file://` URI.
  const destFsPath = destPath.replace(/^file:\/\//, "");
  // Fetch lyrics while the audio downloads, then embed them in the file.
  const lyricsPromise = getOrFetchTrackLyrics(track).catch((err) => {
    console.log("[Downloads] Lyric lookup failed.", err);
    return null;
  });
  const info = await downloadBestTrack(
    track.externalId,
    track.name,
    artist,
    durationMs,
    false,
    prefer320,
    destFsPath,
    sourceOverride,
  );

  const lyrics = await lyricsPromise;
  if (lyrics) {
    try {
      await embedLyrics(destFsPath, lyrics);
    } catch (err) {
      console.log(
        "[Downloads] Could not embed lyrics in downloaded file.",
        err,
      );
    }
  }
  // `File` needs a `file://` URI; `destPath` already is one.
  const bytes = new File(destPath).size ?? info.bytes;

  await db
    .update(tracks)
    .set({
      downloadPath: `file://${info.path}`,
      size: bytes,
      format: stream.mimeType.split(";")[0]?.trim().toLowerCase() || null,
      bitrate: stream.bitrateKbps ? stream.bitrateKbps * 1000 : null,
      ...(stream.genre ? { onlineGenre: stream.genre } : {}),
    })
    .where(eq(tracks.id, trackId));

  return { trackId, path: info.path, bytes };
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
  if (uniqueIds.length === 0) return { downloaded: 0, skipped: 0, failed: 0 };

  const rows = await db.query.tracks.findMany({
    where: (fields, { and, eq, inArray }) =>
      and(eq(fields.source, "youtube"), inArray(fields.id, uniqueIds)),
    columns: { id: true, downloadPath: true },
  });

  const rowsById = new Map(rows.map((track) => [track.id, track]));
  let downloaded = 0;
  let skipped = 0;
  let failed = 0;
  for (const trackId of uniqueIds) {
    const track = rowsById.get(trackId);
    if (!track) {
      // Unknown or non-online ids count as failures instead of vanishing.
      failed++;
      continue;
    }
    if (track.downloadPath) {
      skipped++;
      continue;
    }
    try {
      await downloadOnlineTrack(trackId);
      downloaded++;
    } catch (err) {
      failed++;
      console.log(`[Downloads] Failed to download ${trackId}.`, err);
    }
  }
  return { downloaded, skipped, failed };
}

/** Remove the downloaded file and clear the local path for a track. */
export async function deleteDownloadedTrack(trackId: string) {
  const track = await getTrack(trackId);
  if (track?.downloadPath) {
    try {
      const file = new File(track.downloadPath);
      if (file.exists) file.delete();
    } catch {}
  }
  await db
    .update(tracks)
    .set({ downloadPath: null, format: null, bitrate: null, size: 0 })
    .where(eq(tracks.id, trackId));
}
