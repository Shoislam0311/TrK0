// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import AsyncStorage from "expo-sqlite/kv-store";
import { Directory, File, Paths } from "expo-file-system";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";

import {
  clearYoutubeSession as clearEngineYoutubeSession,
  setYoutubeSession,
  youtubeAccount,
} from "@trk0/core";

export type YoutubeProfile = {
  name: string;
  handle: string | null;
  /** Local file URI of the profile photo saved on this device. */
  avatarPath: string | null;
};

export type YoutubeSession = {
  /** Cookie header from a signed-in music.youtube.com session. */
  cookie: string;
  /** `VISITOR_DATA` captured from the sign-in page, when available. */
  visitorData: string | null;
  /** `DATASYNC_ID` (before `||`) captured from the sign-in page, when available. */
  dataSyncId: string | null;
  /** Account name/handle and the on-device profile photo. */
  profile: YoutubeProfile | null;
};

const STORAGE_KEY = "youtube::session";
const ProfileDirectory = Paths.join(Paths.document, "profile");
const ProfileAvatarFile = Paths.join(ProfileDirectory, "youtube-avatar.jpg");

async function downloadAvatar(url: string): Promise<string | null> {
  try {
    const dir = new Directory(ProfileDirectory);
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
    const file = await File.downloadFileAsync(
      url,
      new File(ProfileAvatarFile),
      { idempotent: true },
    );
    return file.exists ? file.uri : null;
  } catch (err) {
    console.log("[YouTube Auth] Could not save profile photo.", err);
    return null;
  }
}

async function deleteAvatar(path: string | null | undefined) {
  if (!path) return;
  try {
    const file = new File(path);
    if (file.exists) file.delete();
  } catch (err) {
    console.log("[YouTube Auth] Could not remove profile photo.", err);
  }
}

async function loadProfile(
  previous: YoutubeProfile | null,
): Promise<YoutubeProfile | null> {
  try {
    const account = await youtubeAccount();
    let avatarPath = previous?.avatarPath ?? null;
    if (account.avatarUrl) {
      avatarPath = (await downloadAvatar(account.avatarUrl)) ?? avatarPath;
    }
    return { name: account.name, handle: account.handle, avatarPath };
  } catch (err) {
    console.log("[YouTube Auth] Could not load profile.", err);
    return previous;
  }
}

type YoutubeAuthStore = {
  session: YoutubeSession | null;
  hydrate: () => Promise<void>;
  setSession: (session: {
    cookie: string;
    visitorData: string | null;
    dataSyncId: string | null;
  }) => Promise<YoutubeProfile | null>;
  clear: () => Promise<void>;
};

export const youtubeAuthStore = createStore<YoutubeAuthStore>((set, get) => ({
  session: null,
  hydrate: async () => {
    const raw = await AsyncStorage.getItem(STORAGE_KEY).catch(() => null);
    if (!raw) {
      set({ session: null });
      return;
    }
    try {
      const parsed = JSON.parse(raw) as Partial<YoutubeSession>;
      if (!parsed.cookie?.trim()) throw new Error("Cookie is empty.");
      const base: YoutubeSession = {
        cookie: parsed.cookie.trim(),
        visitorData: parsed.visitorData ?? null,
        dataSyncId: parsed.dataSyncId ?? null,
        profile: parsed.profile ?? null,
      };
      try {
        await setYoutubeSession(base.cookie, base.visitorData, base.dataSyncId);
      } catch (err) {
        console.log("[YouTube Auth] Stored session rejected.", err);
        await deleteAvatar(base.profile?.avatarPath);
        await AsyncStorage.removeItem(STORAGE_KEY).catch(() => {});
        set({ session: null });
        return;
      }
      set({ session: base });
      // Refresh name/handle/photo in the background; keep the stored profile
      // when the network or account endpoint is unavailable.
      void (async () => {
        const profile = await loadProfile(base.profile);
        if (!profile) return;
        const current = get().session;
        if (current?.cookie !== base.cookie) return;
        const next = { ...current, profile };
        set({ session: next });
        await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(
          () => {},
        );
      })();
    } catch (err) {
      console.log("[YouTube Auth] Could not restore session.", err);
      await AsyncStorage.removeItem(STORAGE_KEY).catch(() => {});
      set({ session: null });
    }
  },
  setSession: async (session) => {
    const trimmed = session.cookie.trim();
    if (!trimmed) throw new Error("Cookie is empty.");
    const base: YoutubeSession = {
      cookie: trimmed,
      visitorData: session.visitorData?.trim() || null,
      dataSyncId: session.dataSyncId?.trim() || null,
      profile: null,
    };
    await setYoutubeSession(base.cookie, base.visitorData, base.dataSyncId);
    const profile = await loadProfile(null);
    const next = { ...base, profile };
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    set({ session: next });
    return profile;
  },
  clear: async () => {
    const current = get().session;
    await deleteAvatar(current?.profile?.avatarPath);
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
