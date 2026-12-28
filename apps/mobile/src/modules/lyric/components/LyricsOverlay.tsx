// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { useNavigation } from "@react-navigation/native";
import { useQueries, useQuery } from "@tanstack/react-query";
import {
  createContext,
  memo,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { usePolledProgress } from "react-native-audio-browser";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useShallow } from "zustand/react/shallow";

import { queries as q } from "~/data/keyStore";
import { getTrack } from "~/data/track/api";
import { useTrackLyrics } from "~/data/track/queries";
import { playbackStore } from "~/stores/Playback/store";
import { PlaybackControls } from "~/stores/Playback/actions";
import { useDelayedReady } from "~/hooks/useDelayedReady";
import { useLyricStore } from "../core/store";
import {
  selectLyricProvider,
  toggleKaraokeMode,
  toggleLyricStoreKey,
} from "../core/actions";
import { fetchLyricFromProvider } from "../core/data";

import { cn } from "~/lib/style";
import { bgWait } from "~/utils/promise";
import type { FlatListProps, FlatListRef } from "~/components/Base/List";
import { FlatList, RNGHFlatList, useFlatListRef } from "~/components/Base/List";
import { Pressable } from "~/components/Base/Pressable";
import { ExtendedTButton } from "~/components/Form/Button";
import { IconButton } from "~/components/Form/Button/Icon";
import { RadioField } from "~/components/Form/Radio";
import { TopDownGradient } from "~/components/Gradient";
import { DetachedSheet } from "~/components/Sheet";
import { useEnableSheetScroll } from "~/components/Sheet/useEnableSheetScroll";
import type { TrueSheetRef } from "~/components/Sheet/useSheetRef";
import { useSheetRef } from "~/components/Sheet/useSheetRef";
import { Em, StyledText, TEm } from "~/components/Typography/StyledText";
import { useIsAtmosphereActive } from "~/modules/customization/atmosphere/store";
import { useTheme } from "~/modules/customization/theme/hooks";
import { autoDiscoverLyrics } from "../helpers/autoDiscoverLyrics";
import { parseLyrics } from "../helpers/parser";
import { romanizeLyrics } from "../helpers/transliterate";
import type { SynchronizedLine } from "../helpers/parser/utils";
import { AudioSourceSheet } from "~/modules/online/components/AudioSourceSheet";

const SCROLL_OFFSET = 64;
const LINE_GAP = 16;

const LyricOffsetContext = createContext({ offset: 0, extraTop: 0 });

export function LyricsOverlay(props: { size: number; trackId: string }) {
  const { top } = useSafeAreaInsets();
  const { scheme } = useTheme();
  const hideBackground = useIsAtmosphereActive();

  // Estimated offset to get overlay to go behind the `TopAppBar`.
  const scrollGradientHeight = top + SCROLL_OFFSET;

  return (
    <LyricOffsetContext
      value={{ offset: props.size / 2, extraTop: scrollGradientHeight }}
    >
      <View
        style={{ top: -top, bottom: 0 }}
        className={cn(
          "absolute w-full items-center justify-center overflow-hidden",
          !hideBackground
            ? cn("bg-surface/85", { "bg-surface/60": scheme === "dark" })
            : undefined,
        )}
      >
        <LyricsContent key={props.trackId} trackId={props.trackId} />

        {!hideBackground ? (
          <>
            <TopDownGradient
              height={scrollGradientHeight}
              startFrom={top}
              className="absolute top-0 left-0"
            />
            <TopDownGradient
              height={scrollGradientHeight}
              className="absolute bottom-0 left-0 rotate-180"
            />
          </>
        ) : null}
      </View>
    </LyricOffsetContext>
  );
}

