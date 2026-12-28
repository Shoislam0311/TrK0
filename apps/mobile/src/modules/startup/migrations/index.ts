// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import type { Asset } from "@missingcore/native-utils/media";
import { getAudioAssets } from "@missingcore/native-utils/media";
import type { SQL } from "drizzle-orm";
import { eq, gt, inArray, sql } from "drizzle-orm";
import { Image } from "expo-image";
import AsyncStorage from "expo-sqlite/kv-store";

import { db } from "~/db";
import type { HiddenTrack } from "~/db/schema";
import {
  albumsToArtists,
  hiddenTracks,
  lyrics,
  playlists,
  tracks,
  tracksPlayEvents,
  tracksToArtists,
  tracksToPlaylists,
  waveformSamples,
} from "~/db/schema";

import { updatePlaylist } from "~/data/playlist/api";
import { playbackStore } from "~/stores/Playback/store";
import { preferenceStore } from "~/stores/Preference/store";
import type { ViewPreferenceStore } from "~/stores/ViewPreference/constants";
import { viewPreferenceStore } from "~/stores/ViewPreference/store";

import type { Tab } from "~/stores/Preference/types";
import type { MigrationOption } from "./constants";
import { MigrationHistory } from "./constants";

import { iAsc } from "~/lib/drizzle";
import { chunkArray } from "~/utils/object";
import { BATCH_PRESETS } from "~/utils/promise";
import { isString } from "~/utils/validation";
import { FavoritesPlaylistKey } from "~/modules/media/constants";

/**
 * Run code to change some values prior to indexing for any changes
 * between updates that would require it.
 */
export async function checkForMigrations() {
  const value = await AsyncStorage.getItem("last-adjustment");
  const lastMigrationCode = value !== null ? Number(value) : -1;

  //? Ensure the "Favorite Tracks" playlist exist.
  await db
    .insert(playlists)
    .values({ name: FavoritesPlaylistKey, isFavorite: true })
    .onConflictDoUpdate({
      target: [playlists.name],
      // Keep the "Favorite Tracks" playlist as favorited.
      set: { isFavorite: true },
    });

  // Exit early if we don't need to do any migrations.
  const lastestMigrationCode = Object.keys(MigrationHistory).length - 1;
  if (lastMigrationCode === lastestMigrationCode) return;

  // Get the list of migrations we need to make.
  const pendingMigrations: MigrationOption[] = [];
  for (let i = lastMigrationCode; i < lastestMigrationCode; i++) {
    pendingMigrations.push(...(MigrationHistory[i + 1]?.changes ?? []));
  }

  // Apply migrations.
  for (const migration of pendingMigrations) {
    await MigrationFunctionMap[migration](lastMigrationCode);
  }

  // Make sure we don't do this logic all over again.
  await AsyncStorage.setItem("last-adjustment", `${lastestMigrationCode}`);
}

/** Logic we want to run depending on what migrations we need to do. */
const MigrationFunctionMap: Record<
  MigrationOption,
  (lastMigrationCode: number) => Promise<void>
