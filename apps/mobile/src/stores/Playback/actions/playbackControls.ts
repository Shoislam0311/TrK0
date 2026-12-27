// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { toast } from "@missingcore/ui/toast";
import AudioBrowser from "react-native-audio-browser";

import { preferenceStore } from "~/stores/Preference/store";
import { TrackListeningSession } from "~/modules/insights/core/TrackListeningSession";
import { playbackStore } from "../store";
import type { PlayFromSource } from "../types";
import {
  arePlaybackSourceEqual,
  extractTrackId,
  getSourceName,
  getTrackIdsList,
  getUpdatedLists,
  shouldAlwaysShuffle,
} from "../utils";

import { isAudioBrowserSetUp } from "~/lib/react-native-audio-browser";
import { applyReplayGainToTrack } from "~/modules/audio/replayGain/core/apply";
import { PlayedListsTracker } from "~/modules/insights/core/PlayedListsTracker";
import { revalidateWidgets } from "~/modules/widget/utils";

//#region Loaders
/**
 * Monotonic token so an older async stream resolution can never overwrite a
 * newer track selection (rapid taps, queue changes, transitions).
 */
let loadGeneration = 0;

/** Monotonic token for user-initiated selection changes. */
let selectionGeneration = 0;

const MAX_AUTO_SKIPS = 5;
/** Online tracks skipped after a stream failure in the current run. */
const failedOnlineTrackIds = new Set<string>();

export function bumpSelectionGeneration() {
  selectionGeneration++;
  return selectionGeneration;
}

export function isCurrentSelection(token: number) {
  return token === selectionGeneration;
}

export function resetFailedOnlineSkips() {
  failedOnlineTrackIds.clear();
}

/**
 * Advance past an online track whose stream failed. Bounded so a dead queue
 * stops instead of looping, and never skips local tracks.
 */
export async function skipFailedOnlineTrack(trackId?: string) {
  const { activeTrack, activeKey, queue, queuePosition } =
    playbackStore.getState();
  if (!activeTrack || activeTrack.source !== "youtube") return false;
  if (trackId && activeTrack.id !== trackId) return false;
  failedOnlineTrackIds.add(extractTrackId(activeKey ?? activeTrack.id));
  if (failedOnlineTrackIds.size >= MAX_AUTO_SKIPS) return false;
  const nextKey = queue[queuePosition + 1];
  if (!nextKey) return false;
  if (failedOnlineTrackIds.has(extractTrackId(nextKey))) return false;
  await next(true);
  return true;
}

/** Loads the track specified by `activeTrack`. Track will start at `0s`. */
export async function loadCurrentTrack() {
  const { _hasRestoredPosition, _restoredTrackKey, lastPosition, activeTrack } =
    playbackStore.getState();
  if (!activeTrack) return;
  const generation = ++loadGeneration;
  try {
    const resolved = await applyReplayGainToTrack(activeTrack);
    const latest = playbackStore.getState().activeTrack;
    if (generation !== loadGeneration) return;
    if (!latest || latest.id !== activeTrack.id) return;
    AudioBrowser.load(resolved);
    resetFailedOnlineSkips();
  } catch (err) {
    if (generation !== loadGeneration) return;
    toast.error(
      `Could not play: ${activeTrack.name}. ${
        err instanceof Error ? err.message : "Stream unavailable."
      }`,
    );
    playbackStore.setState({ isPlaying: false });
    if (activeTrack.source === "youtube") {
      await skipFailedOnlineTrack(activeTrack.id);
    }
    return;
  }

  //* Restore Last Played Position
  if (!_hasRestoredPosition) {
    playbackStore.setState({ _hasRestoredPosition: true });
    if (
      _restoredTrackKey !== undefined &&
      extractTrackId(_restoredTrackKey) === activeTrack.id
    ) {
      // Fallback to `0` to support legacy behavior where we could store `undefined`.
      await seekTo(lastPosition ?? 0);
    }
  }
}

/** Initialize the AudioBrowser queue. */
export async function preloadCurrentTrack() {
  if (await isAudioBrowserSetUp()) return;
  console.log(
    "[AudioBrowser] Queue is empty, preloading AudioBrowser Queue...",
  );
  await loadCurrentTrack();
}
//#endregion

//#region Media Controls
type PlayPauseOptions = {
  /** If we shouldn't revalidate widgets when playback state changes. */
  noRevalidation?: boolean;
};

