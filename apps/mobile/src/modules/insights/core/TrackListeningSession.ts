// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import AudioBrowser from "react-native-audio-browser";

import { db } from "~/db";
import { tracksPlayEvents } from "~/db/schema";
import { eq } from "drizzle-orm";
import { commonTrackColumns, structuredTracksView } from "~/data/views";
import { commonTracksOrIds } from "~/data/utils";
import type { CommonTrack } from "~/data/types";
import { recordScrobble } from "~/modules/integrations/core/scrobble";
import { integrationStore } from "~/modules/integrations/core/store";
import { preferenceStore } from "~/stores/Preference/store";
import { queryClient } from "~/lib/react-query";

type ListeningSession = {
  trackId: string;
  /** When we recorded as first playing the track in `ms` since epoch. */
  playedAt: number;
};

export const TrackListeningSession = createTrackListeningSession();

//#region Internal Helpers
const MIN_PLAY_TIME = 10;
/** Last.fm-style qualification: half the track, or 4 minutes. */
const SCROBBLE_MIN_MS = 240_000;

function createTrackListeningSession() {
  let session: ListeningSession | null = null;

  function reset() {
    session = null;
  }

  async function finalize() {
    if (!session) return;

    const { trackId, playedAt } = session;
    const playTime = derivePlayTime(playedAt);
    reset();

    if (playTime > MIN_PLAY_TIME) {
      try {
        await db
          .insert(tracksPlayEvents)
          .values({ trackId, playedAt, playTime });
        void queryClient.invalidateQueries({ queryKey: ["online", "library"] });
      } catch (err) {
        console.error("[TrackListeningSession] Failed to record event.", err);
      }
    }

    await maybeScrobble(trackId, playTime);
  }

  async function maybeScrobble(trackId: string, playTimeSec: number) {
    const state = integrationStore.getState();
    if (!state._hasHydrated) return;
    if (!state.listenbrainzEnabled && !state.lastfmEnabled) return;
    // Honors the user's scrobble threshold preference when it's set.
    const { minSeconds } = preferenceStore.getState();

    try {
      const rows = await db
        .select(commonTrackColumns)
        .from(structuredTracksView)
        .where(eq(structuredTracksView.id, trackId))
        .limit(1);
      const track = commonTracksOrIds<CommonTrack>(rows)[0];
      if (!track) return;
      const durationMs = track.duration * 1000;
      if (durationMs <= 0) return;
      const playedMs = playTimeSec * 1000;
      if (playedMs < Math.min(durationMs / 2, SCROBBLE_MIN_MS)) return;
      if (minSeconds > 0 && playTimeSec < minSeconds) return;
      recordScrobble(track);
    } catch (err) {
      console.log("[Scrobble] Failed to queue scrobble.", err);
    }
  }

  async function start(trackId?: string, skipIfSameTrack = false) {
    if (skipIfSameTrack && session?.trackId === trackId) return;
    await finalize();
    if (!trackId || !AudioBrowser.getPlayingState().playing) return reset();
    session = { trackId, playedAt: Date.now() };
  }

  return {
    /**
     * Start tracking the playback session of the specified track. Finalizes
     * any prior sessions beforehand.
     *
     * This should only be called when a new track is played.
     */
    start,
    /** Log the listening session into our database. */
    finalize,
    reset,
  };
}

function derivePlayTime(startedAt: number) {
  return Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
}
//#endregion
