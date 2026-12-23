// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { queryOptions, useQuery } from "@tanstack/react-query";

import type { Trk0SearchFilter } from "@trk0/core";
import {
  loadOnlineCollection,
  loadOnlineHome,
  saveOnlineList,
  searchOnline,
} from "./api";

export const OnlineListPrefix = "online:";
export const OnlineTrackListPrefix = "online-track:";

export function onlineCollectionListId(browseId: string) {
  return `${OnlineListPrefix}${browseId}`;
}

export function onlineTrackListId(videoId: string) {
  return `${OnlineTrackListPrefix}${videoId}`;
}

export function useOnlineSearch(
  query: string,
  filter: Trk0SearchFilter = "songs",
) {
  const trimmed = query.trim();
  return useQuery({
    queryKey: ["online", "search", filter, trimmed],
    queryFn: () => searchOnline(trimmed, filter, 30),
    enabled: trimmed.length > 0,
    staleTime: 5 * 60 * 1000,
  });
}

export function useOnlineHome() {
  return useQuery({
    queryKey: ["online", "home"],
    queryFn: () => loadOnlineHome(12, 12),
    staleTime: 10 * 60 * 1000,
  });
}

/** Top songs from YouTube Music charts, used to fill the online feed. */
export function useOnlineCharts(enabled = true) {
  return useQuery({
    queryKey: ["online", "charts"],
    queryFn: () => loadOnlineCollection("FEmusic_charts", 30),
    staleTime: 10 * 60 * 1000,
    enabled,
  });
}

export function onlineCollectionQuery(browseId: string) {
  return queryOptions({
    queryKey: ["online", "collection", browseId],
    queryFn: async () => {
      const collection = await loadOnlineCollection(browseId, 100);
      const saved = await saveOnlineList({
        id: onlineCollectionListId(browseId),
        name: collection.title,
        tracks: collection.tracks,
      });
      return { collection, listId: saved.id, trackIds: saved.trackIds };
    },
    staleTime: 5 * 60 * 1000,
  });
}

export function useOnlineCollection(browseId: string) {
  return useQuery(onlineCollectionQuery(browseId));
}
