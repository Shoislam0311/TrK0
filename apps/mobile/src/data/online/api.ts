// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { and, eq, inArray, sql } from "drizzle-orm";

import {
  browseCollection,
  getHomeFeed,
  searchMusic,
  type Trk0HomeFeed,
  type Trk0SearchFilter,
  type Trk0Track,
} from "@trk0/core";

import { db } from "~/db";
import { onlineLists, tracks } from "~/db/schema";

import { getExcludedColumns } from "~/lib/drizzle";
import type { CommonTrack } from "../types";
import { commonTracksOrIds } from "../utils";
import { commonTrackColumns, structuredTracksView } from "../views";

/** Prefix reserved for online track ids so they never collide with local ids. */
export const OnlineTrackPrefix = "yt-";

export function onlineTrackId(videoId: string) {
  return `${OnlineTrackPrefix}${videoId}`;
}

export function isOnlineTrackId(id: string) {
  return id.startsWith(OnlineTrackPrefix);
}

//#region Catalog
export function searchOnline(
  query: string,
  filter: Trk0SearchFilter = "songs",
  limit = 20,
) {
  return searchMusic(query, filter, limit);
}

export function loadOnlineHome(
  maxSections = 12,
  maxItems = 12,
): Promise<Trk0HomeFeed> {
  return getHomeFeed(maxSections, maxItems);
}

export function loadOnlineCollection(browseId: string, limit = 100) {
  return browseCollection(browseId, limit);
}

/** Remember resolved stream quality on the track so UI can show badges. */
export async function recordStreamQuality(
  trackId: string,
  mimeType: string,
  bitrateKbps: number | null,
  genre: string | null = null,
) {
  const format = mimeType.split(";")[0]?.trim().toLowerCase() || null;
  await db
    .update(tracks)
    .set({
      format,
      bitrate: bitrateKbps ? bitrateKbps * 1000 : null,
      // Don't erase a known genre when a source doesn't report one.
      ...(genre ? { onlineGenre: genre } : {}),
    })
    .where(eq(tracks.id, trackId));
}

/** Fill in a missing track duration once the player reports the real length. */
export async function recordTrackDuration(
  trackId: string,
  durationSeconds: number,
) {
  const duration = Math.round(durationSeconds);
  if (!Number.isFinite(duration) || duration <= 0) return;
  await db
    .update(tracks)
    .set({ duration })
    .where(and(eq(tracks.id, trackId), sql`${tracks.duration} <= 0`));
}
//#endregion

//#region Track Persistence
const UpsertFields = {
  ...getExcludedColumns([
    "name",
    "onlineArtist",
    "onlineAlbum",
    "duration",
    "altArtwork",
  ]),
  // Feeds/search results with missing metadata must not erase known values.
  onlineArtist: sql`coalesce(nullif(excluded.online_artist, ''), ${tracks.onlineArtist})`,
  onlineAlbum: sql`coalesce(nullif(excluded.online_album, ''), ${tracks.onlineAlbum})`,
  onlineGenre: sql`coalesce(excluded.online_genre, ${tracks.onlineGenre})`,
  duration: sql`case when excluded.duration > 0 then excluded.duration else ${tracks.duration} end`,
};

/**
 * Insert or update online tracks in the `tracks` table without creating local
 * artist/album relations. Returns a map of provider id → app track id.
 */
export async function upsertOnlineTracks(entries: Trk0Track[]) {
  if (entries.length === 0) return new Map<string, string>();

  const now = Date.now();
  const values = entries.map((track) => ({
    id: onlineTrackId(track.id),
    name: track.title,
    externalId: track.id,
    onlineArtist: track.artist || null,
    onlineAlbum: track.album || null,
    onlineGenre: track.genre ?? null,
    source: "youtube",
    duration: Math.round((track.durationMs ?? 0) / 1000),
    size: 0,
    uri: `trk0://online/${track.id}`,
    altArtwork: track.thumbnailUrl,
    fetchedArt: true,
    addedTime: now,
    modificationTime: now,
  }));

  await db
    .insert(tracks)
    .values(values)
    .onConflictDoUpdate({ target: tracks.id, set: UpsertFields });

  return new Map(entries.map((track) => [track.id, onlineTrackId(track.id)]));
}
//#endregion

//#region Online Lists
/**
 * Persist a list of provider track ids for playback and return the app track
 * ids. Called when starting or resynchronizing an online list.
 */
function hashString(value: string) {
  let hash = 5381;
  for (let i = 0; i < value.length; i++) {
    hash = ((hash << 5) + hash + value.charCodeAt(i)) | 0;
  }
  return (hash >>> 0).toString(36);
}

export async function saveOnlineList(args: {
  id: string;
  name: string;
  tracks: Trk0Track[];
}) {
  // Keep ids bounded without colliding distinct long list identifiers.
  const id =
    args.id.length <= 240
      ? args.id
      : `${args.id.slice(0, 200)}:${hashString(args.id)}`;
  const idMap = await upsertOnlineTracks(args.tracks);
  const trackIds = args.tracks
    .map((track) => idMap.get(track.id))
    .filter((id): id is string => !!id);

  await db
    .insert(onlineLists)
    .values({
      id,
      name: args.name,
      trackIds: JSON.stringify(trackIds),
      updatedAt: Date.now(),
    })
    .onConflictDoUpdate({
      target: onlineLists.id,
      set: getExcludedColumns(["name", "trackIds", "updatedAt"]),
    });

  return { id, name: args.name, trackIds };
}

export async function getOnlineListTracks(listId: string) {
  const list = await db.query.onlineLists.findFirst({
    where: eq(onlineLists.id, listId),
  });
  if (!list) return [];

  const trackIds =
    listId === "online:downloads"
      ? (
          await db.query.tracks.findMany({
            where: (fields, { and, eq, isNotNull }) =>
              and(eq(fields.source, "youtube"), isNotNull(fields.downloadPath)),
            columns: { id: true },
            orderBy: (fields, { asc }) => asc(fields.name),
          })
        ).map((track) => track.id)
      : parseTrackIds(list.trackIds);
  if (trackIds.length === 0) return [];

  // Preserve the saved order (SQLite `IN` does not).
  const results = await db
    .select(commonTrackColumns)
    .from(structuredTracksView)
    .where(inArray(structuredTracksView.id, trackIds));

  const fetchedTracks = commonTracksOrIds<CommonTrack, false>(results, false);
  const byId = new Map(fetchedTracks.map((t) => [t.id, t]));
  return trackIds
    .map((id) => byId.get(id))
    .filter((t): t is CommonTrack => !!t);
}

export async function getOnlineListInfo(listId: string) {
  const list = await db.query.onlineLists.findFirst({
    where: eq(onlineLists.id, listId),
  });
  if (!list) return null;
  return {
    id: list.id,
    name: list.name,
    trackIds: parseTrackIds(list.trackIds),
  };
}

function parseTrackIds(raw: string) {
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((v): v is string => typeof v === "string");
    }
  } catch {}
  return [];
}
//#endregion
