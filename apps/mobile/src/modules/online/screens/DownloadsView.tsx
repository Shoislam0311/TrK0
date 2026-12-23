// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { useNavigation } from "@react-navigation/native";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { deleteDownloadedTrack } from "~/data/online/downloads";
import {
  useDownloadedPlaylists,
  useDownloadedTracks,
  useLibraryGroups,
} from "~/data/online/library";
import { playLibraryTracks } from "../libraryPlayback";

import { FlatList } from "~/components/Base/List";
import { Button } from "~/components/Form/Button";
import { IconButton } from "~/components/Form/Button/Icon";
import { Modal, ModalActions } from "~/components/Modal";
import { StyledText, TStyledText } from "~/components/Typography/StyledText";
import { ContentPlaceholder } from "~/navigation/components/Placeholder";
import { SearchResult } from "~/modules/search/components/SearchResult";
import { abbreviateSize } from "~/utils/number";
import { cn } from "~/lib/style";

const Tabs = ["songs", "artists", "genres", "playlists"] as const;
type DownloadTab = (typeof Tabs)[number];

export default function Downloads() {
  const { t } = useTranslation();
  const navigation = useNavigation();
  const qc = useQueryClient();
  const [activeTab, setActiveTab] = useState<DownloadTab>("songs");
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);

  const downloads = useDownloadedTracks();
  const artists = useLibraryGroups("artist", "downloaded");
  const genres = useLibraryGroups("genre", "downloaded");
  const playlists = useDownloadedPlaylists();

  const removeDownload = async (trackId: string) => {
    await deleteDownloadedTrack(trackId);
    qc.invalidateQueries({ queryKey: ["online", "downloads"] });
    qc.invalidateQueries({ queryKey: ["online", "library"] });
  };

  const totalBytes = downloads.data?.reduce(
    (sum, track) => sum + (track.size ?? 0),
    0,
  );
  const groupsOf = activeTab === "artists" ? artists : genres;
  const groupKind = activeTab === "artists" ? "artist" : "genre";

  return (
    <>
      <View className="shrink grow gap-3 p-4 pt-safe">
        <View className="flex-row gap-1.5">
          {Tabs.map((tab) => {
            const selected = activeTab === tab;
            const label = t(
              tab === "songs"
                ? "feat.online.songs"
                : tab === "artists"
                  ? "term.artists"
                  : tab === "genres"
                    ? "term.genres"
                    : "term.playlists",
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
            data={downloads.data}
            keyExtractor={(item) => item.id}
            ListHeaderComponent={
              downloads.data && downloads.data.length > 0 ? (
                <View className="mb-3 flex-row items-center justify-between px-1">
                  <StyledText dim className="text-xs">
                    {t("plural.track", { count: downloads.data.length })}
                  </StyledText>
                  <StyledText dim className="text-xs">
                    {abbreviateSize(totalBytes ?? 0)}
                  </StyledText>
                </View>
              ) : undefined
            }
            renderItem={({ item }) => (
              <SearchResult
                type="track"
                title={item.name}
                description={[item.onlineArtist, item.onlineAlbum]
                  .filter(Boolean)
                  .join(" • ")}
                imageSource={item.altArtwork}
                className="mb-2"
                onPress={() =>
                  playLibraryTracks(
                    "online:downloads",
                    "Downloads",
                    downloads.data ?? [],
                    item.id,
                  )
                }
                Trailing={
                  <IconButton
                    icon="delete"
                    accessibilityLabel={t("feat.online.removeDownload")}
                    onPress={() => setPendingDelete(item.id)}
                  />
                }
              />
            )}
            ListEmptyComponent={
              <ContentPlaceholder
                isPending={downloads.isPending}
                errMsgKey="feat.online.emptyDownloads"
              />
            }
            contentContainerClassName="pb-safe-offset-4"
          />
        ) : activeTab === "playlists" ? (
          <FlatList
            data={playlists.data}
            keyExtractor={(item) => item.id}
            renderItem={({ item }) => (
              <SearchResult
                type="playlist"
                title={item.name}
                description={t("plural.track", { count: item.trackCount })}
                imageSource={item.artwork}
                className="mb-2"
                onPress={() => navigation.navigate("Playlist", { id: item.id })}
              />
            )}
            ListEmptyComponent={
              <ContentPlaceholder
                isPending={playlists.isPending}
                errMsgKey="feat.online.emptyPlaylists"
              />
            }
            contentContainerClassName="pb-safe-offset-4"
          />
        ) : (
          <FlatList
            data={groupsOf.data}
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
                    downloadedOnly: true,
                  })
                }
              />
            )}
            ListEmptyComponent={
              <ContentPlaceholder
                isPending={groupsOf.isPending}
                errMsgKey="feat.online.emptyDownloads"
              />
            }
            contentContainerClassName="pb-safe-offset-4"
          />
        )}
      </View>

      <Modal
        visible={pendingDelete !== null}
        onClose={() => setPendingDelete(null)}
      >
        <TStyledText
          textKey="feat.online.removeDownload"
          style={{ fontSize: 18 }}
        />
        <StyledText dim style={{ fontSize: 14 }}>
          {t("feat.online.removeDownloadConfirm")}
        </StyledText>
        <ModalActions
          topAction={{
            textKey: "form.confirm",
            onPress: () => {
              if (pendingDelete) void removeDownload(pendingDelete);
              setPendingDelete(null);
            },
          }}
          bottomAction={{
            textKey: "form.cancel",
            onPress: () => setPendingDelete(null),
          }}
        />
      </Modal>
    </>
  );
}
