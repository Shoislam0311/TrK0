// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import AsyncStorage from "expo-sqlite/kv-store";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";

import {
  setEnabledSources,
  setPreferredSource as setEnginePreferredSource,
} from "@trk0/core";

export const AUDIO_SOURCE_IDS = [
  "youtube",
  "jiosaavn",
  "audius",
  "soundcloud",
] as const;

export type AudioSourceId = (typeof AUDIO_SOURCE_IDS)[number];
export type PreferredSource = AudioSourceId | "auto";
export type EnabledSources = Record<AudioSourceId, boolean>;
/** Per-track overrides keyed by the local track id. Absence = Auto. */
export type TrackSourceOverrides = Record<string, AudioSourceId>;

export const AUDIO_SOURCE_LABELS: Record<AudioSourceId, string> = {
  youtube: "YouTube Music",
  jiosaavn: "JioSaavn",
  audius: "Audius",
  soundcloud: "SoundCloud",
};

const STORAGE_KEY = "online::enabledSources";

export const DEFAULT_ENABLED_SOURCES: EnabledSources = {
  youtube: true,
  jiosaavn: true,
  audius: true,
  soundcloud: true,
};

function isSourceId(value: unknown): value is AudioSourceId {
  return (
    typeof value === "string" &&
    (AUDIO_SOURCE_IDS as readonly string[]).includes(value)
  );
}

function activeSourceIds(enabled: EnabledSources) {
  return AUDIO_SOURCE_IDS.filter((id) => enabled[id]);
}

type SourceSettingsStore = {
  enabled: EnabledSources;
  preferredSource: PreferredSource;
  trackSources: TrackSourceOverrides;
  hydrate: () => Promise<void>;
  setSourceEnabled: (id: AudioSourceId, enabled: boolean) => Promise<void>;
  setPreferredSource: (source: PreferredSource) => Promise<void>;
  setTrackSource: (trackId: string, source: PreferredSource) => Promise<void>;
  getEffectiveSource: (trackId: string | null | undefined) => PreferredSource;
};

export const sourceSettingsStore = createStore<SourceSettingsStore>(
  (set, get) => {
    const persist = async (
      enabled: EnabledSources,
      preferredSource: PreferredSource,
      trackSources: TrackSourceOverrides,
    ) => {
      await AsyncStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ enabled, preferredSource, trackSources }),
      );
    };

    return {
      enabled: DEFAULT_ENABLED_SOURCES,
      preferredSource: "auto",
      trackSources: {},
      hydrate: async () => {
        let enabled = { ...DEFAULT_ENABLED_SOURCES };
        let preferredSource: PreferredSource = "auto";
        let trackSources: TrackSourceOverrides = {};
        try {
          const raw = await AsyncStorage.getItem(STORAGE_KEY);
          if (raw) {
            const parsed = JSON.parse(raw) as {
              enabled?: Partial<EnabledSources>;
              preferredSource?: unknown;
              trackSources?: unknown;
              youtube?: boolean;
              jiosaavn?: boolean;
              audius?: boolean;
              soundcloud?: boolean;
            };
            // Older shape stored the toggles at the top level.
            const enabledRaw = parsed.enabled ?? parsed;
            enabled = {
              youtube: enabledRaw.youtube !== false,
              jiosaavn: enabledRaw.jiosaavn !== false,
              audius: enabledRaw.audius !== false,
              soundcloud: enabledRaw.soundcloud !== false,
            };
            if (
              parsed.preferredSource !== undefined &&
              (parsed.preferredSource === "auto" ||
                isSourceId(parsed.preferredSource))
            ) {
              preferredSource = parsed.preferredSource;
            }
            if (
              parsed.trackSources &&
              typeof parsed.trackSources === "object"
            ) {
              for (const [trackId, value] of Object.entries(
                parsed.trackSources as Record<string, unknown>,
              )) {
                if (isSourceId(value) && enabled[value]) {
                  trackSources[trackId] = value;
                }
              }
            }
          }
        } catch (err) {
          console.log("[Sources] Could not read enabled sources.", err);
        }
        if (preferredSource !== "auto" && !enabled[preferredSource]) {
          preferredSource = "auto";
        }
        try {
          await setEnabledSources(activeSourceIds(enabled));
          await setEnginePreferredSource(
            preferredSource === "auto" ? null : preferredSource,
          );
          set({ enabled, preferredSource, trackSources });
        } catch (err) {
          console.log("[Sources] Could not apply source settings.", err);
          set({
            enabled: DEFAULT_ENABLED_SOURCES,
            preferredSource: "auto",
            trackSources: {},
          });
        }
      },
      setSourceEnabled: async (id, enabled) => {
        const state = get();
        const nextEnabled = { ...state.enabled, [id]: enabled };
        const nextPreferred: PreferredSource =
          !enabled && state.preferredSource === id
            ? "auto"
            : state.preferredSource;
        const nextTrackSources: TrackSourceOverrides = {};
        for (const [trackId, source] of Object.entries(state.trackSources)) {
          if (source !== id || enabled) nextTrackSources[trackId] = source;
        }
        await setEnabledSources(activeSourceIds(nextEnabled));
        if (nextPreferred !== state.preferredSource) {
          await setEnginePreferredSource(null);
        }
        await persist(nextEnabled, nextPreferred, nextTrackSources);
        set({
          enabled: nextEnabled,
          preferredSource: nextPreferred,
          trackSources: nextTrackSources,
        });
      },
      setPreferredSource: async (source) => {
        const { enabled } = get();
        if (source !== "auto" && (!isSourceId(source) || !enabled[source])) {
          throw new Error("That audio source is disabled.");
        }
        await setEnginePreferredSource(source === "auto" ? null : source);
        const { trackSources } = get();
        await persist(enabled, source, trackSources);
        set({ preferredSource: source });
      },
      setTrackSource: async (trackId, source) => {
        const state = get();
        if (
          source !== "auto" &&
          (!isSourceId(source) || !state.enabled[source])
        ) {
          throw new Error("That audio source is disabled.");
        }
        const nextTrackSources = { ...state.trackSources };
        if (source === "auto") delete nextTrackSources[trackId];
        else nextTrackSources[trackId] = source;
        await persist(state.enabled, state.preferredSource, nextTrackSources);
        set({ trackSources: nextTrackSources });
      },
      getEffectiveSource: (trackId) => {
        const state = get();
        if (trackId) {
          const override = state.trackSources[trackId];
          if (override && state.enabled[override]) return override;
        }
        if (
          state.preferredSource !== "auto" &&
          state.enabled[state.preferredSource]
        ) {
          return state.preferredSource;
        }
        return "auto";
      },
    };
  },
);

export function useEnabledSources() {
  return useStore(sourceSettingsStore, (s) => s.enabled);
}

/** Effective audio source for a track: per-track override, then default. */
export function getEffectiveSource(trackId: string | null | undefined) {
  return sourceSettingsStore.getState().getEffectiveSource(trackId);
}

export function usePreferredSource() {
  return useStore(sourceSettingsStore, (s) => s.preferredSource);
}

export function useTrackSourceOverride(trackId: string | null | undefined) {
  return useStore(
    sourceSettingsStore,
    (s) => (trackId ? s.trackSources[trackId] : undefined) ?? "auto",
  );
}
