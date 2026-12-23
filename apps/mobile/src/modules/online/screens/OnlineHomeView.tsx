// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { useNavigation } from "@react-navigation/native";
import { useQueries } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import type { Trk0Track } from "@trk0/core";
import { searchOnline } from "~/data/online/api";
import { useOnlineCharts, useOnlineHome } from "~/data/online/queries";
import { playOnlineTrack } from "../actions";

import { ContentPlaceholder } from "~/navigation/components/Placeholder";
import { OfflineScreen } from "~/navigation/components/OfflineScreen";

import { ScrollView } from "~/components/Base/ScrollView";
import { Ripple } from "~/components/Base/Pressable";
import { FilledIconButton } from "~/components/Form/Button/Icon";
import { Em, TEm, StyledText } from "~/components/Typography/StyledText";
import { MediaImage } from "~/modules/media/components/MediaImage";

/** Short labels for the aggregated search feeds. */
const FEED_QUERIES = [
  { label: "Trending", query: "trending songs" },
  { label: "Top hits", query: "top hits" },
  { label: "Latest", query: "new releases" },
  { label: "Viral", query: "viral hits" },
  { label: "Pop hits", query: "pop hits" },
  { label: "This year", query: "best songs of the year" },
] as const;

type FeedSection = { title: string; tracks: Trk0Track[] };

export default function OnlineHome() {
  const { t } = useTranslation();
  const navigation = useNavigation();
  const home = useOnlineHome();
  const charts = useOnlineCharts();

  const feeds = useQueries({
    queries: FEED_QUERIES.map((entry) => ({
      queryKey: ["online", "search", "songs", entry.query],
      queryFn: () => searchOnline(entry.query, "songs", 20),
      staleTime: 10 * 60 * 1000,
    })),
  });

  const feedSections: FeedSection[] = [
    {
      title: "Top songs",
      tracks: charts.data?.tracks.slice(0, 20) ?? [],
    },
    ...FEED_QUERIES.map((entry, idx) => ({
      title: entry.label,
      tracks: feeds[idx]?.data?.tracks ?? [],
    })),
  ];

  // Each track appears in the first section that claims it.
  const seen = new Set<string>();
  const sections = feedSections
    .map((section) => ({
      ...section,
      tracks: section.tracks.filter((track) => {
        if (seen.has(track.id)) return false;
        seen.add(track.id);
        return true;
      }),
    }))
    .filter((section) => section.tracks.length > 0);

  const isLoading =
    home.isPending || charts.isPending || feeds.some((res) => res.isPending);
  const feedHasError =
    home.isError || charts.isError || feeds.some((res) => res.isError);
  const hasFeedData = sections.length > 0 || home.data?.sections.length;

  const refetch = () => {
    home.refetch();
    charts.refetch();
    feeds.forEach((res) => res.refetch());
  };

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
      {!isLoading && !hasFeedData ? (
        <OfflineScreen icon="glyph-music" onRetry={refetch} />
      ) : feedHasError && !hasFeedData ? (
        <OfflineScreen onRetry={refetch} />
      ) : (
        <ScrollView contentContainerClassName="grow gap-5 p-3 pb-safe-offset-4">
          {sections.map((section) => (
            <View key={section.title} className="gap-2">
              <Em>{section.title}</Em>
              <View className="flex-row flex-wrap justify-between gap-y-2">
                {section.tracks.map((track) => (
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
          ))}

          {isLoading ? <ContentPlaceholder isPending /> : null}
          {home.data?.sections.map((section) => (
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
                          genre: null,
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
          ))}
        </ScrollView>
      )}
    </View>
  );
}
