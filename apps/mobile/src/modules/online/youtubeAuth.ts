// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { toast } from "@missingcore/ui/toast";
import AsyncStorage from "expo-sqlite/kv-store";
import { Directory, File, Paths } from "expo-file-system";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";

import {
  clearWebViewCookies,
  clearYoutubeSession as clearEngineYoutubeSession,
  getWebViewCookies,
  setYoutubeSession,
  youtubeAccount,
} from "@trk0/core";

import { clearAllQueries } from "~/lib/react-query";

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
  /** Whether the cookie came from the in-app WebView or a pasted header. */
  source: "webview" | "cookie";
  /** Account name/handle and the on-device profile photo. */
  profile: YoutubeProfile | null;
};

const STORAGE_KEY = "youtube::session";
const COOKIE_URL = "https://music.youtube.com";
const VALIDATION_INTERVAL_MS = 5 * 60 * 1000;
const ProfileDirectory = Paths.join(Paths.document, "profile");
const ProfileAvatarFile = Paths.join(ProfileDirectory, "youtube-avatar.jpg");

let lastValidationAt = 0;

const COOKIE_AUTH_PATTERN =
  /(?:^|;\s*)(?:SAPISID|__Secure-3PAPISID|__Secure-1PAPISID)=[^;\s]+/;

/** True when a cookie header contains a YouTube Music auth cookie. */
export function hasYoutubeAuthToken(cookie: string | null | undefined) {
  return !!cookie && COOKIE_AUTH_PATTERN.test(cookie);
}

function isSessionExpiredError(err: unknown) {
  const message =
    err instanceof Error
      ? err.message
      : String((err as { message?: unknown } | null)?.message ?? err ?? "");
  return /session expired|not signed in to youtube music/i.test(message);
}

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

/**
 * Validates the current engine session by fetching the account profile.
 * Returns `expired: true` only when YouTube reports the cookie is logged out;
 * network/parse failures keep the stored session and profile for offline use.
 */
async function fetchAccountState(previous: YoutubeProfile | null): Promise<{
  profile: YoutubeProfile | null;
  expired: boolean;
}> {
  try {
    const account = await youtubeAccount();
    let avatarPath = previous?.avatarPath ?? null;
    if (account.avatarUrl) {
      avatarPath = (await downloadAvatar(account.avatarUrl)) ?? avatarPath;
    }
    return {
      profile: { name: account.name, handle: account.handle, avatarPath },
      expired: false,
    };
  } catch (err) {
    if (isSessionExpiredError(err)) {
      console.log("[YouTube Auth] Session expired.", err);
      return { profile: null, expired: true };
    }
    console.log("[YouTube Auth] Could not load profile.", err);
    return { profile: previous, expired: false };
  }
}

/**
 * Echo Music keeps the WebView cookie jar alive after login. Google rotates
 * short-lived auth cookies (`__Secure-3PSIDTS` etc.) inside that jar, so for
 * WebView sessions re-read it on resume/startup and prefer the refreshed
 * cookie over our stored copy.
 */
async function refreshWebViewCookie(
  session: YoutubeSession,
): Promise<YoutubeSession> {
  if (session.source !== "webview") return session;
  const jarCookie = await getWebViewCookies(COOKIE_URL).catch(() => null);
  const trimmed = jarCookie?.trim();
  if (!trimmed || !hasYoutubeAuthToken(trimmed) || trimmed === session.cookie) {
    return session;
  }
  return { ...session, cookie: trimmed };
}

async function discardSession(
  avatarPath: string | null | undefined,
  notify = false,
) {
  await deleteAvatar(avatarPath);
  await AsyncStorage.removeItem(STORAGE_KEY).catch(() => {});
  await clearEngineYoutubeSession().catch((err) => {
    console.log("[YouTube Auth] Could not clear engine session.", err);
  });
  await clearWebViewCookies().catch(() => {});
  clearAllQueries();
  if (notify) toast.tError("feat.online.youtubeSessionExpired");
}

