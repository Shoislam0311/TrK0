// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { TrueSheet } from "@lodev09/react-native-true-sheet";
import { useNavigation, useNavigationState } from "@react-navigation/native";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { Share, View } from "react-native";
import { toast } from "@missingcore/ui/toast";

import type { SupportedIconName } from "~/resources/icons";
import { Icon } from "~/resources/icons";
import { toggleTrackInPlaylist } from "~/data/track/api";
import { startRadioFromTrack } from "~/modules/online/actions";
import { AudioSourceSheet } from "~/modules/online/components/AudioSourceSheet";
import {
  AUDIO_SOURCE_LABELS,
  useEnabledSources,
  usePreferredSource,
  useTrackSourceOverride,
} from "~/modules/online/sourceSettings";
import {
  deleteDownloadedTrack,
  downloadOnlineTrack,
} from "~/data/online/downloads";
import {
  useHideTrack,
  useToggleTrackInPlaylist,
  useTrackFavoriteStatus,
  useTrackPlaylists,
} from "~/data/track/queries";
import type { Track } from "~/data/track/types";
import { Queue } from "~/stores/Playback/actions";
import { usePreferenceStore } from "~/stores/Preference/store";
import { useSessionStore } from "~/stores/Session/store";

import { TrackArtworkSheet } from "~/navigation/sheets/ArtworkSheet";

import { shareFile } from "~/lib/file-system";
import { mutateGuard } from "~/lib/react-query";
import { Epoch, Seconds } from "~/utils/date";
import { abbreviateBitRate, abbreviateSize } from "~/utils/number";
import { Pressable } from "~/components/Base/Pressable";
import { Divider } from "~/components/Divider";
import { IconButton } from "~/components/Form/Button/Icon";
import { Marquee } from "~/components/Marquee";
import { DetachedSheet } from "~/components/Sheet";
import { ExtendedTButton } from "~/components/Form/Button";
import { SheetButtonGroup } from "~/components/Sheet/SheetButtonGroup";
import { useSheetRef } from "~/components/Sheet/useSheetRef";
import { StyledText } from "~/components/Typography/StyledText";
import { getTrackShareUrl } from "~/modules/integrations/core/share";
import { FavoritesPlaylistKey } from "~/modules/media/constants";
import { AddToPlaylistsSheetBase } from "~/modules/media/components/AddToPlaylistsSheetBase";
import { ArtistsLink } from "~/modules/media/components/ArtistsLink";
import { MediaImage } from "~/modules/media/components/MediaImage";

const TRACK_GLOBAL_SHEET_KEY = "TrackSheet";
const TRACK_PLAYLIST_GLOBAL_SHEET_KEY = "TrackToPlaylistsSheet";

/** Displays information about a track and enables adding it to playlists. */
export function TrackSheet() {
  const data = useSessionStore((s) => s.displayedTrack);
  const trackArtworkSheetRef = useSheetRef();
  const audioSourceSheetRef = useSheetRef();
  const [audioSourceOpen, setAudioSourceOpen] = useState(false);
  const enabledSources = useEnabledSources();
  const preferredSource = usePreferredSource();
  const trackOverride = useTrackSourceOverride(data?.id);
  const activeSource =
    trackOverride !== "auto" && enabledSources[trackOverride]
      ? trackOverride
      : preferredSource !== "auto" && enabledSources[preferredSource]
        ? preferredSource
        : "auto";
  const audioSourceLabel =
    activeSource === "auto" ? "Auto" : AUDIO_SOURCE_LABELS[activeSource];

  return (
    <>
      <DetachedSheet globalKey={TRACK_GLOBAL_SHEET_KEY} gap={16}>
        {data !== null ? (
          <>
            <TrackIntro data={data} />
            {data.source === "youtube" ? null : <TrackMetadata data={data} />}
            <IconActions
              key={data.id}
              data={data}
              editArtwork={() => trackArtworkSheetRef.current?.present()}
            />
            {data.source === "youtube" ? (
              <ExtendedTButton
                textKey="feat.online.audioSource"
                onPress={() => {
                  setAudioSourceOpen(true);
                  audioSourceSheetRef.current?.present();
                }}
                Leading={<Icon name="queue-music" />}
                Trailing={
                  <StyledText dim className="text-xs">
                    {audioSourceLabel}
                  </StyledText>
                }
              />
            ) : null}
            <QueueActions data={data} />
          </>
        ) : null}
      </DetachedSheet>
      <TrackToPlaylistsSheet key={data?.id} id={data?.id ?? ""} />
      <AudioSourceSheet
        ref={audioSourceSheetRef}
        trackId={data?.id ?? ""}
        active={audioSourceOpen}
        onClose={() => setAudioSourceOpen(false)}
      />
      {data !== null && data.source !== "youtube" ? (
        <TrackArtworkSheet ref={trackArtworkSheetRef} id={data.id} />
      ) : null}
    </>
  );
}

