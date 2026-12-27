// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { toast } from "@missingcore/ui/toast";
import { useNavigation } from "@react-navigation/native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { Share, View } from "react-native";

import { Queue } from "~/stores/Playback/actions";
import { usePreferenceStore } from "~/stores/Preference/store";
import {
  deleteDownloadedTrack,
  downloadOnlineTrack,
} from "~/data/online/downloads";

import { shareFile } from "~/lib/file-system";
import { clearAllQueries, mutateGuard } from "~/lib/react-query";
import { abbreviateBitRate, abbreviateSize } from "~/utils/number";
import { q } from "~/_next/data/key-store";
import { LocalMediaAdapter } from "~/_next/data/local-media";
import type { MediaItem } from "~/_next/data/types";
import { useTheme } from "~/_next/shared/modules/theme";
import { Icon } from "~/_next/shared/ui/_primitives/icon";
import { Pressable } from "~/_next/shared/ui/_primitives/pressable";
import { ScrollView } from "~/_next/shared/ui/_primitives/scroll-view";
import { Avatar } from "~/_next/shared/ui/avatar";
import { ChipButton } from "~/_next/shared/ui/button/chip-button";
import { IconButton } from "~/_next/shared/ui/button/icon-button";
import { TextButton } from "~/_next/shared/ui/button/text-button";
import { Divider } from "~/_next/shared/ui/divider";
import { TransitionGradient } from "~/_next/shared/ui/gradient";
import { Marquee } from "~/_next/shared/ui/marquee";
import { ConfirmAction } from "~/_next/shared/ui/overlay/confirm-action";
import type { SheetRef } from "~/_next/shared/ui/overlay/sheet";
import {
  ScrollableSheet,
  useSheetAction,
  useSheetRef,
} from "~/_next/shared/ui/overlay/sheet";
import { Text } from "~/_next/shared/ui/typography";
import { Epoch, Seconds } from "~/_next/shared/utils/date";
import { isNumber, isString } from "~/_next/shared/utils/validation";
import { PlaylistSheetBase } from "./playlist-sheet-base";
import { useMediaOverlayStore } from "./store";
import { TrackFavoriteButton } from "../../components/button-favorite";

export function TrackSheet(props: { ref: SheetRef }) {
  const data = useMediaOverlayStore((s) => s.trackData);
  const playlistSheetRef = useSheetRef();
  return (
    <>
      <ScrollableSheet ref={props.ref}>
        {data ? (
          <>
            <Header key={data.id} data={data} />
            <ArtistsLink data={data} />
            <PrimaryActions
              key={`${data.id}:${data.downloadPath ?? ""}`}
              data={data}
              presentPlaylistSheet={() => playlistSheetRef.current?.present()}
            />
            <Metadata data={data} />
            <QueueActions data={data} />
          </>
        ) : null}
      </ScrollableSheet>
      {data ? (
        <TrackToPlaylistsSheet ref={playlistSheetRef} trackId={data.id} />
      ) : null}
    </>
  );
}

function TrackToPlaylistsSheet({
  ref,
  trackId,
}: {
  ref: SheetRef;
  trackId: string;
}) {
  const { data: inLists } = useQuery({
    queryKey: q.track.playlists(trackId),
    queryFn: () => LocalMediaAdapter.track.playlists(trackId),
    enabled: trackId !== "",
  });
  const insertAtEnd = usePreferenceStore((s) => s.insertAtEndOfPlaylist);

  const onToggleInPlaylist = useCallback(
    async (playlistName: string) => {
      await LocalMediaAdapter.playlist.toggleTrack(
        { trackId, playlistName },
        insertAtEnd,
      );
    },
    [trackId, insertAtEnd],
  );

  return (
    <PlaylistSheetBase
      ref={ref}
      initiallyInLists={inLists}
      onToggleInPlaylist={onToggleInPlaylist}
    />
  );
}

