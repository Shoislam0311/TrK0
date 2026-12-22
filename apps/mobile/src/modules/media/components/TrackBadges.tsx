// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { View } from "react-native";

import type { SupportedIconName } from "~/resources/icons";
import { Icon } from "~/resources/icons";

import { cn } from "~/lib/style";
import { StyledText } from "~/components/Typography/StyledText";

export type TrackBadgeSource = {
  source?: string | null;
  format?: string | null;
  bitrate?: number | null;
  sampleRate?: number | null;
  downloadPath?: string | null;
};

export function formatCodecLabel(format: string) {
  const lower = format.toLowerCase();
  if (lower.includes("flac")) return "FLAC";
  if (lower.includes("opus")) return "Opus";
  if (lower.includes("webm")) return "Opus";
  if (lower.includes("vorbis") || lower.includes("ogg")) return "Vorbis";
  if (lower.includes("mp3") || lower.includes("mpeg")) return "MP3";
  if (lower.includes("aac") || lower.includes("m4a") || lower.includes("mp4"))
    return "AAC";
  if (lower.includes("wav")) return "WAV";
  if (lower.includes("alac")) return "ALAC";
  return null;
}

/** Returns concise quality/source badge strings for a track. */
export function getTrackBadges(track: TrackBadgeSource): string[] {
  const badges: string[] = [];
  const isOnline = track.source === "youtube";

  if (track.format) {
    const codec = formatCodecLabel(track.format);
    if (codec) badges.push(codec);
  }

  if (typeof track.bitrate === "number" && track.bitrate > 0) {
    const kbps = Math.round(track.bitrate / 1000);
    if (kbps > 0) badges.push(`${kbps} kbps`);
  }

  if (typeof track.sampleRate === "number" && track.sampleRate >= 96_000) {
    badges.push("Hi-Res");
  }

  if (isOnline) {
    badges.push(track.downloadPath ? "Downloaded" : "YouTube Music");
    if (!track.downloadPath) badges.push("Stream");
  }

  // Keep rows scannable.
  return badges.slice(0, 4);
}

export function TrackBadges({
  track,
  className,
}: {
  track: TrackBadgeSource;
  className?: string;
}) {
  const badges = getTrackBadges(track);
  if (badges.length === 0) return null;
  return (
    <View className={cn("flex-row flex-wrap items-center gap-1", className)}>
      {badges.map((label) => (
        <Badge key={label}>{label}</Badge>
      ))}
    </View>
  );
}

export function Badge(props: {
  icon?: SupportedIconName;
  children: string;
}) {
  return (
    <View className="flex-row items-center gap-1 rounded-[6px] bg-surfaceContainerHigh px-2 py-1">
      {props.icon ? <Icon name={props.icon} size={14} /> : null}
      <StyledText className="text-xxs/tight">{props.children}</StyledText>
    </View>
  );
}
