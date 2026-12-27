// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { useQuery } from "@tanstack/react-query";

import type { Trk0Track } from "@trk0/core";

import { db } from "~/db";
import type { tracks } from "~/db/schema";
import { tracksPlayEvents } from "~/db/schema";

import { getDownloadedTracks } from "./downloads";

export type LibraryGroupKind = "artist" | "genre";
export type LibraryTrack = typeof tracks.$inferSelect;
export type LibraryGroup = {
  name: string;
  trackCount: number;
  artwork: string | null;
};
export type LibraryPlaylist = {
  id: string;
  name: string;
  artwork: string | null;
  trackCount: number;
};
export type HistoryEntry = {
  track: LibraryTrack;
  lastPlayed: number;
  playCount: number;
};

/** Convert a stored online library row back into a provider track. */
export function libraryTrackToTrk0(track: LibraryTrack): Trk0Track {
  return {
    id: track.externalId ?? track.id.replace(/^yt-/, ""),
    title: track.name,
    artist: track.onlineArtist ?? "",
    album: track.onlineAlbum,
    durationMs: track.duration > 0 ? track.duration * 1000 : null,
    thumbnailUrl: track.altArtwork,
    artistId: null,
    albumId: null,
    genre: track.onlineGenre ?? null,
  };
}

/** Group tracks into artist/genre cards sorted by track count then name. */
export function buildLibraryGroups(
  rows: ReadonlyArray<LibraryTrack>,
  kind: LibraryGroupKind,
): LibraryGroup[] {
  const groups = new Map<string, LibraryGroup>();
  for (const track of rows) {
    const name = (
      kind === "artist" ? track.onlineArtist : track.onlineGenre
    )?.trim();
    if (!name) continue;
    const existing = groups.get(name);
    if (existing) {
      existing.trackCount++;
      if (!existing.artwork) existing.artwork = track.altArtwork;
    } else {
      groups.set(name, {
        name,
        trackCount: 1,
        artwork: track.altArtwork,
      });
    }
  }
  return [...groups.values()].sort(
    (a, b) => b.trackCount - a.trackCount || a.name.localeCompare(b.name),
  );
}

/** Summarize playlists that contain at least one downloaded online track. */
export function summarizeDownloadedPlaylists(
  rows: ReadonlyArray<{
    name: string;
    artwork: string | null;
    tracksToPlaylists: ReadonlyArray<{
      track: {
        source: string;
        downloadPath: string | null;
        altArtwork: string | null;
      } | null;
    }>;
  }>,
): LibraryPlaylist[] {
  return rows
    .map((playlist) => {
      const downloaded = playlist.tracksToPlaylists
        .map((relation) => relation.track)
        .filter(
          (track): track is NonNullable<typeof track> =>
            track?.source === "youtube" && track.downloadPath !== null,
        );
      return {
        id: playlist.name,
        name: playlist.name,
        artwork:
          playlist.artwork ??
          downloaded.find((track) => track.altArtwork)?.altArtwork ??
          null,
        trackCount: downloaded.length,
      };
    })
    .filter((playlist) => playlist.trackCount > 0);
}

async function getListenedTrackIds() {
  const rows = await db
    .selectDistinct({ trackId: tracksPlayEvents.trackId })
    .from(tracksPlayEvents);
  return rows.map((entry) => entry.trackId);
}

/** Downloaded online tracks, newest local metadata included. */
export function useDownloadedTracks() {
  return useQuery({
    queryKey: ["online", "downloads"],
    queryFn: getDownloadedTracks,
    staleTime: 30_000,
  });
}

/** Playlists containing at least one downloaded online track. */
export function useDownloadedPlaylists() {
  return useQuery({
    queryKey: ["online", "library", "downloads", "playlists"],
    queryFn: async (): Promise<LibraryPlaylist[]> => {
      const rows = await db.query.playlists.findMany({
        with: { tracksToPlaylists: { with: { track: true } } },
        orderBy: (fields, { asc }) => asc(fields.name),
      });

      return summarizeDownloadedPlaylists(rows);
    },
    staleTime: 30_000,
  });
}

/** Listened online tracks, newest first with play counts. */
export function useHistory() {
  return useQuery({
    queryKey: ["online", "library", "history"],
    queryFn: async (): Promise<HistoryEntry[]> => {
      const events = await db.query.tracksPlayEvents.findMany({
        columns: { trackId: true, playedAt: true },
      });
      if (events.length === 0) return [];

      const aggregated = new Map<
        string,
        { lastPlayed: number; playCount: number }
      >();
      for (const event of events) {
        const existing = aggregated.get(event.trackId);
        if (existing) {
          existing.playCount++;
          existing.lastPlayed = Math.max(existing.lastPlayed, event.playedAt);
        } else {
          aggregated.set(event.trackId, {
            lastPlayed: event.playedAt,
            playCount: 1,
          });
        }
      }

      const trackRows = await db.query.tracks.findMany({
        where: (fields, { and, eq, inArray }) =>
          and(
            eq(fields.source, "youtube"),
            inArray(fields.id, [...aggregated.keys()]),
          ),
      });
      const byId = new Map(trackRows.map((track) => [track.id, track]));

      return [...aggregated.entries()]
        .filter(([trackId]) => byId.has(trackId))
        .sort(([, a], [, b]) => b.lastPlayed - a.lastPlayed)
        .map(([trackId, stats]) => ({
          track: byId.get(trackId)!,
          ...stats,
        }));
    },
    staleTime: 30_000,
  });
}

/** Artists/genres derived from downloaded and/or listened online tracks. */
export function useLibraryGroups(
  kind: LibraryGroupKind,
  mode: "all" | "downloaded" | "listened",
) {
  return useQuery({
    queryKey: ["online", "library", "groups", kind, mode],
    queryFn: async (): Promise<LibraryGroup[]> => {
      let rows: LibraryTrack[] = [];
      if (mode === "downloaded") {
        rows = await getDownloadedTracks();
      } else {
        const listenedIds =
          mode === "listened" ? await getListenedTrackIds() : null;
        let trackIds: string[];
        if (listenedIds) {
          trackIds = listenedIds;
        } else {
          const [downloaded, listened] = await Promise.all([
            getDownloadedTracks(),
            getListenedTrackIds(),
          ]);
          trackIds = [
            ...new Set([...downloaded.map((track) => track.id), ...listened]),
          ];
        }

        if (trackIds.length > 0) {
          rows = await db.query.tracks.findMany({
            where: (fields, { and, eq, inArray }) =>
              and(eq(fields.source, "youtube"), inArray(fields.id, trackIds)),
          });
        }
      }

      return buildLibraryGroups(rows, kind);
    },
    staleTime: 30_000,
  });
}

/** Online tracks matching an artist or genre. */
export async function getGroupTracks(
  kind: LibraryGroupKind,
  value: string,
  downloadedOnly = false,
) {
  return db.query.tracks.findMany({
    where: (fields, { and, eq, isNotNull }) =>
      and(
        eq(fields.source, "youtube"),
        kind === "artist"
          ? eq(fields.onlineArtist, value)
          : eq(fields.onlineGenre, value),
        ...(downloadedOnly ? [isNotNull(fields.downloadPath)] : []),
      ),
    orderBy: (fields, { asc }) => asc(fields.name),
  });
}

export function useGroupTracks(
  kind: LibraryGroupKind,
  value: string,
  downloadedOnly = false,
) {
  return useQuery({
    queryKey: ["online", "library", "group", kind, value, downloadedOnly],
    queryFn: () => getGroupTracks(kind, value, downloadedOnly),
    staleTime: 30_000,
  });
}
