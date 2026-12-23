// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import type { StaticScreenProps } from "@react-navigation/native";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { useOnlineCollection } from "~/data/online/queries";

import {
  CurrentListLayout,
  CurrentListSkeleton,
} from "~/navigation/layouts/CurrentListLayout";
import { useBottomActionsOffset } from "~/navigation/components/BottomActions/useBottomActions";
import { OfflineScreen } from "~/navigation/components/OfflineScreen";

import { FilledIconButton } from "~/components/Form/Button/Icon";
import { useBulkDownload } from "~/modules/online/components/BulkDownloadButton";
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
  const { download, isDownloading } = useBulkDownload();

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
            onPress={() => void download(data?.trackIds ?? [])}
            disabled={isDownloading}
          />
        </View>
      }
      contentContainerStyle={{ paddingBottom: bottomOffset }}
    />
  );
}
