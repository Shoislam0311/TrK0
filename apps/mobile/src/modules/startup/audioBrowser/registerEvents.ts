// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { toast } from "@missingcore/ui/toast";
import AudioBrowser from "react-native-audio-browser";

import { db } from "~/db";

import { deleteTracks } from "~/data/track/api";
import { playbackStore } from "~/stores/Playback/store";
import { PlaybackControls, Queue } from "~/stores/Playback/actions";
import { extractTrackId } from "~/stores/Playback/utils";
import { preferenceStore } from "~/stores/Preference/store";
import { sessionStore } from "~/stores/Session/store";
import { recordTrackDuration, saveOnlineList } from "~/data/online/api";
import { getArtistsString } from "~/data/artist/utils";
import { invalidateStreamCache, relatedTracks } from "@trk0/core";
import { TrackListeningSession } from "~/modules/insights/core/TrackListeningSession";
import { AppCleanUp } from "../scanning/core/cleanup";

import { router } from "~/navigation/utils/router";

import { clearAllQueries } from "~/lib/react-query";
import { bgWait } from "~/utils/promise";
import { applyReplayGainToTrack } from "~/modules/audio/replayGain/core/apply";
import { syncEQWithAudio } from "~/modules/audio/equalizer/core/actions";
import { autoDiscoverLyrics } from "~/modules/lyric/helpers/autoDiscoverLyrics";
import { revalidateWidgets } from "~/modules/widget/utils";

//#region "Smooth Playback Transition" Constants
type PlaybackStoreFrame = Awaited<
  ReturnType<typeof PlaybackControls.getNextTrack>
>;

let gaplessPlaybackContext = {
  /** If we're preparing to load the next track / the track has been loaded. */
  buffering: false,
  /** Duration of current media. */
  duration: -1,
  /** State the Playback store will be in once the next track is played. */
  nextSnapshot: undefined as PlaybackStoreFrame | undefined,
  /** Token invalidated whenever the active selection changes. */
  token: 0,
};
//#endregion

//#region Error Handling Constants
/** Errors which should cause us to "delete" a track. */
const ValidErrors = ["io-file-not-found", "failed-runtime-check"];

/** List of track URIs which have errored. */
const erroredTrackUris = new Set<string>();
//#endregion

let lyricAbortController: AbortController | null = null;

//#region Crossfade
const CROSSFADE_TICK_MS = 100;
let crossfadeTimer: ReturnType<typeof setInterval> | null = null;
let crossfadeTrackId: string | null = null;
let crossfadePendingIn = false;
let flowPrefetching = false;
let flowPrefetchedSeed: string | null = null;

function stopCrossfade() {
  if (crossfadeTimer) clearInterval(crossfadeTimer);
  crossfadeTimer = null;
  crossfadeTrackId = null;
}

function fadeOutForTrack(trackId: string, remainingSec: number) {
  stopCrossfade();
  crossfadeTrackId = trackId;
  crossfadePendingIn = true;
  const startVolume = playbackStore.getState().volume;
  const startedAt = Date.now();
  crossfadeTimer = setInterval(() => {
    const ratio = Math.min(1, (Date.now() - startedAt) / (remainingSec * 1000));
    AudioBrowser.setVolume(startVolume * (1 - ratio));
    if (ratio >= 1) {
      // Keep `crossfadeTrackId` so progress events don't restart the fade.
      if (crossfadeTimer) clearInterval(crossfadeTimer);
      crossfadeTimer = null;
    }
  }, CROSSFADE_TICK_MS);
}

function fadeInNextTrack() {
  stopCrossfade();
  const targetVolume = playbackStore.getState().volume;
  const startedAt = Date.now();
  const duration = Math.max(
    CROSSFADE_TICK_MS,
    preferenceStore.getState().crossfadeSeconds * 1000,
  );
  AudioBrowser.setVolume(0);
  crossfadeTimer = setInterval(() => {
    const ratio = Math.min(1, (Date.now() - startedAt) / duration);
    AudioBrowser.setVolume(targetVolume * ratio);
    if (ratio >= 1) stopCrossfade();
  }, CROSSFADE_TICK_MS);
}

function cancelCrossfadeAndRestore() {
  stopCrossfade();
  crossfadePendingIn = false;
  AudioBrowser.setVolume(playbackStore.getState().volume);
}

