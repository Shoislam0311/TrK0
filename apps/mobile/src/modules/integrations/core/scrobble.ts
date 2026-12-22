// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { createId } from "@paralleldrive/cuid2";

import type { CommonTrack } from "~/data/types";
import { integrationStore } from "./store";
import type { ScrobbleEntry } from "./store";
import { md5 } from "./md5";

/** Minimal fields a scrobble needs, so callers don't need a full DB row. */
export type ScrobbleTrack = CommonTrack;

/** Max entries kept in the outbox; oldest are dropped first. */
const MAX_OUTBOX = 200;
/** Entries are dropped once they've failed this many times. */
const MAX_ATTEMPTS = 10;

const LISTENBRAINZ_URL = "https://api.listenbrainz.org/1/submit-listens";
const LASTFM_URL = "https://ws.audioscrobbler.com/2.0/";

//#region Scrobble Recording
/** Best-effort scrobble submit attempt; never throws. */
export function recordScrobble(track: ScrobbleTrack, playedAt = Date.now()) {
  try {
    enqueueEntries(track, playedAt);
    // Fire-and-forget so playback isn't blocked on network I/O.
    void flushOutbox();
  } catch (err) {
    console.log("[Scrobble] Failed to record scrobble.", err);
  }
}

function getArtist(track: ScrobbleTrack) {
  const artist = track.artists?.join(", ");
  return artist?.trim() ?? "";
}

function getAlbum(track: ScrobbleTrack) {
  return (track.albumName ?? "")?.trim() ?? "";
}

function enqueueEntries(track: ScrobbleTrack, playedAt: number) {
  const state = integrationStore.getState();
  const artist = getArtist(track);
  const title = track.name.trim();
  if (!artist || !title) return;

  const album = getAlbum(track);
  const durationSec = Math.round(track.duration);
  const entries: ScrobbleEntry[] = [];

  if (state.listenbrainzEnabled && state.listenbrainzToken) {
    entries.push({
      id: createId(),
      service: "listenbrainz",
      createdAt: playedAt,
      attempts: 0,
      payload: {
        artist_name: artist,
        track_name: title,
        release_name: album,
        duration_ms: `${durationSec * 1000}`,
        submission_client: "TrK0",
        media_player: "TrK0",
      },
    });
  }

  if (
    state.lastfmEnabled &&
    state.lastfmApiKey &&
    state.lastfmApiSecret &&
    state.lastfmSessionKey
  ) {
    entries.push({
      id: createId(),
      service: "lastfm",
      createdAt: playedAt,
      attempts: 0,
      payload: {
        artist,
        track: title,
        album,
        timestamp: `${Math.floor(playedAt / 1000)}`,
        duration: `${durationSec}`,
      },
    });
  }

  if (entries.length === 0) return;

  // Cap the outbox, keeping the newest entries.
  const outbox = [...state.outbox, ...entries].slice(-MAX_OUTBOX);
  integrationStore.setState({ outbox });
}
//#endregion

//#region Outbox Flushing
let isFlushing = false;

/** Flushes queued scrobbles in FIFO order. Safe to call repeatedly. */
export async function flushOutbox() {
  if (isFlushing) return;
  isFlushing = true;
  try {
    // Re-read state each pass so newly queued entries get flushed too.
    let entry = getNextEntry();
    while (entry) {
      const result = await submitEntry(entry);
      handleResult(entry, result);
      entry = getNextEntry();
    }
  } catch (err) {
    console.log("[Scrobble] Outbox flush failed.", err);
  } finally {
    isFlushing = false;
  }
}

function getNextEntry() {
  return integrationStore.getState().outbox[0];
}

function removeEntry(id: string) {
  const { outbox } = integrationStore.getState();
  integrationStore.setState({ outbox: outbox.filter((e) => e.id !== id) });
}

function incrementAttempts(id: string) {
  const { outbox } = integrationStore.getState();
  integrationStore.setState({
    outbox: outbox
      .map((e) => (e.id === id ? { ...e, attempts: e.attempts + 1 } : e))
      .filter((e) => e.attempts < MAX_ATTEMPTS),
  });
}

type SubmitResult = "ok" | "permanent" | "retry";

function handleResult(entry: ScrobbleEntry, result: SubmitResult) {
  if (result === "ok" || result === "permanent") removeEntry(entry.id);
  else incrementAttempts(entry.id);
}

function classifyStatus(status: number): SubmitResult {
  if (status >= 200 && status < 300) return "ok";
  if (status === 400 || status === 401 || status === 403) return "permanent";
  // 429 / 5xx / anything else -> retry later.
  return "retry";
}

async function submitEntry(entry: ScrobbleEntry): Promise<SubmitResult> {
  try {
    const status =
      entry.service === "listenbrainz"
        ? await submitListenBrainz(entry)
        : await submitLastfm(entry);
    return classifyStatus(status);
  } catch {
    // Network failure -> retry.
    return "retry";
  }
}

async function submitListenBrainz(entry: ScrobbleEntry) {
  const { listenbrainzToken } = integrationStore.getState();
  if (!listenbrainzToken) return 401;

  const res = await fetch(LISTENBRAINZ_URL, {
    method: "POST",
    headers: {
      Authorization: `Token ${listenbrainzToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      listen_type: "single",
      payload: [
        {
          listened_at: Math.floor(entry.createdAt / 1000),
          track_metadata: {
            artist_name: entry.payload.artist_name,
            track_name: entry.payload.track_name,
            release_name: entry.payload.release_name || undefined,
            additional_info: {
              submission_client: entry.payload.submission_client,
              media_player: entry.payload.media_player,
              duration_ms: Number(entry.payload.duration_ms),
            },
          },
        },
      ],
    }),
  });
  return res.status;
}

async function submitLastfm(entry: ScrobbleEntry) {
  const { lastfmApiKey, lastfmApiSecret, lastfmSessionKey } =
    integrationStore.getState();
  if (!lastfmApiKey || !lastfmApiSecret || !lastfmSessionKey) return 401;

  const { artist, track, timestamp, duration } = entry.payload;
  // A missing field means a malformed entry — drop it instead of retrying.
  if (!artist || !track || !timestamp || !duration) return 400;

  const params: Record<string, string> = {
    method: "track.scrobble",
    api_key: lastfmApiKey,
    sk: lastfmSessionKey,
    artist,
    track,
    timestamp,
    duration,
    format: "json",
  };
  // `format` is excluded from the signature.
  const sigParams = { ...params };
  delete sigParams["format"];
  params["api_sig"] = signParams(sigParams, lastfmApiSecret);

  const res = await fetch(LASTFM_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: encodeForm(params),
  });
  return res.status;
}
//#endregion

//#region Last.fm Signing
/**
 * Last.fm `api_sig`: sort params by key, concatenate `key + value`, append the
 * shared secret, then MD5 (lowercase hex).
 */
export function signParams(params: Record<string, string>, apiSecret: string) {
  const str = Object.keys(params)
    .sort()
    .map((key) => `${key}${params[key]}`)
    .join("");
  return md5(str + apiSecret);
}

function encodeForm(params: Record<string, string>) {
  return Object.entries(params)
    .map(
      ([key, value]) =>
        `${encodeURIComponent(key)}=${encodeURIComponent(value)}`,
    )
    .join("&");
}
//#endregion