function LyricsContent({ trackId }: { trackId: string }) {
  const { offset, extraTop } = use(LyricOffsetContext);
  const selectedProvider = useLyricStore(
    useShallow((s) =>
      s.selectedProviderTrackId === trackId
        ? s.providers.find(({ id }) => id === s.selectedProviderId)
        : undefined,
    ),
  );

  const romanize = useLyricStore((s) => s.romanize);
  const cachedLyricsQuery = useTrackLyrics(trackId);
  const providerLyricsQuery = useQuery({
    queryKey: ["tracks", trackId, "lyrics", "provider", selectedProvider],
    queryFn: async ({ signal }) => {
      if (!selectedProvider)
        throw new Error("Selected lyric provider is unavailable.");
      const track = await getTrack(trackId);
      return fetchLyricFromProvider(track, selectedProvider, signal);
    },
    enabled: !!selectedProvider,
  });

  const providerLyrics = providerLyricsQuery.data?.trim();
  const data = providerLyrics || cachedLyricsQuery.data?.lyricText || null;

  const parsedLyrics = useMemo(() => {
    if (!data) return;
    return parseLyrics(data);
  }, [data]);
  const formattedLyrics = useMemo(() => {
    if (!parsedLyrics) return;
    return romanize ? romanizeLyrics(parsedLyrics) : parsedLyrics;
  }, [parsedLyrics, romanize]);

  if (!data) {
    if (cachedLyricsQuery.isPending) return null;
    return <LyricsNotFound trackId={trackId} />;
  }

  return (
    <>
      {Array.isArray(formattedLyrics) ? (
        <SynchronizedLyrics parsedLines={formattedLyrics} />
      ) : (
        <RNGHFlatList
          data={formattedLyrics?.split("\n")}
          keyExtractor={(_, index) => `${index}`}
          renderItem={({ item }) => <Em className="text-xl">{item}</Em>}
          nestedScrollEnabled
          className="w-full"
          contentContainerStyle={{
            paddingTop: offset + extraTop,
            paddingBottom: offset,
            gap: LINE_GAP,
          }}
          contentContainerClassName="px-4"
        />
      )}
      <ExtraActions trackId={trackId} />
    </>
  );
}

function ExtraActions({ trackId }: { trackId: string }) {
  const { t } = useTranslation();
  const expandLyrics = useLyricStore((s) => s.fullscreen);
  const romanize = useLyricStore((s) => s.romanize);
  const karaoke = useLyricStore((s) => s.karaoke);
  const showLyricsSourceSheet = useLyricStore((s) => s.providers.length > 0);
  const sourceSheetRef = useSheetRef();
  const [sourceSheetOpen, setSourceSheetOpen] = useState(false);
  const audioSourceSheetRef = useSheetRef();
  const [audioSourceSheetOpen, setAudioSourceSheetOpen] = useState(false);
  const { data: track } = useQuery({
    queryKey: ["audio", "track", trackId],
    queryFn: () => getTrack(trackId),
    staleTime: 60_000,
  });
  const isOnlineTrack = track?.source === "youtube";

  return (
    <>
      <View className="absolute right-4 bottom-0 z-100 flex-row gap-2">
        <IconButton
          icon="translate"
          accessibilityLabel={t("feat.lyrics.extra.romanize")}
          onPress={toggleLyricStoreKey("romanize")}
          _iconColor={romanize ? "primary" : undefined}
          size="xs"
        />
        <IconButton
          icon={expandLyrics ? "fullscreen-exit" : "fullscreen"}
          accessibilityLabel={t(`term.${expandLyrics ? "minimize" : "expand"}`)}
          onPress={toggleLyricStoreKey("fullscreen")}
          size="xs"
        />
        <IconButton
          icon="voice-selection"
          accessibilityLabel={t("feat.lyrics.extra.karaoke")}
          onPress={toggleKaraokeMode}
          _iconColor={karaoke ? "primary" : undefined}
          size="xs"
        />
        {isOnlineTrack ? (
          <IconButton
            icon="queue-music"
            accessibilityLabel={t("feat.online.audioSource")}
            onPress={() => {
              setAudioSourceSheetOpen(true);
              audioSourceSheetRef.current?.present();
            }}
            size="xs"
          />
        ) : null}
        {showLyricsSourceSheet ? (
          <IconButton
            icon="conversion-path"
            accessibilityLabel={t("feat.lyrics.extra.source")}
            onPress={() => {
              setSourceSheetOpen(true);
              sourceSheetRef.current?.present();
            }}
            size="xs"
          />
        ) : null}
      </View>
      <LyricsSourceSheet
        ref={sourceSheetRef}
        trackId={trackId}
        active={sourceSheetOpen}
        onClose={() => setSourceSheetOpen(false)}
      />
      <AudioSourceSheet
        ref={audioSourceSheetRef}
        trackId={trackId}
        active={audioSourceSheetOpen}
        onClose={() => setAudioSourceSheetOpen(false)}
      />
    </>
  );
}

