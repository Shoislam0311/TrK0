// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { useNavigation } from "@react-navigation/native";
import { useQueries } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import type { Trk0Track } from "@trk0/core";
import { searchOnline } from "~/data/online/api";
import {
  useDownloadedTracks,
  useHistory,
  useLibraryGroups,
  type LibraryTrack,
} from "~/data/online/library";
import { useOnlineCharts, useOnlineHome } from "~/data/online/queries";
import { playOnlineTracks } from "../actions";
import { homeItemToTrack, uniqueTracks } from "../homeFeed";

import { useBottomActionsOffset } from "~/navigation/components/BottomActions/useBottomActions";
import { ContentPlaceholder } from "~/navigation/components/Placeholder";
import { OfflineScreen } from "~/navigation/components/OfflineScreen";

import { ScrollView } from "~/components/Base/ScrollView";
import { Ripple } from "~/components/Base/Pressable";
import { FilledIconButton } from "~/components/Form/Button/Icon";
import { Em, TEm, StyledText } from "~/components/Typography/StyledText";
import { MediaImage } from "~/modules/media/components/MediaImage";
import type { MediaType } from "~/stores/Playback/types";

/** Fallback feeds used only when YouTube Music's home feed is unavailable. */
const FEED_QUERIES = [
  {
    id: "trending",
    labelKey: "feat.online.trendingNow",
    query: "trending songs",
  },
  { id: "new", labelKey: "feat.online.newReleases", query: "new songs" },
  { id: "viral", labelKey: "feat.online.viralHits", query: "viral hits" },
  { id: "pop", labelKey: "feat.online.popPicks", query: "pop hits" },
] as const;

function libraryTrackToTrk0(track: LibraryTrack): Trk0Track {
  return {
    id: track.externalId ?? track.id.replace(/^yt-/, ""),
    title: track.name,
    artist: track.onlineArtist ?? "",
    album: track.onlineAlbum,
    durationMs: track.duration > 0 ? track.duration * 1000 : null,
    thumbnailUrl: track.altArtwork,
    artistId: null,
    albumId: null,
    genre: track.onlineGenre ?? null,
  };
}

function homeItemMediaType(kind: string): MediaType {
  if (kind === "album" || kind === "artist" || kind === "playlist") {
    return kind;
  }
  return "playlist";
}