//#region AddToPlaylist Sheet
function TrackToPlaylistsSheet({ id }: { id: string }) {
  const { data: inList } = useTrackPlaylists(id);
  const insertAtEnd = usePreferenceStore((s) => s.insertAtEndOfPlaylist);

  const onToggleInPlaylist = useCallback(
    async (playlistName: string) => {
      await toggleTrackInPlaylist({ trackId: id, playlistName }, insertAtEnd);
    },
    [id, insertAtEnd],
  );

  return (
    <AddToPlaylistsSheetBase
      name={TRACK_PLAYLIST_GLOBAL_SHEET_KEY}
      initiallyInLists={inList}
      onToggleInPlaylist={onToggleInPlaylist}
    />
  );
}
//#endregion

//#region Introduction
function TrackIntro({ data }: { data: Track }) {
  const { t } = useTranslation();
  const navigation = useNavigation();
  const onNowPlaying = useNavigationState(
    (s) => s.routes[s.index]?.name === "NowPlaying",
  );

  return (
    <View className="flex-row items-end gap-2">
      <MediaImage
        type="track"
        size={64}
        source={data.artwork}
        className="rounded-sm"
      />
      <View className="shrink py-1">
        <Marquee color="surfaceBright">
          <StyledText style={{ fontSize: 18 }} className="leading-tight">
            {data.name}
          </StyledText>
        </Marquee>
        {data.source === "youtube" ? (
          <>
            {data.onlineArtist ? (
              <Pressable
                accessibilityRole="link"
                accessibilityLabel={`${t("term.artist")}: ${data.onlineArtist}`}
                onPress={() => {
                  TrueSheet.dismiss(TRACK_GLOBAL_SHEET_KEY);
                  navigation.navigate("OnlineSearch", {
                    initialQuery: data.onlineArtist!,
                    initialFilter: "artists",
                  });
                }}
              >
                <StyledText className="text-primary" numberOfLines={1}>
                  {data.onlineArtist}
                </StyledText>
              </Pressable>
            ) : (
              <StyledText dim numberOfLines={1}>
                —
              </StyledText>
            )}
            {data.onlineAlbum ? (
              <StyledText dim numberOfLines={1}>
                {data.onlineAlbum}
              </StyledText>
            ) : null}
          </>
        ) : (
          <>
            <ArtistsLink
              artists={data.artists}
              beforeNavigation={() => TrueSheet.dismiss(TRACK_GLOBAL_SHEET_KEY)}
              popStrategy={onNowPlaying ? "popScreen" : undefined}
              marqueeShadowColor="surfaceBright"
            />
            {data.albumName ? (
              <Marquee color="surfaceBright">
                <Pressable
                  onPress={sheetAction(() => {
                    if (onNowPlaying) navigation.goBack();
                    navigation.navigate("Album", { id: data.albumId! });
                  })}
                >
                  <StyledText dim>{data.albumName}</StyledText>
                </Pressable>
              </Marquee>
            ) : null}
          </>
        )}
      </View>
    </View>
  );
}
//#endregion