function Header({
  data: { id, name, artwork, album, uri, source, externalId, onlineAlbum },
}: {
  data: MediaItem.Track;
}) {
  const { t } = useTranslation();
  const navigation = useNavigation();
  const sheetAction = useSheetAction();
  const isOnline = source === "youtube";
  const albumName = onlineAlbum || album?.name;
  const share = async () => {
    if (isOnline && externalId) {
      try {
        await Share.share({
          message: `${name}\nhttps://music.youtube.com/watch?v=${externalId}`,
        });
      } catch {}
      return;
    }
    await shareFile(uri);
  };
  return (
    <View className="relative overflow-hidden rounded-t-lg">
      <Avatar src={artwork} contentFit="cover" className="h-40 w-full" />
      <TransitionGradient color="background" className="absolute inset-0" />
      <View className="absolute inset-x-0 bottom-0 flex-row items-center p-2">
        <View className="shrink grow">
          <Marquee>
            <Text bold size="title2">
              {name}
            </Text>
          </Marquee>
          <Marquee>
            <Pressable
              onPress={sheetAction(() =>
                navigation.navigate("Album", { id: album?.id ?? "" }),
              )}
              disabled={!album || isOnline}
            >
              <Text color="secondaryLabel">{albumName || "—"}</Text>
            </Pressable>
          </Marquee>
        </View>
        <View className="flex-row items-center">
          <TrackFavoriteButton id={id} />
          <IconButton
            icon="share"
            aria-label={t("term.share")}
            onPress={() => void share()}
          />
        </View>
      </View>
    </View>
  );
}

function ArtistsLink({ data }: { data: MediaItem.Track }) {
  const navigation = useNavigation();
  const sheetAction = useSheetAction();
  if (data.source === "youtube") {
    const artist = data.onlineArtist?.trim();
    if (!artist) return null;
    return (
      <>
        <ScrollView
          horizontal
          className="-mx-2"
          contentContainerClassName="gap-2 px-2"
        >
          <ChipButton
            label={artist}
            onPress={sheetAction(() =>
              navigation.navigate("OnlineSearch", {
                initialQuery: artist,
                initialFilter: "artists",
              }),
            )}
            Leading={
              <Avatar
                src={data.artwork}
                fallback="face"
                className="m-0.5 mr-0 size-9 rounded-full"
              />
            }
            filled
            color="secondaryBackground"
          />
        </ScrollView>
        <Divider />
      </>
    );
  }
  const { artists } = data;
  if (!artists) return null;
  return (
    <>
      <ScrollView
        horizontal
        className="-mx-2"
        contentContainerClassName="gap-2 px-2"
      >
        {artists.map(({ name, artwork }) => (
          <ChipButton
            key={name}
            label={name}
            onPress={sheetAction(() =>
              navigation.navigate("Artist", { id: name }),
            )}
            Leading={
              <Avatar
                src={artwork}
                fallback="face"
                className="m-0.5 mr-0 size-9 rounded-full"
              />
            }
            filled
            color="secondaryBackground"
          />
        ))}
      </ScrollView>
      <Divider />
    </>
  );
}

function DownloadAction({
  data: { id, downloadPath },
}: {
  data: MediaItem.Track;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const sheetAction = useSheetAction();
  const [isDownloading, setIsDownloading] = useState(false);
  const [isDownloaded, setIsDownloaded] = useState(Boolean(downloadPath));
  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["online", "downloads"] });
    qc.invalidateQueries({ queryKey: ["online", "library"] });
    qc.invalidateQueries({ queryKey: q.track.detail(id) });
  };

  const download = async () => {
    setIsDownloading(true);
    toast.t("feat.online.downloading");
    try {
      await downloadOnlineTrack(id);
      setIsDownloaded(true);
      toast.t("feat.online.downloaded");
      invalidate();
    } catch {
      toast.tError("feat.online.downloadFailed");
    }
    setIsDownloading(false);
  };

  const removeDownload = async () => {
    try {
      await deleteDownloadedTrack(id);
      setIsDownloaded(false);
      toast.t("feat.online.removeDownload");
      invalidate();
    } catch {
      toast.tError("err.flow.generic.title");
    }
  };

  return isDownloaded ? (
    <IconButton
      icon="trash"
      aria-label={t("feat.online.removeDownload")}
      onPress={sheetAction(() => void removeDownload())}
      filled
      color="tertiaryBackgroundAlpha"
    />
  ) : (
    <IconButton
      icon="arrow-bar-to-down"
      aria-label={t("feat.online.download")}
      onPress={sheetAction(() => void download())}
      disabled={isDownloading}
      filled
      color="tertiaryBackgroundAlpha"
    />
  );
}

