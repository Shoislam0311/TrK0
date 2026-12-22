// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { useNavigation } from "@react-navigation/native";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import type { Trk0SearchFilter, Trk0Track } from "@trk0/core";
import { useOnlineSearch } from "~/data/online/queries";
import { playOnlineTrack } from "../actions";

import { ContentPlaceholder } from "~/navigation/components/Placeholder";

import { FlatList } from "~/components/Base/List";
import { Button } from "~/components/Form/Button";
import { StyledText } from "~/components/Typography/StyledText";
import { cn } from "~/lib/style";
import { SearchBar } from "~/modules/search/components/SearchBar";
import { SearchResult } from "~/modules/search/components/SearchResult";

const FILTERS: Trk0SearchFilter[] = [
  "songs",
  "albums",
  "artists",
  "playlists",
];

export default function OnlineSearch() {
  const { t } = useTranslation();
  const navigation = useNavigation();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Trk0SearchFilter>("songs");
  const { isPending, isFetching, error, data } = useOnlineSearch(query, filter);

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
        searchPlaceholder={t("feat.online.searchPlaceholder")}
        setQuery={setQuery}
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
      <FlatList
        data={rows}
        keyExtractor={(item) => item.key}
        renderItem={({ item }) => (
          <SearchResult
            type={
              item.kind === "album"
                ? "album"
                : item.kind === "artist"
                  ? "artist"
                  : "track"
            }
            title={item.title}
            description={item.description}
            imageSource={item.thumbnailUrl}
            className="mb-2"
            onPress={() => {
              if (item.kind === "track" && item.track) {
                void playOnlineTrack(item.track);
              } else {
                navigation.navigate("OnlineCollection", { id: item.id });
              }
            }}
          />
        )}
        ListEmptyComponent={
          query.trim().length === 0 ? (
            <ContentPlaceholder errMsgKey="feat.online.searchPlaceholder" />
          ) : isPending || isFetching ? (
            <ContentPlaceholder isPending />
          ) : error ? (
            <ContentPlaceholder errMsg={t("err.msg.noOnline")} />
          ) : (
            <ContentPlaceholder errMsgKey="feat.online.noResults" />
          )
        }
        contentContainerClassName="pb-safe-offset-4"
      />
    </View>
  );
}