/** Needs to be rendered outside of the `View` due to press event issues. */
function LyricsSourceSheet(props: {
  ref: TrueSheetRef;
  trackId: string;
  active: boolean;
  onClose: VoidFunction;
}) {
  const { t } = useTranslation();
  const providers = useLyricStore((s) => s.providers);
  const selectedProviderId = useLyricStore((s) => s.selectedProviderId);
  const selectedProviderTrackId = useLyricStore(
    (s) => s.selectedProviderTrackId,
  );
  const sheetListHandlers = useEnableSheetScroll();

  const cachedQuery = useQuery({
    ...q.tracks.detail(props.trackId)._ctx.lyrics,
    enabled: props.active && Boolean(props.trackId),
  });

  const availability = useQueries({
    queries: providers.map((provider) => ({
      queryKey: ["lyrics", "availability", props.trackId, provider.id],
      queryFn: async ({ signal }) => {
        const track = await getTrack(props.trackId);
        const lyric = await fetchLyricFromProvider(track, provider, signal);
        return Boolean(lyric?.trim());
      },
      enabled: props.active && Boolean(props.trackId),
      staleTime: 10 * 60 * 1000,
      retry: false,
    })),
  });

  const providerOptions = providers
    .map((provider, index) => {
      const query = availability[index];
      const pending =
        props.active && Boolean(query?.isPending || query?.isFetching);
      return {
        id: provider.id as string | null,
        name: provider.name,
        available: query?.data === true,
        pending,
      };
    })
    .sort((a, b) => Number(b.available) - Number(a.available));

  const options = [
    {
      id: null as string | null,
      name: t("feat.lyrics.extra.cached"),
      available: Boolean(cachedQuery.data?.lyricText?.trim()),
      pending: props.active && cachedQuery.isPending,
    },
    ...providerOptions,
  ].sort((a, b) => Number(b.available) - Number(a.available));

  if (providers.length === 0) return null;
  return (
    <DetachedSheet
      ref={props.ref}
      titleKey="feat.lyrics.extra.source"
      onCleanup={props.onClose}
      contentContainerClassName="pb-0"
    >
      <FlatList
        accessibilityRole="radiogroup"
        data={options}
        keyExtractor={({ id }) => id ?? "cached"}
        renderItem={({ item }) => (
          <RadioField
            selected={
              selectedProviderId === item.id &&
              selectedProviderTrackId === props.trackId
            }
            disabled={item.pending || !item.available}
            onSelect={() => {
              selectLyricProvider(item.id, props.trackId);
              props.ref.current?.dismiss();
            }}
          >
            <View className="shrink grow">
              <StyledText>{item.name}</StyledText>
              {item.pending ? (
                <StyledText dim className="text-xs">
                  {t("feat.lyrics.extra.checking")}
                </StyledText>
              ) : null}
            </View>
          </RadioField>
        )}
        {...sheetListHandlers}
        contentContainerClassName="gap-2 pb-4"
      />
    </DetachedSheet>
  );
}

//#region Not Found
function LyricsNotFound({ trackId }: { trackId: string }) {
  const { t } = useTranslation();
  const navigation = useNavigation();
  const [checkingEmbeddedLyrics, setCheckingEmbeddedLyrics] = useState(true);
  const { extraTop } = use(LyricOffsetContext);

  useEffect(() => {
    const controller = new AbortController();

    (async () => {
      await autoDiscoverLyrics(controller);
      await bgWait(250);
      setCheckingEmbeddedLyrics(false);
    })();

    return () => controller.abort();
  }, []);

  return (
    <>
      <View
        style={{ paddingTop: extraTop }}
        className="my-auto items-center gap-6 pb-4"
      >
        <TEm textKey="err.msg.noLyrics" className="text-xl" />
        <ExtendedTButton
          // @ts-expect-error - Will display text if key doesn't exist.
          textKey={t("template.entryManage", { name: t("feat.lyrics.title") })}
          onPress={() => navigation.navigate("LyricForm", { trackId })}
          disabled={checkingEmbeddedLyrics}
          className="min-h-auto w-full max-w-48"
          textClassName="text-xs"
        />
      </View>
      <ExtraActions trackId={trackId} />
    </>
  );
}
//#endregion

//#region Synchronized Lyrics
function useLyricLineIndex(lyrics: SynchronizedLine[], currentTime: number) {
  const [lineIndex, setLineIndex] = useState(-1);

  useEffect(() => {
    if (currentTime <= 0) return setLineIndex(-1);
    let i = 0;
    for (; i < lyrics.length; i++) {
      const { timeMS } = lyrics[i]!;
      if (currentTime * 1000 < timeMS) break;
    }
    setLineIndex(i - 1);
  }, [lyrics, currentTime]);

  return lineIndex;
}

