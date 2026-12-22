// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { useCallback, useState } from "react";
import { View } from "react-native";

import { integrationStore, useIntegrationStore } from "../core/store";
import { flushOutbox } from "../core/scrobble";

import { ListLayout } from "~/navigation/layouts/ListLayout";

import { Button } from "~/components/Form/Button";
import { TextInput } from "~/components/Form/Input";
import { Switch } from "~/components/Form/Switch";
import { SegmentedList } from "~/components/List/Segmented";
import { Em, StyledText } from "~/components/Typography/StyledText";

/**
 * Scrobbling settings for ListenBrainz and Last.fm.
 *
 * Note: credentials are persisted unencrypted in AsyncStorage via the
 * integration store — they're personal API tokens, not account passwords.
 */
export default function ScrobblingSettings() {
  const listenbrainzEnabled = useIntegrationStore((s) => s.listenbrainzEnabled);
  const listenbrainzToken = useIntegrationStore((s) => s.listenbrainzToken);
  const lastfmEnabled = useIntegrationStore((s) => s.lastfmEnabled);
  const lastfmApiKey = useIntegrationStore((s) => s.lastfmApiKey);
  const lastfmApiSecret = useIntegrationStore((s) => s.lastfmApiSecret);
  const lastfmSessionKey = useIntegrationStore((s) => s.lastfmSessionKey);
  const pendingCount = useIntegrationStore((s) => s.outbox.length);

  const [status, setStatus] = useState("");
  const [isFlushing, setIsFlushing] = useState(false);

  const toggle = useCallback(
    (field: "listenbrainzEnabled" | "lastfmEnabled") => {
      const next = !integrationStore.getState()[field];
      integrationStore.setState({ [field]: next });
      setStatus(next ? "Enabled" : "Disabled");
    },
    [],
  );

  const setField = useCallback(
    (
      field:
        | "listenbrainzToken"
        | "lastfmApiKey"
        | "lastfmApiSecret"
        | "lastfmSessionKey",
      value: string,
    ) => {
      integrationStore.setState({ [field]: value.trim() });
      setStatus("Saved");
    },
    [],
  );

  const onFlush = useCallback(async () => {
    setIsFlushing(true);
    setStatus("Flushing…");
    await flushOutbox();
    setIsFlushing(false);
    const remaining = integrationStore.getState().outbox.length;
    setStatus(
      remaining === 0
        ? "All pending scrobbles sent."
        : `${remaining} scrobble(s) still pending.`,
    );
  }, []);

  return (
    <ListLayout>
      <SegmentedList>
        <SegmentedList.Item
          labelText="ListenBrainz"
          supportingText="Submit listens using a user token."
          onPress={() => toggle("listenbrainzEnabled")}
          Trailing={<Switch enabled={listenbrainzEnabled} />}
        />
      </SegmentedList>
      {listenbrainzEnabled ? (
        <View className="gap-2 rounded-md bg-surfaceContainerLowest p-4">
          <Em>User token</Em>
          <TextInput
            value={listenbrainzToken}
            onChangeText={(text) => setField("listenbrainzToken", text)}
            placeholder="ListenBrainz token"
            autoCapitalize="none"
            autoCorrect={false}
            secureTextEntry
          />
        </View>
      ) : null}

      <SegmentedList>
        <SegmentedList.Item
          labelText="Last.fm"
          supportingText="Submit scrobbles using an API key and session key."
          onPress={() => toggle("lastfmEnabled")}
          Trailing={<Switch enabled={lastfmEnabled} />}
        />
      </SegmentedList>
      {lastfmEnabled ? (
        <View className="gap-2 rounded-md bg-surfaceContainerLowest p-4">
          <Em>API key</Em>
          <TextInput
            value={lastfmApiKey}
            onChangeText={(text) => setField("lastfmApiKey", text)}
            placeholder="Last.fm API key"
            autoCapitalize="none"
            autoCorrect={false}
          />
          <Em>Shared secret</Em>
          <TextInput
            value={lastfmApiSecret}
            onChangeText={(text) => setField("lastfmApiSecret", text)}
            placeholder="Last.fm shared secret"
            autoCapitalize="none"
            autoCorrect={false}
            secureTextEntry
          />
          <Em>Session key</Em>
          <TextInput
            value={lastfmSessionKey}
            onChangeText={(text) => setField("lastfmSessionKey", text)}
            placeholder="Last.fm session key"
            autoCapitalize="none"
            autoCorrect={false}
            secureTextEntry
          />
          <StyledText dim>
            These values are stored unencrypted on this device.
          </StyledText>
        </View>
      ) : null}

      <SegmentedList>
        <SegmentedList.Item
          labelText="Pending scrobbles"
          supportingText={`${pendingCount} queued`}
        />
      </SegmentedList>
      <Button
        onPress={onFlush}
        disabled={isFlushing || pendingCount === 0}
        className="items-center rounded-md"
      >
        <Em>Flush outbox now</Em>
      </Button>

      {status ? (
        <StyledText dim className="text-center">
          {status}
        </StyledText>
      ) : null}
    </ListLayout>
  );
}