//#region Metadata
function TrackMetadata({ data }: { data: Track }) {
  return (
    <View className="bg-surfaceContainerLowest gap-4 rounded-md p-4">
      <Marquee
        color="surfaceContainerLowest"
        contentContainerClassName="grow justify-between gap-4"
      >
        <StyledText className="text-xxs/tight">
          {data.bitrate !== null ? abbreviateBitRate(data.bitrate) : "—"}
        </StyledText>
        <StyledText className="text-xxs/tight">
          {data.sampleRate !== null ? `${data.sampleRate} Hz` : "—"}
        </StyledText>
        <StyledText className="text-xxs/tight">
          {abbreviateSize(data.size)}
        </StyledText>
        <View className="flex-row items-center gap-1">
          <Icon name="edit" size={14} />
          <StyledText className="text-xxs/tight">
            {Epoch.toDateAbbreviation(data.modificationTime)}
          </StyledText>
        </View>
      </Marquee>
      <Divider />
      <View className="flex-row items-center justify-between gap-4">
        <Marquee color="surfaceContainerLowest">
          <StyledText className="text-xxs/tight">{data.uri}</StyledText>
        </Marquee>
        <View className="flex-row gap-2">
          {data.source === "youtube" ? (
            <Badge icon="home">
              {data.downloadPath ? "Downloaded" : "Stream"}
            </Badge>
          ) : null}
          {data.format ? <Badge>{data.format.toUpperCase()}</Badge> : null}
          <Badge icon="schedule">{Seconds.toReadableTime(data.duration)}</Badge>
        </View>
      </View>
    </View>
  );
}
//#endregion

//#region Actions
/** Actions that can be understood with just an icon. */
function IconActions(props: { data: Track; editArtwork: VoidFunction }) {
  const { t } = useTranslation();
  const navigation = useNavigation();
  const qc = useQueryClient();
  const [isDownloading, setIsDownloading] = useState(false);
  const [isDownloaded, setIsDownloaded] = useState(
    props.data.downloadPath !== null,
  );
  const { data: favoriteStatus } = useTrackFavoriteStatus(props.data.id);
  const toggleInPlaylist = useToggleTrackInPlaylist(props.data.id);
  const hideTrack = useHideTrack();

  const favStatus = favoriteStatus ?? false;
  const isFav = toggleInPlaylist.isPending ? !favStatus : favStatus;
  const isOnline = props.data.source === "youtube";

  const download = async () => {
    setIsDownloading(true);
    toast.t("feat.online.downloading");
    try {
      await downloadOnlineTrack(props.data.id);
      setIsDownloaded(true);
      toast.t("feat.online.downloaded");
      qc.invalidateQueries({ queryKey: ["online", "downloads"] });
      qc.invalidateQueries({ queryKey: ["online", "library"] });
      qc.invalidateQueries({ queryKey: ["tracks"] });
    } catch {
      toast.tError("feat.online.downloadFailed");
    }
    setIsDownloading(false);
  };

  const removeDownload = async () => {
    await deleteDownloadedTrack(props.data.id);
    setIsDownloaded(false);
    toast.t("feat.online.removeDownload");
    qc.invalidateQueries({ queryKey: ["online", "downloads"] });
    qc.invalidateQueries({ queryKey: ["online", "library"] });
    qc.invalidateQueries({ queryKey: ["tracks"] });
  };

  return (
    <View className="bg-surfaceContainerLowest flex-row justify-between gap-1 rounded-md px-1">
      <IconButton
        icon={`favorite${isFav ? "-filled" : ""}`}
        accessibilityLabel={t(`term.${isFav ? "unF" : "f"}avorite`)}
        onPress={() => mutateGuard(toggleInPlaylist, FavoritesPlaylistKey)}
        size="md"
      />
      <IconButton
        icon="playlist-add"
        accessibilityLabel={t("feat.modalTrack.extra.addToPlaylist")}
        onPress={sheetAction(() => TrueSheet.present("TrackToPlaylistsSheet"))}
        size="md"
      />
      {isOnline ? (
        isDownloaded ? (
          <IconButton
            icon="delete"
            accessibilityLabel={t("feat.online.removeDownload")}
            onPress={sheetAction(() => void removeDownload())}
            size="md"
          />
        ) : (
          <IconButton
            icon="mobile-arrow-down"
            accessibilityLabel={t("feat.online.download")}
            onPress={() => void download()}
            disabled={isDownloading}
            size="md"
          />
        )
      ) : (
        <>
          <IconButton
            icon="edit"
            accessibilityLabel={t("form.edit")}
            onPress={sheetAction(() =>
              navigation.navigate("ModifyTrack", { id: props.data.id }),
            )}
            size="md"
          />
          <IconButton
            icon="image"
            accessibilityLabel={t("feat.artwork.extra.change")}
            onPress={sheetAction(props.editArtwork)}
            size="md"
          />
          <IconButton
            icon="delete"
            accessibilityLabel={t("template.entryHide", {
              name: props.data.name,
            })}
            onPress={sheetAction(() =>
              mutateGuard(hideTrack, { track: props.data }),
            )}
            size="md"
          />
        </>
      )}
      <IconButton
        icon="share"
        accessibilityLabel={t("term.share")}
        onPress={sheetAction(() => shareTrack(props.data))}
        size="md"
      />
    </View>
  );
}