type YoutubeAuthStore = {
  session: YoutubeSession | null;
  hydrate: () => Promise<void>;
  setSession: (session: {
    cookie: string;
    visitorData: string | null;
    dataSyncId: string | null;
    source?: "webview" | "cookie";
  }) => Promise<YoutubeProfile | null>;
  /** Re-checks the stored session (and refreshes WebView cookies). */
  validateSession: (force?: boolean) => Promise<void>;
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
    let base: YoutubeSession;
    try {
      const parsed = JSON.parse(raw) as Partial<YoutubeSession>;
      if (!parsed.cookie?.trim()) throw new Error("Cookie is empty.");
      base = {
        cookie: parsed.cookie.trim(),
        visitorData: parsed.visitorData ?? null,
        dataSyncId: parsed.dataSyncId ?? null,
        source: parsed.source === "webview" ? "webview" : "cookie",
        profile: parsed.profile ?? null,
      };
    } catch (err) {
      console.log("[YouTube Auth] Could not restore session.", err);
      await AsyncStorage.removeItem(STORAGE_KEY).catch(() => {});
      set({ session: null });
      return;
    }

    const session = await refreshWebViewCookie(base);
    try {
      await setYoutubeSession(
        session.cookie,
        session.visitorData,
        session.dataSyncId,
      );
    } catch (err) {
      console.log("[YouTube Auth] Stored session rejected.", err);
      await discardSession(base.profile?.avatarPath);
      set({ session: null });
      return;
    }
    set({ session });
    if (session.cookie !== base.cookie) {
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(session)).catch(
        () => {},
      );
    }
    // Validate/refresh the profile in the background; an expired cookie is
    // cleared the same way Echo Music forgets an invalid account.
    void get().validateSession(true);
  },
  setSession: async (input) => {
    const trimmed = input.cookie.trim();
    if (!trimmed) throw new Error("Cookie is empty.");
    const base: YoutubeSession = {
      cookie: trimmed,
      visitorData: input.visitorData?.trim() || null,
      dataSyncId: input.dataSyncId?.trim() || null,
      source: input.source ?? "cookie",
      profile: null,
    };
    await setYoutubeSession(base.cookie, base.visitorData, base.dataSyncId);
    const { profile, expired } = await fetchAccountState(null);
    if (expired) {
      await discardSession(null);
      throw new Error("YouTube Music session expired.");
    }
    const next = { ...base, profile };
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    set({ session: next });
    lastValidationAt = Date.now();
    return profile;
  },
  validateSession: async (force = false) => {
    const current = get().session;
    if (!current) return;
    const now = Date.now();
    if (!force && now - lastValidationAt < VALIDATION_INTERVAL_MS) return;
    lastValidationAt = now;

    let session = current;
    try {
      const refreshed = await refreshWebViewCookie(current);
      if (refreshed.cookie !== current.cookie) {
        await setYoutubeSession(
          refreshed.cookie,
          refreshed.visitorData,
          refreshed.dataSyncId,
        );
        session = refreshed;
        if (get().session?.cookie === current.cookie) set({ session });
        await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(session)).catch(
          () => {},
        );
      }
    } catch (err) {
      console.log("[YouTube Auth] Could not refresh WebView cookie.", err);
    }

    const { profile, expired } = await fetchAccountState(session.profile);
    if (get().session?.cookie !== session.cookie) return;
    if (expired) {
      await discardSession(session.profile?.avatarPath, true);
      set({ session: null });
      return;
    }
    if (profile) {
      const next = { ...session, profile };
      set({ session: next });
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(
        () => {},
      );
    }
  },
  clear: async () => {
    const current = get().session;
    await discardSession(current?.profile?.avatarPath);
    set({ session: null });
    lastValidationAt = 0;
  },
}));

export function useYoutubeSession() {
  return useStore(youtubeAuthStore, (s) => s.session);
}
