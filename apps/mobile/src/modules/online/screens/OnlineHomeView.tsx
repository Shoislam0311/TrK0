// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { useNavigation } from "@react-navigation/native";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { useOnlineCharts, useOnlineHome } from "~/data/online/queries";
import { playOnlineTrack } from "../actions";

import { ContentPlaceholder } from "~/navigation/components/Placeholder";

import { ScrollView } from "~/components/Base/ScrollView";
import { Ripple } from "~/components/Base/Pressable";
import { FilledIconButton } from "~/components/Form/Button/Icon";
import { Em, TEm, StyledText } from "~/components/Typography/StyledText";
import { MediaImage } from "~/modules/media/components/MediaImage";

export default function OnlineHome() {
  const { t } = useTranslation();
  const navigation = useNavigation();
  const { isPending, error, data } = useOnlineHome();
  const charts = useOnlineCharts();
  const chartTracks = charts.data?.tracks.slice(0, 12) ?? [];

  return (
    <View className="shrink grow gap-2">
      <View className="flex-row items-center justify-between px-4 pt-safe">
        <TEm textKey="feat.online.homeTitle" className="text-base" />
        <FilledIconButton
          icon="search"
          accessibilityLabel={t("feat.online.search")}
          onPress={() => navigation.navigate("OnlineSearch")}
        />
      </View>
      <ScrollView contentContainerClassName="grow gap-5 p-3 pb-safe-offset-4">
        {chartTracks.length > 0 ? (
          <View className="gap-2">
            <Em>Top songs</Em>
            <View className="flex-row flex-wrap justify-between gap-y-2">
              {chartTracks.map((track) => (
                <Ripple
                  key={track.id}
                  className="w-[48.5%] flex-row items-center gap-2 bg-transparent p-0"
                  onPress={() => void playOnlineTrack(track)}
                >
                  <MediaImage
                    type="track"
                    size={48}
                    source={track.thumbnailUrl}
                    className="rounded-md"
                  />
                  <View className="shrink grow">
                    <StyledText numberOfLines={1} className="text-sm">
                      {track.title}
                    </StyledText>
                    <StyledText numberOfLines={1} dim className="text-xs">
                      {track.artist}
                    </StyledText>
                  </View>
                </Ripple>
              ))}
            </View>
          </View>
        ) : null}

        {isPending || error ? (
          <ContentPlaceholder
            isPending={isPending}
            errMsg={error ? t("err.msg.noOnline") : undefined}
          />
        ) : data.sections.length === 0 ? (
          <ContentPlaceholder errMsgKey="err.msg.noResults" />
        ) : (
          data.sections.map((section) => (
            <View key={section.title} className="gap-2">
              <Em>{section.title}</Em>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerClassName="gap-2"
              >
                {section.items.map((item) => (
                  <Ripple
                    key={`${item.kind}-${item.id}`}
                    className="w-24 items-start gap-1 bg-transparent p-0"
                    onPress={() => {
                      if (item.kind === "track") {
                        void playOnlineTrack({
                          id: item.id,
                          title: item.title,
                          artist: item.subtitle,
                          album: null,
                          durationMs: null,
                          thumbnailUrl: item.thumbnailUrl,
                          artistId: null,
                          albumId: null,
                        });
                      } else if (item.browseId) {
                        navigation.navigate("OnlineCollection", {
                          id: item.browseId,
                        });
                      }
                    }}
                  >
                    <MediaImage
                      type="playlist"
                      size={96}
                      source={item.thumbnailUrl}
                      className="rounded-md"
                    />
                    <StyledText numberOfLines={1} className="text-xs">
                      {item.title}
                    </StyledText>
                    <StyledText numberOfLines={1} dim className="text-[11px]">
                      {item.subtitle}
                    </StyledText>
                  </Ripple>
                ))}
              </ScrollView>
            </View>
          ))
        )}
      </ScrollView>
    </View>
  );
}
