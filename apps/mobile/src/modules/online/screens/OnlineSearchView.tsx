// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import type { StaticScreenProps } from "@react-navigation/native";
import { useNavigation } from "@react-navigation/native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { toast } from "@missingcore/ui/toast";

import type { Trk0SearchFilter, Trk0Track } from "@trk0/core";
import { upsertOnlineTracks } from "~/data/online/api";
import {
  downloadOnlineTrack,
  getDownloadedTracks,
} from "~/data/online/downloads";
import { useOnlineSearch } from "~/data/online/queries";
import { playOnlineTracks } from "../actions";

import { useBottomActionsOffset } from "~/navigation/components/BottomActions/useBottomActions";
import { ContentPlaceholder } from "~/navigation/components/Placeholder";
import { OfflineScreen } from "~/navigation/components/OfflineScreen";

import { FlatList } from "~/components/Base/List";
import { Button } from "~/components/Form/Button";
import { IconButton } from "~/components/Form/Button/Icon";
import { StyledText } from "~/components/Typography/StyledText";
import { cn } from "~/lib/style";
import { SearchBar } from "~/modules/search/components/SearchBar";
import { SearchResult } from "~/modules/search/components/SearchResult";

const FILTERS: Trk0SearchFilter[] = ["songs", "albums", "artists", "playlists"];

type Props = StaticScreenProps<
  | {
      initialQuery?: string;
      initialFilter?: Trk0SearchFilter;
    }
  | undefined
>;