> = {
  //? v2.6.0
  "hide-home-tab": async () => {
    preferenceStore.setState((prev) => {
      const updatedTabOrder = [...prev.tabsOrder] as Tab[];
      // Don't add "home" if it's already in there.
      if (!(prev.tabsOrder as string[]).includes("home")) {
        updatedTabOrder.unshift("home" as Tab);
      }

      const updatedTabsVisibility = Object.fromEntries(
        Object.entries(prev.tabsVisibility).concat([["home", true]]),
      ) as unknown as Record<Tab, boolean>;

      return {
        tabsOrder: updatedTabOrder,
        tabsVisibility: updatedTabsVisibility,
      };
    });
  },

  //? v3.0.0-rc.0
  "onboarding-flow": async (lastMigrationCode) => {
    //? Ensure we skip the onboarding screen if `lastMigrationCode !== -1`.
    if (lastMigrationCode !== -1) {
      preferenceStore.setState((prev) => {
        const updatedTabOrder = [...prev.tabsOrder];
        // Don't add "genre" if it's already in there.
        if (!(prev.tabsOrder as string[]).includes("genre")) {
          updatedTabOrder.push("genre");
        }

        const updatedTabsVisibility = Object.fromEntries(
          Object.entries(prev.tabsVisibility).concat([["genre", true]]),
        ) as unknown as Record<Tab, boolean>;

        return {
          completedOnboarding: true,
          //? Enable `checkForUpdates` for existing users as it's off by default
          //? for new users due to now having a proper onboarding screen.
          checkForUpdates: true,

          //? Add "Genre" tab.
          tabsOrder: updatedTabOrder,
          tabsVisibility: updatedTabsVisibility,
        };
      });
    }
  },
  "hidden-tracks": async () => {
    const prevHiddenTracks = await db.query.tracks.findMany({
      columns: { id: true, name: true, uri: true, hiddenAt: true },
      where: (fields, { isNotNull }) => isNotNull(fields.hiddenAt),
    });
    if (prevHiddenTracks.length > 0) {
      const hiddenTrackIds = prevHiddenTracks.map((t) => t.id);
      await db
        .insert(hiddenTracks)
        .values(prevHiddenTracks as HiddenTrack[])
        .onConflictDoNothing();
      // Delete relations from hidden tracks.
      await Promise.allSettled([
        db.delete(tracks).where(inArray(tracks.id, hiddenTrackIds)),
        db
          .delete(tracksToPlaylists)
          .where(inArray(tracksToPlaylists.trackId, hiddenTrackIds)),
        db
          .delete(waveformSamples)
          .where(inArray(waveformSamples.trackId, hiddenTrackIds)),
      ]);
    }
  },
  "multi-artist": async () => {
    //? 1. Create track-artist relations.
    const trackArtistNames = await db.query.tracks.findMany({
      columns: { id: true, rawArtistName: true },
    });

    // `rawArtistName` should already exist in the Artists table, so only
    // the junction table needs to be populated.
    const trackBatches = chunkArray(trackArtistNames, 200);
    for (const tBatch of trackBatches) {
      const entries = tBatch
        .map((relation) => {
          if (!relation || !relation.rawArtistName) return undefined;
          return { trackId: relation.id, artistName: relation.rawArtistName };
        })
        .filter((entry) => entry !== undefined);
      if (entries.length > 0) {
        // Populate junction table with old Artist Name values.
        await db.insert(tracksToArtists).values(entries).onConflictDoNothing();
      }
    }

    //? 2. Create album-artist relations.
    const albumArtistNames = await db.query.albums.findMany({
      columns: { id: true, artistsKey: true },
    });

    // `artistsKey` should already exist in the Artists table, so only
    // the junction table needs to be populated.
    const albumBatches = chunkArray(albumArtistNames, 200);
    for (const aBatch of albumBatches) {
      // Populate junction table with old Artist Name values.
      await db
        .insert(albumsToArtists)
        .values(
          aBatch.map((a) => ({ albumId: a.id, artistName: a.artistsKey })),
        )
        .onConflictDoNothing();
    }
  },
  favorites: async () => {
    //? 1. Fix `playingFrom` if we last played from the "Favorite Tracks" list.
    const { playingFrom } = playbackStore.getState();
    if (playingFrom?.id === "Favorite Tracks") {
      playbackStore.setState({
        playingFrom: { type: "playlist", id: FavoritesPlaylistKey },
      });
    }

    //? 2. Migrate tracks over.
    const favTracks = await db.query.tracks.findMany({
      columns: { id: true },
      where: (fields, { eq }) => eq(fields.isFavorite, true),
      orderBy: (fields) => iAsc(fields.name),
    });

    try {
      if (favTracks.length === 0) return;
      await updatePlaylist(FavoritesPlaylistKey, { tracks: favTracks });
    } catch (err) {
      console.log("[Failed to migrate favorite tracks]", err);
    }
  },

  //? v3.4.0-rc.0
  "clear-image-cache": async () => {
    await Image.clearDiskCache();
  },

  //? v3.5.0-rc.0
  "waveform-slider": async () => {
    const defaultToWaveform: boolean =
      // @ts-expect-error - Field previously existed.
      preferenceStore.getState().waveformSlider;
    if (defaultToWaveform === true) {
      preferenceStore.setState({ seekbarDesign: "waveform" });
    }
  },

  //? v3.6.0-rc.0
  "geist-font": async () => {
    const { accentFont, primaryFont } = preferenceStore.getState();
    const removedFonts = ["Roboto", "Inter"];
    if (isString(accentFont) && removedFonts.includes(accentFont)) {
      preferenceStore.setState({ accentFont: "Geist" });
    }
    if (isString(primaryFont) && removedFonts.includes(primaryFont)) {
      preferenceStore.setState({ primaryFont: "Geist" });
    }
  },
  "insane-play-event-time": async () => {
    //? Delete any `tracksPlayEvents` greater than 30 minutes due to a flaw
    //? with the sleep timer completion not finalizing the session, resulting
    //? in the possibility of a giant entry being added when we play a different
    //? track of close the app.
    await db
      .delete(tracksPlayEvents)
      .where(gt(tracksPlayEvents.playTime, 30 * 60));
  },

  //? v3.10.0-rc.0
  "populate-added-time": async () => {
    //? 1. Populate `addedTime` field on tracks (should be relative fast).
    // Get all audio files discoverable by MediaStore.
    const foundAssets: Asset[] = [];
    let isComplete = false;
    let lastRead: number | undefined;
    try {
      do {
        const { assets, endCursor, hasNextPage } = await getAudioAssets({
          first: BATCH_PRESETS.LIGHT,
          after: lastRead,
        });
        foundAssets.push(...assets);
        // Stop if the page is empty or the cursor did not advance.
        isComplete =
          !hasNextPage || assets.length === 0 || endCursor === lastRead;
        lastRead = endCursor;
      } while (!isComplete);
    } catch (err) {
      //? Seems highly unlikely that querying the content provider without
      //? accepting `READ_MEDIA_AUDIO` permissions (ie: a new user) will
      //? throw an error.
      console.log(err);
    }

    const trackBatches = chunkArray(foundAssets, 100);
    for (const tBatch of trackBatches) {
      if (tBatch.length === 0) continue;

      // Ref: https://orm.drizzle.team/docs/sqlite/guides/update-many-with-different-value
      const sqlChunks: SQL[] = [];
      const ids: string[] = [];

      sqlChunks.push(sql`(case`);
      for (const { id, addedTime } of tBatch) {
        sqlChunks.push(sql`when ${tracks.id} = ${id} then ${addedTime}`);
        ids.push(id);
      }
      sqlChunks.push(sql`end)`);

      await db
        .update(tracks)
        .set({ addedTime: sql.join(sqlChunks, sql.raw(" ")) })
        .where(inArray(tracks.id, ids));
    }

    //? 2. Remove use of `discoverTime` sort option.
    const updatedEntries: Partial<ViewPreferenceStore> = {};
    (["folderOrder", "trackOrder"] as const).forEach((key) => {
      const prevVal = viewPreferenceStore.getState()[key] as string;
      if (prevVal === "discoverTime") updatedEntries[key] = "addedTime";
    });

    if (Object.keys(updatedEntries).length > 0) {
      viewPreferenceStore.setState(updatedEntries);
    }
  },

  //? v1.1.0 — online-first: add Online as the first tab and default home.
  "online-first": async () => {
    preferenceStore.setState((prev) => {
      const updatedTabOrder = [...prev.tabsOrder];
      if (!(prev.tabsOrder as string[]).includes("online")) {
        updatedTabOrder.unshift("online");
      }

      const updatedTabsVisibility = Object.fromEntries(
        Object.entries(prev.tabsVisibility).concat([["online", true]]),
      ) as unknown as Record<Tab, boolean>;

      return {
        tabsOrder: updatedTabOrder,
        tabsVisibility: updatedTabsVisibility,
        // The old "home" tab no longer exists; default to Online.
        homeTab: (prev.homeTab as string) === "home" ? "online" : prev.homeTab,
      };
    });
  },

  //? v1.2.0 — online streaming uses the built-in 320 kbps source by default.
  "prefer-320": async () => {
    if (!preferenceStore.getState().prefer320) {
      preferenceStore.setState({ prefer320: true });
    }
  },

  //? v1.2.0 — upgrade built-in lyrics providers to fuzzy search + word-sync.
  "lyric-providers": async () => {
    const { lyricStore } = await import("~/modules/lyric/core/store");
    const { DefaultLyricProviders } =
      await import("~/modules/lyric/core/constants");
    const existing = lyricStore.getState().providers;
    const updated = existing.map((provider) => {
      if (!provider.id.startsWith("builtin-")) return provider;
      const replacement = DefaultLyricProviders.find(
        (p) => p.id === provider.id,
      );
      return replacement ? { ...provider, ...replacement } : provider;
    });
    const wordProvider = DefaultLyricProviders.find(
      (p) => p.id === "builtin-lrclib-word",
    );
    if (wordProvider && !updated.some((p) => p.id === wordProvider.id)) {
      updated.unshift(wordProvider);
    }
    lyricStore.setState({ providers: [...updated] });
  },

  //? v1.3.1 — add Better Lyrics in default precedence order.
  "lyric-providers-v131": async () => {
    const { lyricStore } = await import("~/modules/lyric/core/store");
    const { DefaultLyricProviders } =
      await import("~/modules/lyric/core/constants");
    const removedFallbacks = new Set([
      "builtin-lyrist",
      "builtin-some-random-api",
    ]);
    const newBuiltinIds = new Set(["builtin-better-lyrics"]);
    const defaultOrder = new Map(
      DefaultLyricProviders.map((provider, index) => [provider.id, index]),
    );
    const providers = lyricStore
      .getState()
      .providers.filter((provider) => !removedFallbacks.has(provider.id));

    // Insert only the newly introduced built-ins; don't resurrect ones the
    // user deleted, and keep custom providers where they are.
    for (const provider of DefaultLyricProviders) {
      if (!newBuiltinIds.has(provider.id)) continue;
      if (providers.some((entry) => entry.id === provider.id)) continue;
      const providerOrder = defaultOrder.get(provider.id)!;
      let insertAt = -1;
      for (let i = 0; i < providers.length; i++) {
        const existingOrder = defaultOrder.get(providers[i]!.id);
        if (existingOrder !== undefined && existingOrder > providerOrder) {
          insertAt = i;
          break;
        }
      }
      if (insertAt === -1) {
        let lastBuiltin = -1;
        for (let i = 0; i < providers.length; i++) {
          if (defaultOrder.has(providers[i]!.id)) lastBuiltin = i;
        }
        insertAt = lastBuiltin === -1 ? 0 : lastBuiltin + 1;
      }
      providers.splice(insertAt, 0, provider);
    }
    lyricStore.setState({ providers });
  },

  //? v1.3.2 — replace lyrics.ovh with lrc.red in default precedence order.
  "lyric-providers-v132": async () => {
    const { lyricStore } = await import("~/modules/lyric/core/store");
    const { DefaultLyricProviders } =
      await import("~/modules/lyric/core/constants");
    const lrcRed = DefaultLyricProviders.find(
      (provider) => provider.id === "builtin-lrcred",
    );
    const defaultOrder = new Map(
      DefaultLyricProviders.map((provider, index) => [provider.id, index]),
    );
    const state = lyricStore.getState();
    const providers = state.providers.filter(
      (provider) =>
        provider.id !== "builtin-lyrics-ovh" &&
        !/^https?:\/\/api\.lyrics\.ovh\//i.test(provider.endpoint),
    );

    if (
      lrcRed &&
      providers.length > 0 &&
      !providers.some((provider) => provider.id === lrcRed.id)
    ) {
      const providerOrder = defaultOrder.get(lrcRed.id)!;
      let insertAt = providers.findIndex((provider) => {
        const existingOrder = defaultOrder.get(provider.id);
        return existingOrder !== undefined && existingOrder > providerOrder;
      });
      if (insertAt === -1) {
        let lastBuiltin = -1;
        for (let i = 0; i < providers.length; i++) {
          if (defaultOrder.has(providers[i]!.id)) lastBuiltin = i;
        }
        insertAt = lastBuiltin === -1 ? 0 : lastBuiltin + 1;
      }
      providers.splice(insertAt, 0, lrcRed);
    }

    lyricStore.setState({
      providers,
      selectedProviderId: providers.some(
        (provider) => provider.id === state.selectedProviderId,
      )
        ? state.selectedProviderId
        : null,
    });

    // Cached lyrics are kept intact: the table has no provenance column, so a
    // heuristic cleanup could delete user-authored or embedded lyrics.
  },

  //? v1.3.3 — remove NetEase (returned Chinese/wrong lyrics), reset the
  //? global provider override, and drop cached lyrics that clearly mismatch
  //? the track's script or carry NetEase's Chinese credit lines.
  "lyric-providers-v133": async () => {
    const { lyricStore } = await import("~/modules/lyric/core/store");
    const { hasChineseProviderCredits, isWrongScriptLyric } =
      await import("~/modules/lyric/core/matching");
    const state = lyricStore.getState();
    const providers = state.providers.filter(
      (provider) =>
        provider.id !== "builtin-netease" &&
        !/^https?:\/\/music\.163\.com\//i.test(provider.endpoint),
    );
    lyricStore.setState({
      providers,
      selectedProviderId: null,
      selectedProviderTrackId: null,
    });

    const rows = await db
      .select({
        trackId: lyrics.trackId,
        lyricText: lyrics.lyricText,
        name: tracks.name,
        onlineArtist: tracks.onlineArtist,
        onlineAlbum: tracks.onlineAlbum,
      })
      .from(lyrics)
      .innerJoin(tracks, eq(lyrics.trackId, tracks.id));
    const invalidTrackIds = rows
      .filter((row) => {
        const text = row.lyricText.trim();
        if (!text) return false;
        if (hasChineseProviderCredits(text)) return true;
        return isWrongScriptLyric(
          {
            name: row.name,
            artists: row.onlineArtist ? [row.onlineArtist] : null,
            albumName: row.onlineAlbum,
          },
          text,
        );
      })
      .map((row) => row.trackId);
    for (const trackIds of chunkArray(invalidTrackIds, 100)) {
      await db.delete(lyrics).where(inArray(lyrics.trackId, trackIds));
    }
  },

  //? v1.3.5 — remove any lingering NetEase provider (matched by id, name or
  //? endpoint), reset a provider override pointing at a removed entry, and
  //? clear all cached lyrics for online tracks so every song refetches clean
  //? lyrics with the fixed YAML/TTML parser and validation.
  "lyric-providers-v135": async () => {
    const { lyricStore } = await import("~/modules/lyric/core/store");
    const { isRemovedLyricProvider } =
      await import("~/modules/lyric/core/constants");
    const state = lyricStore.getState();
    const providers = state.providers.filter(
      (provider) => !isRemovedLyricProvider(provider),
    );
    const selectedExists = state.selectedProviderId
      ? providers.some((provider) => provider.id === state.selectedProviderId)
      : false;
    lyricStore.setState({
      providers,
      ...(selectedExists
        ? {}
        : { selectedProviderId: null, selectedProviderTrackId: null }),
    });

    const onlineTrackIds = await db
      .select({ id: tracks.id })
      .from(tracks)
      .where(eq(tracks.source, "youtube"));
    for (const trackIds of chunkArray(
      onlineTrackIds.map((row) => row.id),
      100,
    )) {
      if (trackIds.length > 0) {
        await db.delete(lyrics).where(inArray(lyrics.trackId, trackIds));
      }
    }
  },

  //? v1.3.4 — add the YouTube Music lyrics provider for existing installs.
  "lyric-providers-v134": async () => {
    const { lyricStore } = await import("~/modules/lyric/core/store");
    const { DefaultLyricProviders } =
      await import("~/modules/lyric/core/constants");
    const provider = DefaultLyricProviders.find(
      (entry) => entry.id === "builtin-ytmusic",
    );
    if (!provider) return;
    const state = lyricStore.getState();
    if (state.providers.some((entry) => entry.id === "builtin-ytmusic")) return;
    const providers = [...state.providers];
    const syncedIndex = providers.findIndex(
      (entry) => entry.id === "builtin-lrclib-synced",
    );
    providers.splice(syncedIndex >= 0 ? syncedIndex + 1 : providers.length, 0, {
      ...provider,
    });
    lyricStore.setState({ providers });
  },

  //? v1.3.3 — continuous recommended queue is on by default.
  "flow-autoplay": async () => {
    preferenceStore.setState({ flowAutoplay: true });
  },

  //? v1.3.0 — online-only navigation: download/history/library tabs.
  "online-tabs": async () => {
    preferenceStore.setState({
      homeTab: "online",
      tabsOrder: [
        "online",
        "downloads",
        "history",
        "playlist",
        "artist",
        "genre",
      ],
      tabsVisibility: {
        online: true,
        downloads: true,
        history: true,
        playlist: true,
        artist: true,
        genre: true,
      },
    });
  },
};
