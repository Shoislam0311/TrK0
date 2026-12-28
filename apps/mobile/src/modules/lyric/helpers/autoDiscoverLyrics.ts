// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { embedLyrics } from "@trk0/core";
import { getLyric } from "@missingcore/react-native-metadata-retriever";
import { File } from "expo-file-system";

import { db } from "~/db";
import { queries as q } from "~/data/keyStore";
import { createLyric, updateLyric } from "~/data/lyric/api";
import { playbackStore } from "~/stores/Playback/store";
import { lyricStore } from "../core/store";
import { normalizeLyricsText } from "../helpers/parser";
import { fetchLyricFromProvider } from "../core/data";
import { isAcceptableLyricForTrack } from "../core/matching";

import { queryClient } from "~/lib/react-query";
import { bgWait } from "~/utils/promise";
import { getSafeUri } from "~/utils/string";

const BUFFER_MS = 30000;
let lastRequestAt = 0;
const inFlightTracks = new Set<string>();

/** Find lyrics for the current active track. */
export async function autoDiscoverLyrics(abortController: AbortController) {
  const { activeTrack } = playbackStore.getState();
  const { providers: lyricsProviders, checkEmbedded } = lyricStore.getState();

  if (!activeTrack || abortController.signal.aborted) return;
  // A lookup for this same track is already running; let it finish.
  if (inFlightTracks.has(activeTrack.id)) return;
  inFlightTracks.add(activeTrack.id);
  try {
    // Skip tracks that already have acceptable lyrics cached locally. Never
    // delete suspicious cached text on a guess; a good fetch below replaces it.
    const cached = await db.query.lyrics.findFirst({
      where: (fields, { eq }) => eq(fields.trackId, activeTrack.id),
      columns: { trackId: true, lyricText: true },
    });
    if (abortController.signal.aborted) return;
    const normalizedCached = cached
      ? normalizeLyricsText(cached.lyricText)
      : null;
    if (
      normalizedCached &&
      isAcceptableLyricForTrack(activeTrack, normalizedCached)
    ) {
      return;
    }

    // Downloaded online tracks also have a local file with possibly stale
    // embedded lyrics from older releases.
    const localUri =
      activeTrack.source === "youtube"
        ? activeTrack.downloadPath
        : activeTrack.uri;

    const readLocalLyrics = async (): Promise<string | null> => {
      if (!checkEmbedded || !localUri) return null;
      try {
        const embedded = await getLyric(localUri);
        if (embedded?.trim()) return embedded;
      } catch (err) {
        console.log("[Lyrics] Embedded lyric lookup failed.", err);
      }
      try {
        const fileSlug = localUri.split(".").slice(0, -1).join(".");
        const adjacentLrcFile = new File(getSafeUri(`${fileSlug}.lrc`));
        if (adjacentLrcFile.exists) return await adjacentLrcFile.text();
      } catch (err) {
        console.log("[Lyrics] Adjacent .lrc lookup failed.", err);
      }
      return null;
    };

    const fetchProviderLyrics = async (): Promise<string | null> => {
      if (lyricsProviders.length === 0) return null;
      //? Wait for 2.5s before doing an online search to prevent accidental fires when
      //? spamming the controls. Applies if this gets called within 30s.
      const prevLastRequestAt = lastRequestAt;
      lastRequestAt = Date.now();
      if (Date.now() - prevLastRequestAt < BUFFER_MS) await bgWait(2500);

      for (const provider of lyricsProviders) {
        if (abortController.signal.aborted) return null;
        try {
          const candidate = await fetchLyricFromProvider(
            activeTrack,
            provider,
            abortController.signal,
          );
          const candidateText = normalizeLyricsText(candidate ?? "");
          if (
            candidateText &&
            isAcceptableLyricForTrack(activeTrack, candidateText)
          ) {
            return candidateText;
          }
        } catch (err) {
          if (abortController.signal.aborted) return null;
          console.log(`[Lyrics] Provider "${provider.name}" failed.`, err);
        }
      }
      return null;
    };

    let foundLyrics: string | null = null;
    let fromProvider = false;
    // For online tracks (including downloads), prefer fresh provider lyrics
    // over old embedded tags; local files still check embedded lyrics first.
    if (activeTrack.source === "youtube") {
      const providerLyrics = await fetchProviderLyrics();
      if (providerLyrics) {
        foundLyrics = providerLyrics;
        fromProvider = true;
      } else if (!abortController.signal.aborted) {
        foundLyrics = await readLocalLyrics();
      }
    } else {
      foundLyrics = await readLocalLyrics();
      if (!abortController.signal.aborted && !foundLyrics?.trim()) {
        foundLyrics = await fetchProviderLyrics();
        fromProvider = Boolean(foundLyrics?.trim());
      }
    }

    // Silently return if no lyrics are found.
    const normalizedFound = foundLyrics
      ? normalizeLyricsText(foundLyrics)
      : null;
    if (!normalizedFound || abortController.signal.aborted) return;
    foundLyrics = normalizedFound;

    let savedLyric = false;
    if (cached) {
      await updateLyric(activeTrack.id, { lyricText: foundLyrics.trim() });
      savedLyric = true;
    } else {
      const newLyric = await createLyric({
        trackId: activeTrack.id,
        lyricText: foundLyrics.trim(),
      });
      savedLyric = Boolean(newLyric);
    }
    if (!savedLyric) throw new Error("Lyric not saved after lookup.");

    // Replace stale embedded lyrics on downloaded online files with the fresh
    // provider result so offline playback no longer shows old wrong lyrics.
    if (
      fromProvider &&
      activeTrack.source === "youtube" &&
      activeTrack.downloadPath
    ) {
      const fsPath = activeTrack.downloadPath.replace(/^file:\/\//, "");
      void embedLyrics(fsPath, foundLyrics.trim()).catch((err) => {
        console.log("[Lyrics] Could not refresh embedded lyrics.", err);
      });
    }

    queryClient.invalidateQueries({
      queryKey: q.tracks.detail(activeTrack.id)._ctx.lyrics.queryKey,
    });
  } catch (err) {
    console.log(err);
  } finally {
    inFlightTracks.delete(activeTrack.id);
  }
}