/** Fetch recommended tracks for a track, skipping ones already queued. */
async function fetchRecommendations(
  track: NonNullable<ReturnType<typeof playbackStore.getState>["activeTrack"]>,
  limit: number,
) {
  const related = await relatedTracks(
    track.externalId ?? track.id,
    track.name,
    getArtistsString(track.artists, "") || track.onlineArtist || "",
    track.onlineGenre ?? null,
    limit,
  );
  const { queue, activeTrack } = playbackStore.getState();
  const queued = new Set(queue.map((key) => extractTrackId(key)));
  queued.add(track.id);
  const seedTitle = track.name.trim().toLowerCase();
  return related.filter(
    (entry) =>
      !queued.has(`yt-${entry.id}`) &&
      !(activeTrack && entry.title.trim().toLowerCase() === seedTitle),
  );
}

/** Preload Flow tracks before the current queue runs out. */
async function prefetchFlowTracks() {
  const { activeTrack, queue, queuePosition } = playbackStore.getState();
  if (
    !activeTrack ||
    flowPrefetching ||
    flowPrefetchedSeed === activeTrack.id ||
    queuePosition < queue.length - 2
  ) {
    return;
  }

  flowPrefetching = true;
  flowPrefetchedSeed = activeTrack.id;
  try {
    const related = await fetchRecommendations(activeTrack, 10);
    if (related.length > 0) {
      const saved = await saveOnlineList({
        id: `online-track:flow:${activeTrack.id}`,
        name: "TrK0 Flow",
        tracks: related,
      });
      Queue.addToEnd({ id: saved.trackIds, name: "TrK0 Flow", silent: true });
    }
  } catch (err) {
    flowPrefetchedSeed = null;
    console.log("[Flow] Could not prefetch related tracks.", err);
  }
  flowPrefetching = false;
}
//#endregion

