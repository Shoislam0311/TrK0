// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import {
  deleteDownloadedTrack,
  getDownloadedTracks,
} from "~/data/online/downloads";
import { saveOnlineList } from "~/data/online/api";
import { PlaybackControls } from "~/stores/Playback/actions";

import { FlatList } from "~/components/Base/List";
import { IconButton } from "~/components/Form/Button/Icon";
import { Modal, ModalActions } from "~/components/Modal";
import { StyledText, TStyledText } from "~/components/Typography/StyledText";
import { ContentPlaceholder } from "~/navigation/components/Placeholder";
import { SearchResult } from "~/modules/search/components/SearchResult";
import { getTrackBadges } from "~/modules/media/components/TrackBadges";
import { abbreviateSize } from "~/utils/number";

export default function Downloads() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const { isPending, data } = useQuery({
    queryKey: ["online", "downloads"],
    queryFn: getDownloadedTracks,
    gcTime: 0,
    staleTime: 0,
  });

  const removeDownload = async (trackId: string) => {
    await deleteDownloadedTrack(trackId);
    qc.invalidateQueries({ queryKey: ["online", "downloads"] });
  };

  const playDownloaded = async (trackId: string) => {
    if (!data) return;
    // Persist the downloaded list so playback/resync can resolve its order.
    const saved = await saveOnlineList({
      id: "online:downloads",
      name: "Downloads",
      tracks: data.map((track) => ({
        id: track.externalId ?? track.id,
        title: track.name,
        artist: track.onlineArtist ?? "",
        album: track.onlineAlbum,
        durationMs: track.duration * 1000,
        thumbnailUrl: track.altArtwork,
        artistId: null,
        albumId: null,
      })),
    });
    const index = data.findIndex((track) => track.id === trackId);
    const appTrackId = saved.trackIds[index];
    await PlaybackControls.playFromList({
      source: { type: "playlist", id: "online:downloads" },
      trackId: appTrackId,
    });
  };

  const totalBytes = data?.reduce((sum, track) => sum + (track.size ?? 0), 0);

  return (
    <>
      <FlatList
        data={data}
        keyExtractor={(item) => item.id}
        ListHeaderComponent={
          data && data.length > 0 ? (
            <View className="mb-3 flex-row items-center justify-between px-1">
              <StyledText dim className="text-xs">
                {t("plural.track", { count: data.length })}
              </StyledText>
              <StyledText dim className="text-xs">
                {abbreviateSize(totalBytes ?? 0)}
              </StyledText>
            </View>
          ) : undefined
        }
        renderItem={({ item }) => {
          const badges = [
            ...getTrackBadges({
              source: "youtube",
              format: item.format,
              bitrate: item.bitrate,
              downloadPath: item.downloadPath,
            }),
            ...(item.size > 0 ? [abbreviateSize(item.size)] : []),
          ];
          return (
            <SearchResult
              type="track"
              title={item.name}
              description={[
                [item.onlineArtist, item.onlineAlbum].filter(Boolean).join(" • "),
                badges.filter((b) => b !== "YouTube Music").join(" • "),
              ]
                .filter(Boolean)
                .join("  ·  ")}
              imageSource={item.altArtwork}
              className="mb-2"
              onPress={() => playDownloaded(item.id)}
              Trailing={
                <IconButton
                  icon="delete"
                  accessibilityLabel={t("form.delete")}
                  onPress={() => setPendingDelete(item.id)}
                />
              }
            />
          );
        }}
        ListEmptyComponent={<ContentPlaceholder isPending={isPending} />}
        contentContainerClassName="p-4 pb-safe-offset-4"
      />
      <Modal
        visible={pendingDelete !== null}
        onClose={() => setPendingDelete(null)}
      >
        <TStyledText textKey="form.delete" style={{ fontSize: 18 }} />
        <StyledText dim style={{ fontSize: 14 }}>
          Removing this download deletes the file from this device.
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