function SynchronizedLyrics({
  parsedLines,
}: {
  parsedLines: SynchronizedLine[];
}) {
  // Use `usePolledProgress` as `Event.PlaybackProgressUpdated` fires once a second.
  const { position } = usePolledProgress(50, false);
  const listRef = useFlatListRef();

  const currLineIndex = useLyricLineIndex(parsedLines, position);
  const prevLineIndex = useRef(-1);
  const activeWordIndex =
    parsedLines[currLineIndex]?.words.findLastIndex(
      ({ timeMS }) => timeMS <= position * 1000,
    ) ?? -1;

  //#region Auto Scroll
  const [canEmitAutoScrollEvent, setCanEmitAutoScrollEvent] = useState(true);
  const canResumeTimerRef = useRef<ReturnType<typeof setTimeout>>(null);

  const pauseAutoScroll = useCallback(() => {
    if (canResumeTimerRef.current) clearTimeout(canResumeTimerRef.current);
    setCanEmitAutoScrollEvent(false);
  }, []);

  const resumeAutoScroll = useCallback(() => {
    if (canResumeTimerRef.current) clearTimeout(canResumeTimerRef.current);
    canResumeTimerRef.current = setTimeout(() => {
      if (playbackStore.getState().isPlaying) prevLineIndex.current = -2;
      setCanEmitAutoScrollEvent(true);
    }, 2000);
  }, []);

  //? `scrollToIndex` won't work on mount, so delay the scroll.
  const shouldBeMounted = useDelayedReady();
  if (
    shouldBeMounted &&
    prevLineIndex.current !== currLineIndex &&
    canEmitAutoScrollEvent
  ) {
    prevLineIndex.current = currLineIndex;
    if (currLineIndex === -1) {
      listRef.current?.scrollToOffset({ offset: 0 });
    } else {
      listRef.current?.scrollToIndex({
        index: currLineIndex,
        viewOffset: (SCROLL_OFFSET + LINE_GAP) / 2,
        viewPosition: 0.5,
      });
    }
  }
  //#endregion

  // Pre-format the rendered content so that we don't recalculate this
  // on every render.
  const cachedJoinedLines: FormattedSynchronizedLine[] = useMemo(
    () =>
      parsedLines.map(({ timeMS, words }) => ({
        timeMS,
        line: words.map(({ word }) => word).join(""),
      })),
    [parsedLines],
  );

  const renderedLines = useMemo(() => {
    const activeLine = parsedLines[currLineIndex];
    if (currLineIndex === -1 || activeLine === undefined)
      return cachedJoinedLines;

    const { timeMS, words } = activeLine;
    const formattedLine: [string, string] = ["", ""];
    words.forEach(({ word }, index) => {
      const hasSeen = activeWordIndex === -1 || index <= activeWordIndex;
      formattedLine[hasSeen ? 0 : 1] += word;
    });

    const copiedJoinLines = [...cachedJoinedLines];
    copiedJoinLines[currLineIndex] = { timeMS, line: formattedLine };
    return copiedJoinLines;
  }, [parsedLines, cachedJoinedLines, currLineIndex, activeWordIndex]);

  return (
    <MemoLyricList
      ref={listRef}
      data={renderedLines}
      //? Force all items to render, allowing `scrollToIndex` to work.
      initialNumToRender={renderedLines.length}
      onTouchStart={pauseAutoScroll}
      onTouchEnd={resumeAutoScroll} //? Resume auto-scroll if we just tap.
      onScrollEndDrag={resumeAutoScroll}
    />
  );
}

//#region Memoized Lyric List
type FormattedSynchronizedLine = {
  timeMS: number;
  line: string | [string, string];
};

const MemoLyricList = memo(
  function MemoLyricList(
    props: Omit<FlatListProps<FormattedSynchronizedLine>, "renderItem"> & {
      ref: FlatListRef<FormattedSynchronizedLine>;
    },
  ) {
    const { offset, extraTop } = use(LyricOffsetContext);
    const karaoke = useLyricStore((s) => s.karaoke);
    return (
      <RNGHFlatList
        {...props}
        keyExtractor={(_, index) => `${index}`}
        renderItem={({ item: { timeMS, line } }) => {
          if (typeof line === "string") {
            return (
              <Pressable onPress={() => PlaybackControls.seekTo(timeMS / 1000)}>
                <Em className="text-onSurfaceVariant/50 text-xl">{line}</Em>
              </Pressable>
            );
          } else {
            return (
              <Em
                className={cn("text-xl", {
                  "text-2xl": karaoke,
                  "text-primary": karaoke,
                })}
              >
                {line[0]}
                {line[1].length > 0 && (
                  <Text className="text-onSurfaceVariant/50">{line[1]}</Text>
                )}
              </Em>
            );
          }
        }}
        nestedScrollEnabled
        // Suppresses error when `scrollToIndex` fails.
        onScrollToIndexFailed={() => {}}
        className="w-full"
        contentContainerStyle={{
          paddingTop: offset + extraTop,
          paddingBottom: offset,
          gap: LINE_GAP,
        }}
        contentContainerClassName="px-4"
      />
    );
  },
  // We should only re-render the list when `data` changes.
  (prevProps, nextProps) =>
    JSON.stringify(prevProps.data) === JSON.stringify(nextProps.data),
);
//#endregion