/** Play the current track. */
export async function play(opts?: PlayPauseOptions) {
  playbackStore.setState({ isPlaying: true });
  await preloadCurrentTrack();
  AudioBrowser.play();
  if (!opts?.noRevalidation) revalidateWidgets({ exclude: ["ArtworkPlayer"] });
}

/** Pause the current playing track. */
export async function pause(opts?: PlayPauseOptions) {
  playbackStore.setState({ isPlaying: false });
  AudioBrowser.pause();
  if (!opts?.noRevalidation) revalidateWidgets({ exclude: ["ArtworkPlayer"] });
}

/** Stop & unload the current playing track (stops loading/buffering). */
export async function stop() {
  playbackStore.setState({
    isPlaying: false,
    //? Without this, if we click "Play", we'll start at the beginning of the track.
    _hasRestoredPosition: false,
    _restoredTrackKey: playbackStore.getState().activeKey,
  });
  AudioBrowser.reset();
  AudioBrowser.setVolume(playbackStore.getState().volume);
  //? Finalize listening session here as it won't through the `onPlaybackChanged` event.
  TrackListeningSession.finalize();
  revalidateWidgets({ openApp: true });
}

/** Toggle `isPlaying`, playing or pausing the current track. */
export async function playToggle(opts?: PlayPauseOptions) {
  if (playbackStore.getState().isPlaying) await pause(opts);
  else await play(opts);
}

/** Loads the track before `queuePosition`. */
export async function prev() {
  resetFailedOnlineSkips();
  const { getTrack, reset, lastPosition, queue, queuePosition } =
    playbackStore.getState();

  const prevIndex = queuePosition === 0 ? queue.length - 1 : queuePosition - 1;
  const prevTrackKey = queue[prevIndex];
  if (!prevTrackKey) return await reset();
  const token = bumpSelectionGeneration();
  // If no track is found, reset the state.
  const prevTrack = await getTrack(prevTrackKey);
  if (!prevTrack || !isCurrentSelection(token)) return;

  // If the AudioBrowser queue isn't loaded or if we played <=10s of the track,
  // simply update the `currPlayingIdx` & `currPlayingId`
  if (lastPosition <= 10 || !(await isAudioBrowserSetUp())) {
    playbackStore.setState({
      lastPosition: 0,
      activeKey: prevTrackKey,
      activeTrack: prevTrack,
      queuePosition: prevIndex,
      //? We lose the `numQueuedNext` context if we play the previous track.
      numQueuedNext: 0,
      ...getNewRepeatState(),
    });
  } else {
    playbackStore.setState({ lastPosition: 0 });
  }

  await loadCurrentTrack();
}

/** Loads the track after `queuePosition`. */
export async function next(naturalProgression = false) {
  if (!naturalProgression) resetFailedOnlineSkips();
  const token = bumpSelectionGeneration();
  const nextTrackContext = await getNextTrack();
  // Returning nothing means we've reset the queue.
  if (!nextTrackContext || !isCurrentSelection(token)) return;

  playbackStore.setState({
    ...nextTrackContext,
    // Only update repeate state if we explictly click the next button.
    ...(naturalProgression ? {} : getNewRepeatState()),
  });

  if (
    nextTrackContext.queuePosition === 0 &&
    playbackStore.getState().repeat === "no-repeat"
  ) {
    await pause();
  }
  await loadCurrentTrack();
}

/** Seek to a certain position in the current playing track. */
export async function seekTo(position: number) {
  await preloadCurrentTrack();
  playbackStore.setState({ lastPosition: position });
  AudioBrowser.seekTo(position);
}

/** Play a queue entry by its key, resolving the current index at press time. */
export async function playKey(key: string) {
  const index = playbackStore.getState().queue.indexOf(key);
  if (index === -1) return;
  return playAtIndex(index);
}

/** Play track at specified index in queue. */
export async function playAtIndex(index: number) {
  resetFailedOnlineSkips();
  const { getTrack, reset, queue, queuePosition, numQueuedNext } =
    playbackStore.getState();

  const nextTrackKey = queue[index];
  if (!nextTrackKey) return await reset();
  const token = bumpSelectionGeneration();
  // If no track is found, reset the state.
  const nextTrack = await getTrack(nextTrackKey);
  if (!nextTrack || !isCurrentSelection(token)) return;

  playbackStore.setState({
    lastPosition: 0,
    activeKey: nextTrackKey,
    activeTrack: nextTrack,
    queuePosition: index,
    //? Update `numQueuedNext` accordingly if `index` is within `numQueuedNext`
    //? tracks after `queuePosition`.
    numQueuedNext:
      index < queuePosition
        ? 0
        : Math.max(0, numQueuedNext - (index - queuePosition)),
    ...getNewRepeatState(),
  });

  await loadCurrentTrack();
  await play();
}