/** Buttons to start the track's radio or add it to the queue. */
function QueueActions({ data }: { data: Track }) {
  const { t } = useTranslation();
  const isOnline = data.source === "youtube";
  const queueRadio = async () => {
    toast.t("feat.queue.extra.startRadio");
    try {
      const queued = await startRadioFromTrack(data.id);
      if (queued) {
        toast(t("feat.queue.extra.radioQueued", { name: data.name }));
      } else {
        toast.error(t("feat.queue.extra.radioEmpty"));
      }
    } catch {
      toast.tError("feat.queue.extra.radioFailed");
    }
  };
  return (
    <View className="gap-0.75">
      {isOnline ? (
        <ExtendedTButton
          textKey="feat.queue.extra.startRadio"
          onPress={sheetAction(() => void queueRadio())}
          Leading={<Icon name="autoplay" />}
        />
      ) : null}
      <SheetButtonGroup
        leftButton={{
          textKey: "feat.queue.extra.playNext",
          onPress: sheetAction(() =>
            Queue.add({ id: data.id, name: data.name }),
          ),
          Leading: <Icon name="queue-music" />,
        }}
        rightButton={{
          textKey: "feat.queue.extra.playLast",
          onPress: sheetAction(() =>
            Queue.addToEnd({ id: data.id, name: data.name }),
          ),
          Leading: <Icon name="low-priority" />,
        }}
      />
    </View>
  );
}

//#region Track Sheet Helpers
function Badge(props: { icon?: SupportedIconName; children: string }) {
  return (
    <View className="bg-surfaceContainerHigh flex-row items-center gap-1 rounded-[6px] px-2 py-1">
      {props.icon ? <Icon name={props.icon} size={14} /> : null}
      <StyledText className="text-xxs/tight">{props.children}</StyledText>
    </View>
  );
}

/** Calls action after dismissing sheet. */
function sheetAction(onPress: VoidFunction) {
  return () => {
    TrueSheet.dismiss(TRACK_GLOBAL_SHEET_KEY);
    onPress();
  };
}

/** Shares the audio file for local tracks, otherwise a link to the track. */
async function shareTrack(track: Track) {
  const url = await getTrackShareUrl(track);
  if (!url) {
    await shareFile(track.uri);
    return;
  }
  try {
    await Share.share({ message: `${track.name}\n${url}` });
  } catch (err) {
    console.log(err);
  }
}
//#endregion