/** Register events to handle playback, errors, and tear-down.  */
export function registerEvents() {
  // This event gets called when `appKilledPlaybackBehavior = "stop-playback-and-remove-notification"`.
  AudioBrowser.handleBeforeServiceKilled(async (permanent) => {
    cancelCrossfadeAndRestore();
    TrackListeningSession.finalize();
    await revalidateWidgets({ openApp: true });
    if (permanent) {
      console.warn("[handleBeforeServiceKilled] Running aggressive cleanup...");
      AudioBrowser.reset();
    }
  });

  AudioBrowser.handleRemotePlay(PlaybackControls.play);
  AudioBrowser.handleRemotePause(PlaybackControls.pause);
  AudioBrowser.handleRemoteNext(PlaybackControls.next);
  AudioBrowser.handleRemotePrevious(PlaybackControls.prev);
  AudioBrowser.handleRemoteSeek(async ({ position }) => {
    await PlaybackControls.seekTo(position);
  });

  // Handle unexpected pauses (ie: disconnecting headphones).
  AudioBrowser.onPlaybackChanged.addListener(async (e) => {
    if (e.state === "paused" || e.state === "stopped") {
      playbackStore.setState({ isPlaying: false });
      cancelCrossfadeAndRestore();
      await TrackListeningSession.finalize();
    } else if (e.state === "playing") {
      playbackStore.setState({ isPlaying: true });
      void syncEQWithAudio();
      await TrackListeningSession.start(
        playbackStore.getState().activeTrack?.id,
        true,
      );
    }
  });

  AudioBrowser.onProgressUpdated.addListener(async (e) => {
    //? Ignore the 1st emitted event as it returns `duration = 0`.
    if (e.duration === 0) return;
    if (gaplessPlaybackContext.duration <= 0) {
      gaplessPlaybackContext.duration = e.duration;
    }
    const currentTrack = playbackStore.getState().activeTrack;
    if (currentTrack) {
      //? During a gapless/crossfade transition, a progress event for the next
      //? track can arrive before `activeTrack` updates. Verify the native
      //? track matches before writing duration to the store/DB.
      const nativeTrack = AudioBrowser.getActiveTrack();
      const matchesNative =
        !nativeTrack ||
        (nativeTrack.title === currentTrack.name &&
          nativeTrack.artist ===
            (getArtistsString(currentTrack.artists, "No Artist") ??
              "No Artist"));
      const duration = Math.round(e.duration);
      if (
        matchesNative &&
        duration > 0 &&
        (!currentTrack.duration ||
          Math.abs(currentTrack.duration - duration) > 2)
      ) {
        playbackStore.setState({
          activeTrack: { ...currentTrack, duration },
        });
        void recordTrackDuration(currentTrack.id, duration).catch(() => {});
      }
    }
    playbackStore.setState({ lastPosition: e.position });

    const { repeat } = playbackStore.getState();
    const { playbackDelay, crossfadeSeconds } = preferenceStore.getState();

    //? Fade out into the next track when crossfade is enabled.
    const activeTrackId = playbackStore.getState().activeTrack?.id;
    const remaining = e.duration - e.position;
    if (
      repeat !== "repeat-one" &&
      playbackDelay === 0 &&
      crossfadeSeconds > 0 &&
      activeTrackId
    ) {
      if (
        remaining > 0 &&
        remaining <= crossfadeSeconds &&
        crossfadeTrackId !== activeTrackId
      ) {
        fadeOutForTrack(activeTrackId, remaining);
      } else if (
        crossfadeTrackId === activeTrackId &&
        remaining > crossfadeSeconds + 0.5
      ) {
        //? User seeked backwards; cancel the pending fade.
        cancelCrossfadeAndRestore();
      }
    }

    //? Prefetch Flow tracks before the queue reaches its final tracks.
    const { flowAutoplay } = preferenceStore.getState();
    if (flowAutoplay && remaining <= 90) void prefetchFlowTracks();

    // Taking the playback speed into account when optimally loading the next track.
    const loadingFrame = 5 * Math.max(1, sessionStore.getState().playbackSpeed);
    if (
      //? Ignore if we're repeating the current track.
      repeat === "repeat-one" ||
      //? "Natural Playback Delay" & "Smooth Playback Transition" are mutually exclusive features.
      playbackDelay > 0 ||
      //? Prevent recomputation.
      gaplessPlaybackContext.buffering ||
      //? Prevent early computation (when we're not near the end of the track).
      e.position + loadingFrame - gaplessPlaybackContext.duration < 0
    ) {
      return;
    }

    const token = ++gaplessPlaybackContext.token;
    const baseKey = playbackStore.getState().activeKey;
    gaplessPlaybackContext.buffering = true;
    try {
      const nextSnapshot = await PlaybackControls.getNextTrack();
      // Selection changed while resolving; abandon this prefetch.
      if (
        token !== gaplessPlaybackContext.token ||
        playbackStore.getState().activeKey !== baseKey
      ) {
        return;
      }
      if (!nextSnapshot) {
        gaplessPlaybackContext.nextSnapshot = undefined;
        return;
      }
      gaplessPlaybackContext.nextSnapshot = nextSnapshot;
      const { activeTrack, queuePosition } = nextSnapshot;
      //? Ensure that we handle "No Repeat" mode cleanly (no sound bleed).
      if (queuePosition === 0 && repeat === "no-repeat") {
        gaplessPlaybackContext.nextSnapshot = undefined;
        return;
      }

      // Load the next track into the queue for smoother playback. Stream
      // resolution can fail; leave normal queue progression to handle it.
      const resolved = await applyReplayGainToTrack(activeTrack);
      if (
        token !== gaplessPlaybackContext.token ||
        playbackStore.getState().activeKey !== baseKey
      ) {
        return;
      }
      AudioBrowser.add(resolved);
    } catch (err) {
      console.log("[Smooth Playback] Failed to preload next track.", err);
      gaplessPlaybackContext.nextSnapshot = undefined;
    } finally {
      if (token === gaplessPlaybackContext.token) {
        gaplessPlaybackContext.buffering = false;
      }
    }
  });

  // Called when "Smooth Playback Transition" doesn't trigger.
  AudioBrowser.onQueueEnded.addListener(async () => {
    cancelCrossfadeAndRestore();
    TrackListeningSession.finalize();
    const { playbackDelay, flowAutoplay } = preferenceStore.getState();
    if (playbackDelay > 0) await bgWait(playbackDelay * 1000);

    // TrK0 Flow: extend the queue with recommendations whenever it runs out.
    // This also runs when the queue is exhausted mid-list, so playback never
    // dead-ends just before `next()`.
    if (flowAutoplay) {
      const { activeTrack } = playbackStore.getState();
      if (activeTrack) {
        try {
          const related = await fetchRecommendations(activeTrack, 20);
          if (related.length > 0) {
            const saved = await saveOnlineList({
              id: `online-track:flow:${activeTrack.id}`,
              name: "TrK0 Flow",
              tracks: related,
            });
            Queue.addToEnd({ id: saved.trackIds, name: "TrK0 Flow" });
          }
        } catch (err) {
          console.log("[Flow] Could not load related tracks.", err);
        }
      }
    }
    await PlaybackControls.next(true); // Prevent updating the repeat setting.
  });

  AudioBrowser.onActiveTrackChanged.addListener(async (e) => {
    if (e.index === undefined || e.track?.src === undefined) return;
    // New track: allow retries/errors to be handled again for this track.
    erroredTrackUris.clear();

    //* Smooth Playback Transition
    try {
      if (e.index !== 0 && gaplessPlaybackContext.nextSnapshot) {
        playbackStore.setState(gaplessPlaybackContext.nextSnapshot);
        // Ensure the AudioBrowser Queue stores a single track.
        AudioBrowser.remove([...new Array(e.index).keys()]);
      } else {
        // Cleans up the AudioBrowser queue if we use the media controls within the track loading window.
        AudioBrowser.removeUpcomingTracks();
      }
    } catch (err) {
      console.log(err);
    }
    gaplessPlaybackContext = {
      buffering: false,
      duration: e.track.duration ?? -1,
      nextSnapshot: undefined,
      token: gaplessPlaybackContext.token + 1,
    };

    //* Fade the new track in if the previous track faded out.
    if (crossfadePendingIn) {
      crossfadePendingIn = false;
      fadeInNextTrack();
    } else {
      cancelCrossfadeAndRestore();
    }

    //* Retry EQ setup now that an audio session exists, and auto-fetch lyrics.
    void syncEQWithAudio();
    lyricAbortController?.abort();
    lyricAbortController = new AbortController();
    void autoDiscoverLyrics(lyricAbortController);

    //* Playback Session Tracking (Play Count + Time)
    await TrackListeningSession.start(playbackStore.getState().activeTrack?.id);

    //* Scrobbling is handled by the progress threshold check above.
    await revalidateWidgets();
  });

  AudioBrowser.onPlaybackError.addListener(async ({ error: e }) => {
    if (!e) return;
    cancelCrossfadeAndRestore();
    TrackListeningSession.reset();

    //? We don't know exactly what track caused the error, but we can
    //? infer based on the state of the queue.
    const nativeQueue = AudioBrowser.getQueue();
    const activeIndex = AudioBrowser.getActiveTrackIndex() ?? 0;
    const activeTrack = nativeQueue[activeIndex];
    const queuedTrack = nativeQueue[activeIndex + 1];
    const erroredTrack = queuedTrack || activeTrack;

    if (erroredTrack?.src) {
      const erroredTrackUri = decodeURIComponent(erroredTrack.src);
      //! For some weird reason, `PlaybackError` may fire twice for a given track.
      if (erroredTrackUris.has(erroredTrackUri)) return;
      erroredTrackUris.add(erroredTrackUri);

      const erroredTrackObj = await db.query.tracks.findFirst({
        where: (fields, { eq }) => eq(fields.uri, erroredTrackUri),
      });
      // Stream URLs are resolved per-play and may expire or fail; never
      // delete or reset on a streaming playback error.
      if (!erroredTrackObj) {
        const currentTrack = playbackStore.getState().activeTrack;
        if (currentTrack?.source === "youtube") {
          // Retry once with a freshly resolved URL; cached stream URLs expire.
          const retryKey = `retry:${currentTrack.id}`;
          if (!erroredTrackUris.has(retryKey)) {
            erroredTrackUris.add(retryKey);
            try {
              // Drop cached stream URLs so the retry resolves a fresh one.
              await invalidateStreamCache(
                currentTrack.externalId ?? currentTrack.id,
              );
              AudioBrowser.load(await applyReplayGainToTrack(currentTrack));
              PlaybackControls.resetFailedOnlineSkips();
              return;
            } catch {}
          }
          toast.error(
            `Something went wrong when playing: ${currentTrack.name}.\n[${e.code}] ${e.message}`,
          );
          await PlaybackControls.skipFailedOnlineTrack(currentTrack.id);
          return;
        }
        return await playbackStore.getState().reset();
      }

      //? If the errored track was queued, we need to update the store.
      if (queuedTrack) {
        const nextTrack = await PlaybackControls.getNextTrack();
        if (nextTrack) playbackStore.setState(nextTrack);
        gaplessPlaybackContext.nextSnapshot = undefined;
      }

      // Delete the track that caused the error from certain scenarios.
      //  - We've encountered no code when AudioBrowser naturally plays
      //  the next track that throws an error because it doesn't exist.
      if (
        ValidErrors.includes(e.code) &&
        erroredTrackObj.source !== "youtube"
      ) {
        let errorMessage = "File not found.";
        if (e.code === "failed-runtime-check")
          errorMessage =
            "Unexpected runtime error. For example, this may happen if the file has a sample rate greater than or equal to 352.8kHz.";

        await deleteTracks([
          {
            id: erroredTrackObj.id,
            errorInfo: { errorName: e.code, errorMessage },
          },
        ]);
        // Attempt to play the next track.
        await Queue.removeIds([erroredTrackObj.id]);
        await AppCleanUp.media();
        clearAllQueries();

        // If the queue is empty as a result of `Queue.removeIds()`, `reset()`
        // gets called internally, in which, we want to return to the Home screens.
        if (playbackStore.getState().queue.length === 0) {
          router.navigate("HomeScreens", undefined, { pop: true });
        }
      }

      toast.error(
        `Something went wrong when playing: ${erroredTrack.title}.\n[${e.code}] ${e.message}`,
      );
    } else {
      // If we get this event when there's no active track, just reset.
      await playbackStore.getState().reset();
    }
  });
}