export default function OnlineHome() {
  const { t } = useTranslation();
  const navigation = useNavigation();
  const bottomOffset = useBottomActionsOffset({ rowAlwaysVisible: true });
  const home = useOnlineHome();
  const history = useHistory();
  const downloads = useDownloadedTracks();
  const artists = useLibraryGroups("artist", "all");
  const genres = useLibraryGroups("genre", "all");

  const ytSections = home.data?.sections ?? [];

  // Use a song-only YouTube Music shelf as the "Quick picks" grid instead of
  // repeating the same tracks in a second shelf below it.
  const quickPickShelfIndex = ytSections.findIndex(
    (section) =>
      section.items.length >= 3 &&
      section.items.every((item) => item.kind === "track"),
  );
  const quickPickYtTracks =
    quickPickShelfIndex >= 0
      ? ytSections[quickPickShelfIndex]!.items.map(homeItemToTrack).filter(
          (track): track is Trk0Track => !!track,
        )
      : [];

  // Only fetch fallback charts/searches when the real home feed fails or is empty.
  const fallbackEnabled =
    !home.isPending && (home.isError || ytSections.length === 0);
  const charts = useOnlineCharts(fallbackEnabled);
  const feeds = useQueries({
    queries: FEED_QUERIES.map((entry) => ({
      queryKey: ["online", "search", "songs", entry.query],
      queryFn: () => searchOnline(entry.query, "songs", 20),
      staleTime: 15 * 60 * 1000,
      enabled: fallbackEnabled,
    })),
  });

  const recentTracks = uniqueTracks(
    (history.data ?? []).map((entry) => libraryTrackToTrk0(entry.track)),
  );
  const downloadedTracks = uniqueTracks(
    (downloads.data ?? []).map(libraryTrackToTrk0),
    new Set(recentTracks.map((track) => track.id)),
  );
  const fallbackSections = fallbackEnabled
    ? [
        {
          id: "top",
          title: t("feat.online.topSongs"),
          tracks: charts.data?.tracks ?? [],
        },
        ...FEED_QUERIES.map((entry, idx) => ({
          id: entry.id,
          title: t(entry.labelKey),
          tracks: feeds[idx]?.data?.tracks ?? [],
        })),
      ]
    : [];
  const seenFallbackTracks = new Set<string>();
  const fallbackShelves = fallbackSections
    .map((section) => ({
      ...section,
      tracks: uniqueTracks(section.tracks, seenFallbackTracks),
    }))
    .filter((section) => section.tracks.length > 0);

  // Blend a few personal favourites with YouTube Music's suggestions.
  const quickPicks = uniqueTracks([
    ...recentTracks.slice(0, 4),
    ...downloadedTracks.slice(0, 2),
    ...quickPickYtTracks,
    ...fallbackSections.flatMap((section) => section.tracks),
    ...recentTracks,
    ...downloadedTracks,
  ]).slice(0, 8);

  // Each YouTube Music home item appears in the first shelf that claims it.
  const seenYtItems = new Set<string>();
  const ytShelves = ytSections
    .filter((_, index) => index !== quickPickShelfIndex)
    .map((section) => ({
      title: section.title || t("feat.online.recommendedForYou"),
      items: section.items.filter((item) => {
        const key = `${item.kind}:${item.id}`;
        if (seenYtItems.has(key)) return false;
        seenYtItems.add(key);
        return true;
      }),
    }))
    .filter((section) => section.items.length > 0);

  const localArtists = artists.data ?? [];
  const localGenres = genres.data ?? [];
  const hasContent =
    quickPicks.length > 0 ||
    recentTracks.length > 0 ||
    ytShelves.length > 0 ||
    fallbackShelves.length > 0 ||
    localArtists.length > 0 ||
    localGenres.length > 0;
  const isLoading =
    home.isPending ||
    (fallbackEnabled &&
      (charts.isPending || feeds.some((res) => res.isPending)));
  const hasError =
    !isLoading &&
    !hasContent &&
    (home.isError ||
      (fallbackEnabled &&
        (charts.isError || feeds.some((res) => res.isError))));

  const refetch = () => {
    void home.refetch();
    if (fallbackEnabled) {
      void charts.refetch();
      feeds.forEach((res) => void res.refetch());
    }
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
      {hasError || (!isLoading && !hasContent) ? (
        <OfflineScreen
          icon={hasError ? "link-off" : "glyph-music"}
          titleKey={hasError ? undefined : "feat.online.emptyHomeTitle"}
          messageKey={hasError ? undefined : "feat.online.emptyHomeMessage"}
          onRetry={refetch}
        />
      ) : (
        <ScrollView
          contentContainerClassName="grow gap-6 p-3"
          contentContainerStyle={{ paddingBottom: bottomOffset }}
        >
          {quickPicks.length > 0 ? (
            <View className="gap-2">
              <Em>{t("feat.online.quickPicks")}</Em>
              <View className="flex-row flex-wrap justify-between gap-y-2">
                {quickPicks.map((track) => (
                  <Ripple
                    key={track.id}
                    className="w-[48.5%] flex-row items-center gap-2 bg-transparent p-0"
                    onPress={() =>
                      void playOnlineTracks({
                        tracks: quickPicks,
                        startTrackId: track.id,
                        id: "online-home:quick-picks",
                        name: t("feat.online.quickPicks"),
                      })
                    }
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

          {recentTracks.length > 0 ? (
            <HomeTrackShelf
              title={t("feat.online.jumpBackIn")}
              tracks={recentTracks.slice(0, 12)}
              onPlay={(tracks, track) =>
                void playOnlineTracks({
                  tracks,
                  startTrackId: track.id,
                  id: "online-home:history",
                  name: t("feat.online.jumpBackIn"),
                })
              }
            />
          ) : null}

          {ytShelves.map((section, index) => {
            const sectionTracks = section.items
              .map(homeItemToTrack)
              .filter((track): track is Trk0Track => !!track);
            return (
              <View key={`yt-${index}-${section.title}`} className="gap-2">
                <Em>{section.title}</Em>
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
                        className="w-32 items-start gap-1.5 bg-transparent p-0"
                        onPress={() => {
                          if (track) {
                            void playOnlineTracks({
                              tracks: sectionTracks,
                              startTrackId: track.id,
                              id: `online-home:yt-${index}`,
                              name: section.title,
                            });
                          } else {
                            navigation.navigate("OnlineCollection", {
                              id: item.browseId ?? item.id,
                            });
                          }
                        }}
                      >
                        <MediaImage
                          type={track ? "track" : homeItemMediaType(item.kind)}
                          size={128}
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
                          {track ? track.artist : item.subtitle}
                        </StyledText>
                      </Ripple>
                    );
                  })}
                </ScrollView>
              </View>
            );
          })}

          {fallbackShelves.map((section) => (
            <HomeTrackShelf
              key={section.id}
              title={section.title}
              tracks={section.tracks.slice(0, 12)}
              onPlay={(tracks, track) =>
                void playOnlineTracks({
                  tracks,
                  startTrackId: track.id,
                  id: `online-home:${section.id}`,
                  name: section.title,
                })
              }
            />
          ))}

          {localArtists.length > 0 ? (
            <View className="gap-2">
              <Em>{t("feat.online.yourArtists")}</Em>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerClassName="gap-3"
              >
                {localArtists.slice(0, 12).map((artist) => (
                  <Ripple
                    key={artist.name}
                    className="w-24 items-start gap-1.5 bg-transparent p-0"
                    onPress={() =>
                      navigation.navigate("OnlineGroup", {
                        kind: "artist",
                        value: artist.name,
                      })
                    }
                  >
                    <MediaImage
                      type="artist"
                      size={96}
                      source={artist.artwork}
                    />
                    <StyledText numberOfLines={1} className="text-xs">
                      {artist.name}
                    </StyledText>
                    <StyledText numberOfLines={1} dim className="text-[11px]">
                      {t("plural.track", { count: artist.trackCount })}
                    </StyledText>
                  </Ripple>
                ))}
              </ScrollView>
            </View>
          ) : null}

          {localGenres.length > 0 ? (
            <View className="gap-2">
              <Em>{t("feat.online.yourGenres")}</Em>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerClassName="gap-2"
              >
                {localGenres.slice(0, 16).map((genre) => (
                  <Ripple
                    key={genre.name}
                    className="bg-surfaceContainerHigh rounded-full px-4"
                    onPress={() =>
                      navigation.navigate("OnlineGroup", {
                        kind: "genre",
                        value: genre.name,
                      })
                    }
                  >
                    <StyledText className="text-xs">{genre.name}</StyledText>
                  </Ripple>
                ))}
              </ScrollView>
            </View>
          ) : null}

          {isLoading ? <ContentPlaceholder isPending /> : null}
        </ScrollView>
      )}
    </View>
  );
}

function HomeTrackShelf(props: {
  title: string;
  tracks: Trk0Track[];
  onPlay: (tracks: Trk0Track[], track: Trk0Track) => void;
}) {
  return (
    <View className="gap-2">
      <Em>{props.title}</Em>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerClassName="gap-3"
      >
        {props.tracks.map((track) => (
          <Ripple
            key={track.id}
            className="w-32 items-start gap-1.5 bg-transparent p-0"
            onPress={() => props.onPlay(props.tracks, track)}
          >
            <MediaImage
              type="track"
              size={128}
              source={track.thumbnailUrl}
              className="rounded-md"
            />
            <StyledText numberOfLines={1} className="text-xs">
              {track.title}
            </StyledText>
            <StyledText numberOfLines={1} dim className="text-[11px]">
              {track.artist}
            </StyledText>
          </Ripple>
        ))}
      </ScrollView>
    </View>
  );
}
