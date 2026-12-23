// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { useNavigation } from "@react-navigation/native";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { useHistory, useLibraryGroups } from "~/data/online/library";
import { playLibraryTracks } from "../libraryPlayback";

import { FlatList } from "~/components/Base/List";
import { Button } from "~/components/Form/Button";
import { StyledText } from "~/components/Typography/StyledText";
import { ContentPlaceholder } from "~/navigation/components/Placeholder";
import { SearchResult } from "~/modules/search/components/SearchResult";
import { cn } from "~/lib/style";

const Tabs = ["songs", "artists", "genres"] as const;
type HistoryTab = (typeof Tabs)[number];

export default function History() {
  const { t } = useTranslation();
  const navigation = useNavigation();
  const [activeTab, setActiveTab] = useState<HistoryTab>("songs");
  const history = useHistory();
  const artists = useLibraryGroups("artist", "listened");
  const genres = useLibraryGroups("genre", "listened");

  const groupKind = activeTab === "artists" ? "artist" : "genre";
  const groups = activeTab === "artists" ? artists : genres;

  return (
    <View className="shrink grow gap-3 p-4 pt-safe">
      <View className="flex-row gap-1.5">
        {Tabs.map((tab) => {
          const selected = activeTab === tab;
          const label = t(
            tab === "songs"
              ? "feat.online.songs"
              : tab === "artists"
                ? "term.artists"
                : "term.genres",
          );
          return (
            <Button
              key={tab}
              onPress={() => setActiveTab(tab)}
              disabled={selected}
              className={cn(
                "min-h-0 flex-1 rounded-sm px-2 py-1.5 disabled:opacity-100",
                { "bg-primary": selected },
              )}
            >
              <StyledText
                bold
                className={cn("text-xs", { "text-onPrimary": selected })}
              >
                {label.toLocaleUpperCase()}
              </StyledText>
            </Button>
          );
        })}
      </View>

      {activeTab === "songs" ? (
        <FlatList
          data={history.data}
          keyExtractor={(item) => item.track.id}
          ListHeaderComponent={
            history.data && history.data.length > 0 ? (
              <StyledText dim className="mb-3 px-1 text-xs">
                {t("plural.track", { count: history.data.length })}
              </StyledText>
            ) : undefined
          }
          renderItem={({ item }) => (
            <SearchResult
              type="track"
              title={item.track.name}
              description={[
                [item.track.onlineArtist, item.track.onlineAlbum]
                  .filter(Boolean)
                  .join(" • "),
                t("feat.online.playCount", { count: item.playCount }),
              ]
                .filter(Boolean)
                .join("  ·  ")}
              imageSource={item.track.altArtwork}
              className="mb-2"
              onPress={() =>
                playLibraryTracks(
                  "online:history",
                  "History",
                  (history.data ?? []).map((entry) => entry.track),
                  item.track.id,
                )
              }
            />
          )}
          ListEmptyComponent={
            <ContentPlaceholder
              isPending={history.isPending}
              errMsgKey="feat.online.emptyHistory"
            />
          }
          contentContainerClassName="pb-safe-offset-4"
        />
      ) : (
        <FlatList
          data={groups.data}
          keyExtractor={(item) => item.name}
          renderItem={({ item }) => (
            <SearchResult
              type={groupKind}
              title={item.name}
              description={t("plural.track", { count: item.trackCount })}
              imageSource={item.artwork}
              className="mb-2"
              onPress={() =>
                navigation.navigate("OnlineGroup", {
                  kind: groupKind,
                  value: item.name,
                })
              }
            />
          )}
          ListEmptyComponent={
            <ContentPlaceholder
              isPending={groups.isPending}
              errMsgKey="feat.online.emptyHistory"
            />
          }
          contentContainerClassName="pb-safe-offset-4"
        />
      )}
    </View>
  );
}