function PrimaryActions({
  data,
  presentPlaylistSheet,
}: {
  data: MediaItem.Track;
  presentPlaylistSheet: VoidFunction;
}) {
  const { t } = useTranslation();
  const navigation = useNavigation();
  const sheetAction = useSheetAction();
  const isOnline = data.source === "youtube";
  const hideTrack = useMutation({
    mutationFn: () => LocalMediaAdapter.track.hide([data.id]),
    onSuccess: async () => {
      clearAllQueries();
      await Queue.removeIds([data.id]);
    },
  });

  return (
    <View className="flex-row gap-2">
      <TextButton
        icon="playlist-add"
        label={t("feat.modalTrack.extra.addToPlaylist")}
        onPress={sheetAction(presentPlaylistSheet)}
        filled
        color="tertiaryBackground"
      />
      {isOnline ? (
        <DownloadAction data={data} />
      ) : (
        <>
          <IconButton
            icon="pencil"
            aria-label={t("form.edit")}
            onPress={sheetAction(() =>
              navigation.navigate("ModifyTrack", { id: data.id }),
            )}
            filled
            color="tertiaryBackgroundAlpha"
          />
          <IconButton
            icon="message"
            aria-label={t("feat.lyrics.title")}
            onPress={sheetAction(() =>
              navigation.navigate("LyricForm", { trackId: data.id }),
            )}
            filled
            color="tertiaryBackgroundAlpha"
          />
          <ConfirmAction
            prompt={[t("template.entryHide", { name: data.name })]}
          >
            <IconButton
              icon="trash"
              aria-label={t("template.entryHide", { name: data.name })}
              onPress={sheetAction(() => mutateGuard(hideTrack))}
              filled
              color="tertiaryBackgroundAlpha"
            />
          </ConfirmAction>
        </>
      )}
    </View>
  );
}

function QueueActions({ data: { id, name } }: { data: MediaItem.Track }) {
  const { t } = useTranslation();
  return (
    <View className="flex-row gap-2">
      <TextButton
        icon="arrow-bar-to-up"
        label={t("feat.queue.extra.playNext")}
        onPress={() => Queue.add({ id, name })}
        filled
        color="tertiaryBackgroundAlpha"
        className="rounded-lg"
      />
      <TextButton
        icon="arrow-bar-to-down"
        label={t("feat.queue.extra.playLast")}
        onPress={() => Queue.addToEnd({ id, name })}
        filled
        color="tertiaryBackground"
      />
    </View>
  );
}

function Metadata({
  data: { metadata, modificationTime, uri, duration },
}: {
  data: MediaItem.Track;
}) {
  const { secondaryBackground, tertiaryBackground } = useTheme().colors;
  return (
    <View
      style={{ backgroundColor: secondaryBackground }}
      className="gap-2 rounded-lg p-3"
    >
      <Marquee contentContainerClassName="grow flex-row justify-between gap-2">
        <Text size="caption1">
          {isNumber(metadata?.bitrate)
            ? abbreviateBitRate(metadata.bitrate)
            : "—"}
        </Text>
        <Text size="caption1">
          {isNumber(metadata?.sampleRate) ? `${metadata.sampleRate} Hz` : "—"}
        </Text>
        <Text size="caption1">
          {isNumber(metadata?.size) ? abbreviateSize(metadata.size) : "—"}
        </Text>
        <View className="flex-row items-center gap-1">
          <Icon name="pencil" size={16} />
          <Text size="caption1">
            {Epoch.toDateAbbreviation(modificationTime)}
          </Text>
        </View>
      </Marquee>
      <Divider />
      <View className="flex-row items-center gap-2">
        <Marquee wrapperClassName="grow">
          <Text size="caption1">{uri}</Text>
        </Marquee>
        {isString(metadata?.format) ? (
          <View
            className="rounded-sm px-1.5 py-1"
            style={{ backgroundColor: tertiaryBackground }}
          >
            <Text size="caption1">{metadata.format.toUpperCase()}</Text>
          </View>
        ) : null}
        <View
          className="flex-row items-center gap-1 rounded-sm px-1.5 py-1"
          style={{ backgroundColor: tertiaryBackground }}
        >
          <Icon name="clock" size={16} />
          <Text size="caption1">{Seconds.toReadableTime(duration)}</Text>
        </View>
      </View>
    </View>
  );
}
