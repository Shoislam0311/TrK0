// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import {
  deleteDownloadedTrack,
  getDownloadedTracks,
} from "~/data/online/downloads";
import { saveOnlineList } from "~/data/online/api";
import { PlaybackControls } from "~/stores/Playback/actions";

import { FlatList } from "~/components/Base/List";
import { IconButton } from "~/components/Form/Button/Icon";
import { ContentPlaceholder } from "~/navigation/components/Placeholder";
import { SearchResult } from "~/modules/search/components/SearchResult";

export default function Downloads() {
  const { t } = useTranslation();
  const qc = useQueryClient();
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

  return (
    <FlatList
      data={data}
      keyExtractor={(item) => item.id}
      renderItem={({ item }) => (
        <SearchResult
          type="track"
          title={item.name}
          description={[item.onlineArtist, item.onlineAlbum]
            .filter(Boolean)
            .join(" • ")}
          imageSource={item.altArtwork}
          className="mb-2"
          onPress={() => playDownloaded(item.id)}
          Trailing={
            <IconButton
              icon="delete"
              accessibilityLabel={t("form.delete")}
              onPress={() => removeDownload(item.id)}
            />
          }
        />
      )}
      ListEmptyComponent={<ContentPlaceholder isPending={isPending} />}
      contentContainerClassName="p-4 pb-safe-offset-4"
    />
  );
}
