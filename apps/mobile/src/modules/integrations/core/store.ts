// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { useStore } from "zustand";

import { createPersistedStore } from "~/lib/zustand";

export type ScrobbleService = "listenbrainz" | "lastfm";

/** A scrobble waiting to be submitted to a service. */
export type ScrobbleEntry = {
  id: string;
  service: ScrobbleService;
  createdAt: number;
  attempts: number;
  /** Service-specific request body fields. */
  payload: Record<string, string>;
};

export type IntegrationStore = {
  _hasHydrated: boolean;
  _init: () => void;

  listenbrainzEnabled: boolean;
  /** Plaintext user token — see note in `ScrobblingSettingsView`. */
  listenbrainzToken: string;

  lastfmEnabled: boolean;
  lastfmApiKey: string;
  lastfmApiSecret: string;
  lastfmSessionKey: string;

  outbox: ScrobbleEntry[];
};

const PersistedFields: (keyof IntegrationStore)[] = [
  "listenbrainzEnabled",
  "listenbrainzToken",
  "lastfmEnabled",
  "lastfmApiKey",
  "lastfmApiSecret",
  "lastfmSessionKey",
  "outbox",
];

export const integrationStore = createPersistedStore<IntegrationStore>(
  (set) => ({
    _hasHydrated: false,
    _init: () => {
      set({ _hasHydrated: true });
    },

    listenbrainzEnabled: false,
    listenbrainzToken: "",

    lastfmEnabled: false,
    lastfmApiKey: "",
    lastfmApiSecret: "",
    lastfmSessionKey: "",

    outbox: [],
  }),
  {
    name: "music::integrations",
    skipHydration: true,
    // Only store some fields in AsyncStorage.
    partialize: (state) =>
      Object.fromEntries(
        Object.entries(state).filter(([key]) =>
          PersistedFields.includes(key as keyof IntegrationStore),
        ),
      ),
    // Listen to when the store is hydrated.
    onRehydrateStorage: () => {
      return (state, error) => {
        if (error) console.log("[Integration Store]", error);
        else state?._init();
      };
    },
  },
);

export function useIntegrationStore<T>(selector: (s: IntegrationStore) => T): T {
  return useStore(integrationStore, selector);
}
