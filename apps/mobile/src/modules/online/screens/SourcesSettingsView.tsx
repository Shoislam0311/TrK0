// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { toast } from "@missingcore/ui/toast";
import { sourceHealth } from "@trk0/core";
import type { Trk0SourceHealth } from "@trk0/core";
import { useEffect, useState } from "react";
import { View } from "react-native";

import { usePreferenceStore } from "~/stores/Preference/store";
import { PreferenceTogglers } from "~/stores/Preference/actions";
import {
  AUDIO_SOURCE_IDS,
  AUDIO_SOURCE_LABELS,
  sourceSettingsStore,
  useEnabledSources,
  usePreferredSource,
  type AudioSourceId,
  type PreferredSource,
} from "../sourceSettings";

import { ListLayout } from "~/navigation/layouts/ListLayout";

import { clearAllQueries } from "~/lib/react-query";
import { Button } from "~/components/Form/Button";
import { RadioField } from "~/components/Form/Radio";
import { Switch } from "~/components/Form/Switch";
import { SegmentedList } from "~/components/List/Segmented";
import { StyledText } from "~/components/Typography/StyledText";

const SOURCES: {
  id: AudioSourceId;
  name: string;
  description: string;
}[] = [
  {
    id: "youtube",
    name: "YouTube Music",
    description:
      "InnerTube playback and YouTube Music radio recommendations. Best when signed in.",
  },
  {
    id: "jiosaavn",
    name: "JioSaavn",
    description: "Catalog search; up to 320 kbps.",
  },
  {
    id: "audius",
    name: "Audius",
    description: "Public independent music catalog.",
  },
  {
    id: "soundcloud",
    name: "SoundCloud",
    description: "Public catalog (MP3 / HLS AAC).",
  },
];

/** Per-source audio toggles, quality preference and live provider health. */
export default function SourcesSettings() {
  const prefer320 = usePreferenceStore((s) => s.prefer320);
  const enabled = useEnabledSources();
  const preferredSource = usePreferredSource();
  const [health, setHealth] = useState<Trk0SourceHealth[] | null>(null);
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setIsPending(true);
    setError(null);
    let nextHealth: Trk0SourceHealth[] | null = null;
    let nextError: string | null = null;
    try {
      nextHealth = await sourceHealth();
    } catch (err) {
      nextError =
        err instanceof Error ? err.message : "Could not load sources.";
    }
    if (nextError) setError(nextError);
    else setHealth(nextHealth);
    setIsPending(false);
  };

  useEffect(() => {
    void load();
  }, []);

  const toggleSource = async (id: AudioSourceId) => {
    try {
      await sourceSettingsStore.getState().setSourceEnabled(id, !enabled[id]);
      clearAllQueries();
    } catch (err) {
      console.log("[Sources] Could not update source.", err);
      toast.tError("feat.online.sourceToggleFailed");
    }
  };

  const selectDefaultSource = async (source: PreferredSource) => {
    try {
      await sourceSettingsStore.getState().setPreferredSource(source);
      clearAllQueries();
    } catch (err) {
      console.log("[Sources] Could not update default source.", err);
      toast.tError("feat.online.sourceToggleFailed");
    }
  };

  return (
    <ListLayout>
      <SegmentedList>
        <SegmentedList.Item
          labelText="Prefer 320kbps"
          supportingText="Request the 320 kbps JioSaavn tier when the track offers it."
          onPress={PreferenceTogglers.toggleKey("prefer320")}
          Trailing={<Switch enabled={prefer320} />}
        />
      </SegmentedList>

      <View className="gap-2">
        <View className="flex-row items-center justify-between px-1">
          <StyledText className="text-base font-medium">Sources</StyledText>
          <Button
            disabled={isPending}
            onPress={load}
            className="rounded-md px-3 py-1.5"
          >
            <StyledText className="text-primary text-sm">
              {isPending ? "Refreshing…" : "Refresh"}
            </StyledText>
          </Button>
        </View>
        <StyledText dim className="px-1 text-xs">
          Turn sources off to skip them for audio playback and radio
          recommendations. YouTube Music metadata, Home and lyrics still work
          when its audio source is off. No extension servers or add-on URLs.
        </StyledText>
        {error ? (
          <StyledText dim className="px-1 text-sm">
            {error}
          </StyledText>
        ) : null}
        <SegmentedList>
          {SOURCES.map((source) => {
            const info = health?.find((entry) => entry.name === source.id);
            const status = info
              ? [
                  info.kind,
                  info.available ? "Available" : "Paused",
                  `${info.failures} ${info.failures === 1 ? "failure" : "failures"}`,
                ].join(" · ")
              : null;
            return (
              <SegmentedList.Item
                key={source.id}
                labelText={source.name}
                supportingText={
                  enabled[source.id]
                    ? status
                      ? `${source.description} ${status}`
                      : source.description
                    : "Off — skipped for playback and recommendations."
                }
                onPress={() => void toggleSource(source.id)}
                Trailing={<Switch enabled={enabled[source.id]} />}
              />
            );
          })}
        </SegmentedList>
        {Object.values(enabled).every((value) => !value) ? (
          <StyledText dim className="text-error px-1 text-xs">
            All audio sources are off; playback will fail until at least one is
            enabled.
          </StyledText>
        ) : null}
      </View>

      <View className="gap-2">
        <StyledText className="px-1 text-base font-medium">
          Default source
        </StyledText>
        <StyledText dim className="px-1 text-xs">
          Applies unless a track has its own source chosen from the Audio source
          sheet. Unavailable sources are skipped automatically.
        </StyledText>
        <View className="bg-surfaceContainerLowest gap-2 rounded-xl p-2">
          {(["auto", ...AUDIO_SOURCE_IDS] as PreferredSource[]).map(
            (option) => {
              const isAuto = option === "auto";
              const isEnabled = isAuto || enabled[option];
              const name = isAuto
                ? "Auto (recommended)"
                : AUDIO_SOURCE_LABELS[option];
              const detail = isAuto
                ? "Use enabled sources in priority order."
                : isEnabled
                  ? "Force this source for playback and downloads."
                  : "Disabled above.";
              return (
                <RadioField
                  key={option}
                  selected={preferredSource === option}
                  disabled={!isEnabled}
                  onSelect={() => void selectDefaultSource(option)}
                >
                  <View className="shrink grow">
                    <StyledText>{name}</StyledText>
                    <StyledText dim className="text-xs">
                      {detail}
                    </StyledText>
                  </View>
                </RadioField>
              );
            },
          )}
        </View>
      </View>
    </ListLayout>
  );
}
