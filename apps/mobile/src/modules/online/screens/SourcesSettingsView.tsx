// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { sourceHealth } from "@trk0/core";
import type { Trk0SourceHealth } from "@trk0/core";
import { useEffect, useState } from "react";
import { View } from "react-native";

import { usePreferenceStore } from "~/stores/Preference/store";
import { PreferenceTogglers } from "~/stores/Preference/actions";

import { ListLayout } from "~/navigation/layouts/ListLayout";

import { Button } from "~/components/Form/Button";
import { Switch } from "~/components/Form/Switch";
import { SegmentedList } from "~/components/List/Segmented";
import { StyledText } from "~/components/Typography/StyledText";

const MAX_ERROR_LENGTH = 90;

/** Quality preferences for the built-in sources + live provider health. */
export default function SourcesSettings() {
  const prefer320 = usePreferenceStore((s) => s.prefer320);
  const preferLossless = usePreferenceStore((s) => s.preferLossless);
  const [health, setHealth] = useState<Trk0SourceHealth[] | null>(null);
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setIsPending(true);
    setError(null);
    try {
      setHealth(await sourceHealth());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load sources.");
    } finally {
      setIsPending(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  return (
    <ListLayout>
      <SegmentedList>
        <SegmentedList.Item
          labelText="Prefer 320kbps"
          supportingText="Use the built-in 320kbps provider before falling back to YouTube."
          onPress={PreferenceTogglers.toggleKey("prefer320")}
          Trailing={<Switch enabled={prefer320} />}
        />
        <SegmentedList.Item
          labelText="Prefer Lossless"
          supportingText="Try the built-in lossless providers first. Slower, and may fall back to 320kbps."
          onPress={PreferenceTogglers.toggleKey("preferLossless")}
          Trailing={<Switch enabled={preferLossless} />}
        />
      </SegmentedList>

      <SegmentedList>
        <SegmentedList.Item
          labelText="Built-in Sources"
          supportingText="TrK0 ships its own source providers, so there's no server to configure or add-on URL to enter. Sources are used automatically, and playback falls back to YouTube when they're unavailable."
        />
      </SegmentedList>

      <View className="gap-2">
        <View className="flex-row items-center justify-between px-1">
          <StyledText className="text-base font-medium">Providers</StyledText>
          <Button
            disabled={isPending}
            onPress={load}
            className="rounded-md px-3 py-1.5"
          >
            <StyledText className="text-sm text-primary">
              {isPending ? "Refreshing…" : "Refresh"}
            </StyledText>
          </Button>
        </View>

        {error ? (
          <StyledText dim className="px-1 text-sm">
            {error}
          </StyledText>
        ) : null}

        {health && health.length > 0 ? (
          <SegmentedList>
            {health.map((provider) => (
              <SegmentedList.Item
                key={provider.name}
                labelText={provider.name}
                supportingText={describeHealth(provider)}
              />
            ))}
          </SegmentedList>
        ) : (
          <StyledText dim className="px-1 text-sm">
            {isPending ? "Loading providers…" : "No providers reported."}
          </StyledText>
        )}
      </View>
    </ListLayout>
  );
}

function describeHealth(provider: Trk0SourceHealth) {
  const parts = [
    provider.kind,
    provider.available ? "Available" : "Paused",
    `${provider.failures} ${provider.failures === 1 ? "failure" : "failures"}`,
  ];
  if (provider.lastError)
    parts.push(`Last error: ${truncate(provider.lastError, MAX_ERROR_LENGTH)}`);
  return parts.join(" · ");
}

function truncate(value: string, max: number) {
  return value.length > max ? `${value.slice(0, max)}…` : value;
}
