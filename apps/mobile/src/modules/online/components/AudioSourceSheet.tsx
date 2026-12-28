// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { toast } from "@missingcore/ui/toast";
import { useQueries } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { resolveBestStream } from "@trk0/core";
import { getTrack } from "~/data/track/api";
import { getArtistsString } from "~/data/artist/utils";
import { preferenceStore } from "~/stores/Preference/store";
import { playbackStore } from "~/stores/Playback/store";
import { PlaybackControls } from "~/stores/Playback/actions";
import {
  AUDIO_SOURCE_IDS,
  AUDIO_SOURCE_LABELS,
  sourceSettingsStore,
  useEnabledSources,
  usePreferredSource,
  useTrackSourceOverride,
  type AudioSourceId,
  type PreferredSource,
} from "../sourceSettings";

import { FlatList } from "~/components/Base/List";
import { RadioField } from "~/components/Form/Radio";
import { DetachedSheet } from "~/components/Sheet";
import { useEnableSheetScroll } from "~/components/Sheet/useEnableSheetScroll";
import type { TrueSheetRef } from "~/components/Sheet/useSheetRef";
import { StyledText } from "~/components/Typography/StyledText";

type Props = {
  ref: TrueSheetRef;
  trackId: string;
  active: boolean;
  onClose: VoidFunction;
};

/**
 * Per-track audio source selector (same availability model as the lyrics
 * provider sheet): each enabled source is probed for the track, unavailable
 * or disabled sources are shown disabled and cannot be selected.
 */
export function AudioSourceSheet(props: Props) {
  const { t } = useTranslation();
  const enabled = useEnabledSources();
  const preferred = usePreferredSource();
  const override = useTrackSourceOverride(props.trackId);
  const sheetListHandlers = useEnableSheetScroll();

  const availability = useQueries({
    queries: AUDIO_SOURCE_IDS.map((source) => ({
      queryKey: [
        "audio",
        "availability",
        props.trackId,
        source,
        enabled[source],
      ],
      queryFn: async ({ signal }) => {
        if (!enabled[source]) return false;
        const track = await getTrack(props.trackId);
        if (!track || track.source !== "youtube") return false;
        const externalId = track.externalId ?? track.id;
        const artist =
          getArtistsString(track.artists, "") || track.onlineArtist || "";
        const durationMs =
          track.duration > 0 ? Math.round(track.duration * 1000) : null;
        try {
          const stream = await resolveBestStream(
            externalId,
            track.name,
            artist,
            durationMs,
            false,
            preferenceStore.getState().prefer320,
            source,
          );
          return Boolean(stream.url);
        } catch (err) {
          if (!signal.aborted)
            console.log(`[Sources] ${source} unavailable for track.`, err);
          return false;
        }
      },
      enabled: props.active && Boolean(props.trackId),
      staleTime: 5 * 60 * 1000,
      retry: false,
    })),
  });

  const sourceOptions = AUDIO_SOURCE_IDS.map((id, index) => {
    const query = availability[index];
    const isEnabled = enabled[id];
    const pending =
      props.active &&
      isEnabled &&
      Boolean(query?.isPending || query?.isFetching);
    const available = isEnabled && query?.data === true;
    return {
      id: id as PreferredSource,
      name: AUDIO_SOURCE_LABELS[id],
      available,
      pending,
      enabled: isEnabled,
      detail: !isEnabled
        ? "Disabled in Audio Sources"
        : pending
          ? "Checking…"
          : available
            ? undefined
            : "Not available for this track",
    };
  });
  // Enabled sources first; within them available ones before pending/unavailable.
  const sortedSources = [...sourceOptions].sort((a, b) => {
    if (a.enabled !== b.enabled) return Number(b.enabled) - Number(a.enabled);
    if (a.available !== b.available)
      return Number(b.available) - Number(a.available);
    return 0;
  });

  const anyPending = sourceOptions.some((option) => option.pending);
  const anyAvailable = sourceOptions.some((option) => option.available);
  const autoPending = props.active && anyPending;
  // Keep Auto selectable when a per-track override is active even if every
  // probe failed, so the user is never trapped on a forced source.
  const autoAvailable = anyAvailable || override !== "auto";
  const options = [
    {
      id: "auto" as PreferredSource,
      name: t("feat.online.audioSourceAuto"),
      detail:
        preferred === "auto"
          ? "Uses the enabled source priority order"
          : `Uses default: ${AUDIO_SOURCE_LABELS[preferred]}`,
      available: autoAvailable,
      pending: autoPending,
      enabled: true,
    },
    ...sortedSources,
  ];

  const select = async (choice: PreferredSource) => {
    try {
      await sourceSettingsStore
        .getState()
        .setTrackSource(props.trackId, choice);
      const activeTrack = playbackStore.getState().activeTrack;
      if (
        activeTrack?.id === props.trackId &&
        activeTrack.source === "youtube"
      ) {
        const position = playbackStore.getState().lastPosition;
        await PlaybackControls.loadCurrentTrack();
        const current = playbackStore.getState().activeTrack;
        if (current?.id === props.trackId && position > 1) {
          void PlaybackControls.seekTo(position);
        }
      }
    } catch (err) {
      console.log("[Sources] Could not select audio source.", err);
      toast.tError("feat.online.sourceToggleFailed");
    }
    props.ref.current?.dismiss();
  };

  return (
    <DetachedSheet
      ref={props.ref}
      titleKey="feat.online.audioSource"
      onCleanup={props.onClose}
      contentContainerClassName="pb-0"
    >
      <FlatList
        accessibilityRole="radiogroup"
        data={options}
        keyExtractor={({ id }) => id}
        renderItem={({ item }) => (
          <RadioField
            selected={override === item.id}
            disabled={item.pending || !item.available}
            onSelect={() => void select(item.id)}
          >
            <View className="shrink grow">
              <StyledText>{item.name}</StyledText>
              {item.detail ? (
                <StyledText dim className="text-xs">
                  {item.detail}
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
