// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { useState } from "react";
import { View } from "react-native";

import type { Trk0Track } from "@trk0/core";
import { saveOnlineList, searchOnline } from "~/data/online/api";

import { ScrollView } from "~/components/Base/ScrollView";
import { Button } from "~/components/Form/Button";
import { TextInput } from "~/components/Form/Input";
import { StyledText } from "~/components/Typography/StyledText";
import { SearchResult } from "~/modules/search/components/SearchResult";

/** One pasted line → the search phrase we send to the provider. */
function parseLine(line: string) {
  const [title, ...rest] = line.split(" - ");
  const artist = rest.join(" - ").trim();
  return { title: (title ?? "").trim(), artist };
}

export default function SpotifyImport() {
  const [text, setText] = useState("");
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number }>();
  const [summary, setSummary] = useState<string>();
  const [imported, setImported] = useState<Trk0Track[]>([]);

  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const runImport = async () => {
    if (importing || lines.length === 0) return;
    setImporting(true);
    setImported([]);
    setSummary(undefined);

    const total = lines.length;
    const tracks: Trk0Track[] = [];
    for (const [index, line] of lines.entries()) {
      setProgress({ done: index + 1, total });
      const { title, artist } = parseLine(line);
      const query = artist ? `${title} ${artist}` : title;
      try {
        const results = await searchOnline(query, "songs", 1);
        const track = results.tracks[0];
        if (track) tracks.push(track);
      } catch {
        // Non-fatal: keep importing the remaining lines.
      }
    }

    try {
      if (tracks.length > 0) {
        await saveOnlineList({
          id: `online:import-${Date.now()}`,
          name: "Imported playlist",
          tracks,
        });
      }
      setImported(tracks);
      setSummary(`Imported ${tracks.length} of ${total} tracks`);
    } catch (err) {
      setSummary(
        `Imported ${tracks.length} of ${total} tracks — save failed: ${
          err instanceof Error ? err.message : "unknown error"
        }`,
      );
    } finally {
      setImporting(false);
      setProgress(undefined);
    }
  };

  return (
    <View className="shrink grow gap-3 px-4 pt-safe">
      <TextInput
        value={text}
        onChangeText={setText}
        editable={!importing}
        multiline
        placeholder={"One track per line: Title - Artist"}
        textAlignVertical="top"
        className="min-h-40 grow py-2"
      />
      <StyledText dim className="text-xs">
        {progress
          ? `Importing ${progress.done}/${progress.total}...`
          : `${lines.length} lines ready`}
      </StyledText>
      <Button
        disabled={importing || lines.length === 0}
        onPress={() => void runImport()}
        className="rounded-sm"
      >
        <StyledText bold className="text-center text-sm text-onPrimary">
          Import to playlist
        </StyledText>
      </Button>
      {summary ? (
        <StyledText bold className="text-sm">
          {summary}
        </StyledText>
      ) : null}
      <ScrollView contentContainerClassName="grow gap-2 pb-safe-offset-4">
        {imported.map((track) => (
          <SearchResult
            key={track.id}
            type="track"
            title={track.title}
            description={[track.artist, track.album].filter(Boolean).join(" • ")}
            imageSource={track.thumbnailUrl}
            className="mb-2"
          />
        ))}
      </ScrollView>
    </View>
  );
}