/** Play a track from a media list. */
export async function playFromList({
  source,
  trackId,
}: {
  source: PlayFromSource;
  trackId?: string;
}) {
  resetFailedOnlineSkips();
  const { getTrack, reset, shuffle, playingFrom, queue, activeTrack } =
    playbackStore.getState();

  // 1. See if we're playing from a new media list.
  const isSameSource = arePlaybackSourceEqual(playingFrom, source);
  let isDiffTrack = activeTrack === undefined || activeTrack.id !== trackId;

  // 2. Handle case when we're playing from the same media list.
  if (isSameSource) {
    handleSameSource: {
      // Case where we play a different track in this media list.
      if (!!trackId && isDiffTrack) {
        // Find index of new track in list.
        const listIndex = queue.findIndex(
          (id) => extractTrackId(id) === trackId,
        );
        // If it doesn't exist, then reset the current queue.
        if (listIndex === -1) break handleSameSource;
        const token = bumpSelectionGeneration();
        const resolvedTrack = await getTrack(trackId);
        if (!resolvedTrack) return await reset();
        if (!isCurrentSelection(token)) return;
        playbackStore.setState({
          lastPosition: 0,
          activeKey: queue[listIndex],
          activeTrack: resolvedTrack,
          queuePosition: listIndex,
          //? Tracks added via "Play Next" typically won't be from the original list.
          numQueuedNext: 0,
        });
        await loadCurrentTrack();
      }
      return await play(); // Will preload AudioBrowser queue if empty.
    }
  }

  // 3. Handle case when the media list is new.
  const token = bumpSelectionGeneration();
  const newPlayingList = await getTrackIdsList(source);
  if (!isCurrentSelection(token)) return;
  if (newPlayingList.length === 0) return; // Don't do anything if list is empty.
  const newListInfo = getUpdatedLists(
    newPlayingList,
    shuffle || shouldAlwaysShuffle(source),
    trackId ?? activeTrack?.id,
  );

  // 4. Get the track from this new info.
  const newTrackId = newListInfo.queue[newListInfo.queuePosition]!;
  isDiffTrack = activeTrack?.id !== newTrackId;
  let newTrack = activeTrack;
  if (isDiffTrack) {
    newTrack = await getTrack(newTrackId);
    if (!newTrack) return;
  }
  const sourceName = await getSourceName(source);
  if (!isCurrentSelection(token)) return;

  // 5. Update the persistent storage.
  playbackStore.setState({
    isPlaying: true,
    ...(isDiffTrack ? { lastPosition: 0 } : {}),
    ...newListInfo,
    playingFrom: source,
    playingFromName: sourceName,
    activeKey: newTrackId,
    activeTrack: newTrack,
  });

  // 6. Play this new media list.
  if (isDiffTrack || !(await isAudioBrowserSetUp())) await loadCurrentTrack();
  if (!isCurrentSelection(token)) return;
  AudioBrowser.play();

  // 7. Add media list to recent lists.
  PlayedListsTracker.add(source);
}
//#endregion

//#region Internal Utils
/** Determines if we should switch the repeat mode to "repeat" from "repeat-one". */
function getNewRepeatState() {
  const { repeat } = playbackStore.getState();
  const { repeatOnSkip } = preferenceStore.getState();
  if (repeat === "repeat-one" && !repeatOnSkip) {
    // Keep the native player in sync, or it would keep looping the track.
    AudioBrowser.setRepeatMode("off");
    return { repeat: "repeat" } as const;
  } else {
    return {};
  }
}

/**
 * Get information about the next track.
 *
 * **Use externally only for `Smooth Playback Transition`.**
 */
export async function getNextTrack() {
  const { getTrack, reset, queue, queuePosition, numQueuedNext } =
    playbackStore.getState();

  const nextIndex = queuePosition === queue.length - 1 ? 0 : queuePosition + 1;
  const nextTrackKey = queue[nextIndex];
  if (!nextTrackKey) return await reset();
  // If no track is found, reset the state.
  const nextTrack = await getTrack(nextTrackKey);
  if (!nextTrack) return;

  return {
    lastPosition: 0,
    activeKey: nextTrackKey,
    activeTrack: nextTrack,
    queuePosition: nextIndex,
    //? Decrement `numQueuedNext` when the next track is played.
    numQueuedNext: nextIndex === 0 ? 0 : Math.max(0, numQueuedNext - 1),
  };
}
//#endregion