export default function OnlineSearch({ route }: Props) {
  const { t } = useTranslation();
  const navigation = useNavigation();
  const qc = useQueryClient();
  const bottomOffset = useBottomActionsOffset();
  const [query, setQuery] = useState(route?.params?.initialQuery ?? "");
  const [filter, setFilter] = useState<Trk0SearchFilter>(
    route?.params?.initialFilter ?? "songs",
  );
  // React Navigation keeps this screen mounted; sync when a new search is
  // requested (e.g. tapping an artist from Now Playing).
  const paramQuery = route?.params?.initialQuery;
  const paramFilter = route?.params?.initialFilter;
  useEffect(() => {
    if (paramQuery !== undefined) setQuery(paramQuery);
    if (paramFilter !== undefined) setFilter(paramFilter);
  }, [paramQuery, paramFilter]);
  const [downloadingIds, setDownloadingIds] = useState<string[]>([]);
  const { isPending, isFetching, error, data, refetch } = useOnlineSearch(
    query,
    filter,
  );
  // Same cache entry as `DownloadsView`, so the check state stays in sync.
  const downloads = useQuery({
    queryKey: ["online", "downloads"],
    queryFn: getDownloadedTracks,
    staleTime: 60_000,
  });
  const downloadedExternalIds = useMemo(
    () =>
      new Set(
        (downloads.data ?? []).map((entry) => entry.externalId).filter(Boolean),
      ),
    [downloads.data],
  );

  const downloadTrack = async (track: Trk0Track) => {
    setDownloadingIds((prev) => [...prev, track.id]);
    toast.t("feat.online.downloading");
    try {
      const idMap = await upsertOnlineTracks([track]);
      const trackId = idMap.get(track.id);
      if (trackId) {
        await downloadOnlineTrack(trackId);
        toast.t("feat.online.downloaded");
        qc.invalidateQueries({ queryKey: ["online", "downloads"] });
        qc.invalidateQueries({ queryKey: ["online", "library"] });
      } else {
        toast.tError("feat.online.downloadFailed");
      }
    } catch {
      toast.tError("feat.online.downloadFailed");
    }
    setDownloadingIds((prev) => prev.filter((id) => id !== track.id));
  };

  const rows: Array<{
    key: string;
    kind: "track" | "album" | "artist" | "playlist";
    id: string;
    title: string;
    description: string;
    thumbnailUrl: string | null;
    track: Trk0Track | null;
  }> =
    filter === "songs"
      ? (data?.tracks ?? []).map((track) => ({
          key: `t-${track.id}`,
          kind: "track" as const,
          id: track.id,
          title: track.title,
          description: [track.artist, track.album].filter(Boolean).join(" • "),
          thumbnailUrl: track.thumbnailUrl,
          track,
        }))
      : filter === "albums"
        ? (data?.albums ?? []).map((album) => ({
            key: `a-${album.id}`,
            kind: "album" as const,
            id: album.id,
            title: album.title,
            description: [album.artist, album.year].filter(Boolean).join(" • "),
            thumbnailUrl: album.thumbnailUrl,
            track: null,
          }))
        : filter === "artists"
          ? (data?.artists ?? []).map((artist) => ({
              key: `ar-${artist.id}`,
              kind: "artist" as const,
              id: artist.id,
              title: artist.name,
              description: artist.subtitle ?? "",
              thumbnailUrl: artist.thumbnailUrl,
              track: null,
            }))
          : (data?.playlists ?? []).map((playlist) => ({
              key: `p-${playlist.id}`,
              kind: "playlist" as const,
              id: playlist.id,
              title: playlist.title,
              description: playlist.author ?? "",
              thumbnailUrl: playlist.thumbnailUrl,
              track: null,
            }));

  return (
    <View className="shrink grow gap-3 px-4 pt-safe">
      <SearchBar
        key={`${paramQuery ?? ""}:${paramFilter ?? ""}`}
        searchPlaceholder={t("feat.online.searchPlaceholder")}
        setQuery={setQuery}
        value={query}
        isEmpty={query === ""}
        autoFocus
      />
      <View className="flex-row gap-1.5">
        {FILTERS.map((option) => {
          const selected = filter === option;
          return (
            <Button
              key={option}
              onPress={() => setFilter(option)}
              disabled={selected}
              className={cn(
                "min-h-0 rounded-sm px-3 py-1.5 disabled:opacity-100",
                { "bg-primary": selected },
              )}
            >
              <StyledText
                bold
                className={cn("text-xs", { "text-onPrimary": selected })}
              >
                {option.toLocaleUpperCase()}
              </StyledText>
            </Button>
          );
        })}
      </View>
      {error && query.trim().length > 0 ? (
        <OfflineScreen onRetry={() => void refetch()} />
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(item) => item.key}
          renderItem={({ item }) => {
            const isDownloading =
              item.track !== null && downloadingIds.includes(item.track.id);
            const isDownloaded =
              item.track !== null && downloadedExternalIds.has(item.track.id);
            return (
              <SearchResult
                type={
                  item.kind === "album"
                    ? "album"
                    : item.kind === "artist"
                      ? "artist"
                      : item.kind === "playlist"
                        ? "playlist"
                        : "track"
                }
                title={item.title}
                description={item.description}
                imageSource={item.thumbnailUrl}
                className="mb-2"
                onPress={() => {
                  if (item.kind === "track" && item.track) {
                    void playOnlineTracks({
                      tracks: data?.tracks ?? [],
                      startTrackId: item.id,
                      id: `online-search:${filter}:${query.trim()}`,
                      name: t("feat.online.search"),
                    });
                  } else {
                    navigation.navigate("OnlineCollection", { id: item.id });
                  }
                }}
                Trailing={
                  item.kind === "track" && item.track ? (
                    <IconButton
                      icon={isDownloaded ? "check" : "mobile-arrow-down"}
                      accessibilityLabel={t("feat.online.download")}
                      disabled={isDownloading || isDownloaded}
                      onPress={() => void downloadTrack(item.track!)}
                    />
                  ) : undefined
                }
              />
            );
          }}
          ListEmptyComponent={
            query.trim().length === 0 ? (
              <ContentPlaceholder errMsgKey="feat.online.searchPlaceholder" />
            ) : isPending || isFetching ? (
              <ContentPlaceholder isPending />
            ) : (
              <ContentPlaceholder errMsgKey="feat.online.noResults" />
            )
          }
          contentContainerStyle={{ paddingBottom: bottomOffset }}
        />
      )}
    </View>
  );
}
