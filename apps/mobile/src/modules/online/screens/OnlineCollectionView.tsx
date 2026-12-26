// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import type { StaticScreenProps } from "@react-navigation/native";
import { useNavigation } from "@react-navigation/native";
import { useTranslation } from "react-i18next";
import { ScrollView, View } from "react-native";

import { useOnlineCollection } from "~/data/online/queries";
import { playOnlineTracks } from "../actions";
import { homeItemMediaType, homeItemsToTracks } from "../homeFeed";

import {
  CurrentListLayout,
  CurrentListSkeleton,
} from "~/navigation/layouts/CurrentListLayout";
import { useBottomActionsOffset } from "~/navigation/components/BottomActions/useBottomActions";
import { OfflineScreen } from "~/navigation/components/OfflineScreen";

import { Ripple } from "~/components/Base/Pressable";
import { FilledIconButton } from "~/components/Form/Button/Icon";
import { StyledText } from "~/components/Typography/StyledText";
import { MediaImage } from "~/modules/media/components/MediaImage";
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
  const navigation = useNavigation();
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
        <View className="gap-4 pb-2">
          <View className="flex-row justify-end">
            <FilledIconButton
              icon="mobile-arrow-down"
              accessibilityLabel={t("feat.online.download")}
              onPress={() => void download(data?.trackIds ?? [])}
              disabled={isDownloading}
            />
          </View>
          {(collection.sections ?? []).map((section, index) => {
            const sectionTracks = homeItemsToTracks(section.items);
            return (
              <View key={`${section.title}-${index}`} className="gap-2">
                <StyledText className="text-base font-medium">
                  {section.title}
                </StyledText>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerClassName="gap-3"
                >
                  {section.items.map((item) => {
                    const track =
                      item.kind === "track"
                        ? sectionTracks.find((entry) => entry.id === item.id)
                        : undefined;
                    return (
                      <Ripple
                        key={`${item.kind}:${item.id}`}
                        className="w-28 items-start gap-1.5 bg-transparent p-0"
                        onPress={() => {
                          if (track) {
                            void playOnlineTracks({
                              tracks: sectionTracks,
                              startTrackId: track.id,
                              id: `online-collection:${browseId}:${index}`,
                              name: section.title,
                            });
                            return;
                          }
                          const targetId = item.browseId ?? item.id;
                          if (targetId) {
                            navigation.navigate("OnlineCollection", {
                              id: targetId,
                            });
                          }
                        }}
                      >
                        <MediaImage
                          type={track ? "track" : homeItemMediaType(item.kind)}
                          size={112}
                          source={item.thumbnailUrl}
                          className="rounded-md"
                        />
                        <StyledText numberOfLines={1} className="text-xs">
                          {item.title}
                        </StyledText>
                        <StyledText
                          numberOfLines={1}
                          dim
                          className="text-[11px]"
                        >
                          {track ? track.artist || "—" : item.subtitle}
                        </StyledText>
                      </Ripple>
                    );
                  })}
                </ScrollView>
              </View>
            );
          })}
        </View>
      }
      contentContainerStyle={{ paddingBottom: bottomOffset }}
    />
  );
}
