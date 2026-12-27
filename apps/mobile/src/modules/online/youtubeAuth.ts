// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import AsyncStorage from "expo-sqlite/kv-store";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";

import {
  clearYoutubeSession as clearEngineYoutubeSession,
  setYoutubeSession,
} from "@trk0/core";

export type YoutubeSession = {
  /** Cookie header from a signed-in music.youtube.com session. */
  cookie: string;
  /** `VISITOR_DATA` captured from the sign-in page, when available. */
  visitorData: string | null;
  /** `DATASYNC_ID` (before `||`) captured from the sign-in page, when available. */
  dataSyncId: string | null;
};

const STORAGE_KEY = "youtube::session";

type YoutubeAuthStore = {
  session: YoutubeSession | null;
  hydrate: () => Promise<void>;
  setSession: (session: YoutubeSession) => Promise<void>;
  clear: () => Promise<void>;
};

export const youtubeAuthStore = createStore<YoutubeAuthStore>((set) => ({
  session: null,
  hydrate: async () => {
    const raw = await AsyncStorage.getItem(STORAGE_KEY).catch(() => null);
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as Partial<YoutubeSession>;
        if (parsed.cookie?.trim()) {
          const session: YoutubeSession = {
            cookie: parsed.cookie.trim(),
            visitorData: parsed.visitorData ?? null,
            dataSyncId: parsed.dataSyncId ?? null,
          };
          await setYoutubeSession(
            session.cookie,
            session.visitorData,
            session.dataSyncId,
          );
          set({ session });
          return;
        }
      } catch (err) {
        console.log("[YouTube Auth] Could not restore session.", err);
        await AsyncStorage.removeItem(STORAGE_KEY).catch(() => {});
      }
    }
    set({ session: null });
  },
  setSession: async (session) => {
    const trimmed = session.cookie.trim();
    if (!trimmed) throw new Error("Cookie is empty.");
    const next: YoutubeSession = {
      cookie: trimmed,
      visitorData: session.visitorData?.trim() || null,
      dataSyncId: session.dataSyncId?.trim() || null,
    };
    await setYoutubeSession(next.cookie, next.visitorData, next.dataSyncId);
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    set({ session: next });
  },
  clear: async () => {
    await AsyncStorage.removeItem(STORAGE_KEY).catch(() => {});
    await clearEngineYoutubeSession().catch((err) => {
      console.log("[YouTube Auth] Could not clear engine session.", err);
    });
    set({ session: null });
  },
}));

export function useYoutubeSession() {
  return useStore(youtubeAuthStore, (s) => s.session);
}
