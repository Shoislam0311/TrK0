// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import type { StaticScreenProps } from "@react-navigation/native";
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
import { ContentPlaceholder } from "~/navigation/components/Placeholder";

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
  const { isPending, error, data } = useOnlineCollection(browseId);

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
    if (!data || data.trackIds.length === 0) return;
    const total = data.trackIds.length;
    let completed = 0;
    toast(`Downloading ${total} tracks...`);
    try {
      for (const trackId of data.trackIds) {
        await downloadOnlineTrack(trackId);
        completed++;
      }
      toast(`Downloaded ${completed} tracks.`);
    } catch (err) {
      toast.error(
        `Download stopped after ${completed}/${total} tracks: ${
          err instanceof Error ? err.message : "unknown error"
        }`,
      );
    }
  };

  if (error) {
    return (
      <View className="grow justify-center">
        <ContentPlaceholder errMsg={t("err.msg.noOnline")} />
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
            onPress={() => downloadCollection()}
          />
        </View>
      }
      contentContainerStyle={{ paddingBottom: bottomOffset }}
    />
  );
}
