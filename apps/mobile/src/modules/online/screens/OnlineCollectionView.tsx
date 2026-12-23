// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import type { StaticScreenProps } from "@react-navigation/native";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { toast } from "@missingcore/ui/toast";

import { useOnlineCollection } from "~/data/online/queries";
import { downloadOnlineTrack } from "~/data/online/downloads";

import {
  CurrentListLayout,
  CurrentListSkeleton,
} from "~/navigation/layouts/CurrentListLayout";
import { useBottomActionsOffset } from "~/navigation/components/BottomActions/useBottomActions";
import { OfflineScreen } from "~/navigation/components/OfflineScreen";

import { FilledIconButton } from "~/components/Form/Button/Icon";
import { PlayMediaListButton } from "~/modules/media/components/MediaListControls";
import { useTrackListPreset } from "~/modules/media/components/Track";

type Props = StaticScreenProps<{ id: string }>;

export default function OnlineCollection({
  route: {
    params: { id: browseId },
  },
}: Props) {
  const { t } = useTranslation();
  const bottomOffset = useBottomActionsOffset();
  const { isPending, error, data, refetch } = useOnlineCollection(browseId);
  const [isDownloading, setIsDownloading] = useState(false);

  const collection = data?.collection;
  const trackSource = {
    type: "playlist",
    id: data?.listId ?? `online:${browseId}`,
  } as const;

  const formattedData = collection
    ? collection.tracks
        .map((track, index) => {
          const id = data?.trackIds[index];
          if (!id) return null;
          return {
            id,
            imageSource: track.thumbnailUrl,
            title: track.title,
            description: track.artist || "—",
          };
        })
        .filter((track): track is NonNullable<typeof track> => !!track)
    : undefined;

  const presets = useTrackListPreset({
    data: formattedData,
    isPending,
    trackSource,
    contentWidthDeduction: 0,
    badges: data
      ? Object.fromEntries(data.trackIds.map((id) => [id, "YouTube Music"]))
      : undefined,
  });

  const downloadCollection = async () => {
    if (!data || data.trackIds.length === 0 || isDownloading) return;
    const total = data.trackIds.length;
    let completed = 0;
    setIsDownloading(true);
    toast.t("feat.online.downloading");
    try {
      for (const trackId of data.trackIds) {
        await downloadOnlineTrack(trackId);
        completed++;
      }
      toast(t("feat.online.downloadedCount", { count: completed }));
    } catch {
      toast(t("feat.online.downloadStopped", { completed, total }));
    }
    setIsDownloading(false);
  };

  if (error) {
    return (
      <View className="grow justify-center">
        <OfflineScreen onRetry={() => void refetch()} />
      </View>
    );
  }

  if (isPending || !collection) {
    return <CurrentListSkeleton pending />;
  }

  return (
    <CurrentListLayout
      listInfo={{
        title: collection.title,
        metadata: [
          collection.subtitle || t("feat.online.title"),
          t("plural.track", { count: formattedData?.length ?? 0 }),
        ],
        Actions: <PlayMediaListButton trackSource={trackSource} />,
      }}
      listSource={trackSource}
      imageSource={collection.thumbnailUrl}
      {...presets}
      SubHeader={
        <View className="flex-row justify-end pb-2">
          <FilledIconButton
            icon="mobile-arrow-down"
            accessibilityLabel={t("feat.online.download")}
            onPress={() => void downloadCollection()}
            disabled={isDownloading}
          />
        </View>
      }
      contentContainerStyle={{ paddingBottom: bottomOffset }}
    />
  );
}
