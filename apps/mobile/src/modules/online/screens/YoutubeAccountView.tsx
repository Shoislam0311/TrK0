// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { useRef, useState } from "react";
import { View } from "react-native";
import { toast } from "@missingcore/ui/toast";
import { WebView as RawWebView } from "react-native-webview";

import { clearWebViewCookies, getWebViewCookies } from "@trk0/core";

import { ListLayout } from "~/navigation/layouts/ListLayout";
import { youtubeAuthStore, useYoutubeSession } from "../youtubeAuth";

import { Button } from "~/components/Form/Button";
import { TextInput } from "~/components/Form/Input";
import { SegmentedList } from "~/components/List/Segmented";
import { Em, StyledText } from "~/components/Typography/StyledText";

import { clearAllQueries } from "~/lib/react-query";

const LOGIN_URL =
  "https://accounts.google.com/ServiceLogin?continue=https%3A%2F%2Fmusic.youtube.com";
const COOKIE_URL = "https://music.youtube.com";
// Strip the embedded-WebView signature so Google's login/2FA flows run.
const LOGIN_USER_AGENT =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
// Reads the page bootstrap so signed-in playback can send the account-bound
// visitor id (VISIONOS/ANDROID_VR require it even without cookies).
const READ_YT_CFG_JS = `
(function () {
  try {
    var cfg = (window.yt && window.yt.config_) || {};
    window.ReactNativeWebView.postMessage(JSON.stringify({
      type: "ytcfg",
      visitorData: cfg.VISITOR_DATA || null,
      dataSyncId: cfg.DATASYNC_ID || null
    }));
  } catch (e) {}
})();
true;
`;

// The published WebView typings resolve to `never` props under TypeScript 6.
const WebView = RawWebView as unknown as React.ComponentType<
  Record<string, unknown>
>;

function hasAuthToken(cookie: string | null | undefined) {
  return (
    !!cookie &&
    /(?:^|;\s*)(?:SAPISID|__Secure-3PAPISID|__Secure-1PAPISID)=[^;\s]+/.test(
      cookie,
    )
  );
}

/** Sign in to YouTube Music for full playback and timed lyrics. */
export default function YoutubeAccount() {
  const session = useYoutubeSession();
  const [showLogin, setShowLogin] = useState(false);
  const [pastedCookie, setPastedCookie] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const visitorRef = useRef<string | null>(null);
  const dataSyncRef = useRef<string | null>(null);
  const completingRef = useRef(false);

  const finishLogin = async (url: string) => {
    if (completingRef.current) return;
    if (!url.includes("youtube.com")) return;
    const cookie = await getWebViewCookies(COOKIE_URL).catch(() => null);
    if (!hasAuthToken(cookie)) return;
    completingRef.current = true;
    try {
      await youtubeAuthStore.getState().setSession({
        cookie: cookie!,
        visitorData: visitorRef.current,
        dataSyncId: dataSyncRef.current,
      });
      clearAllQueries();
      toast.t("feat.online.youtubeSignedIn");
      setShowLogin(false);
    } catch (err) {
      console.log("[YouTube Auth] Could not save session.", err);
      toast.tError("feat.online.youtubeSignInFailed");
    } finally {
      completingRef.current = false;
    }
  };

  const openLogin = async () => {
    visitorRef.current = null;
    dataSyncRef.current = null;
    completingRef.current = false;
    await clearWebViewCookies().catch(() => {});
    setShowLogin(true);
  };

  const savePastedCookie = async () => {
    const cookie = pastedCookie.trim();
    if (!hasAuthToken(cookie)) {
      toast.tError("feat.online.youtubeCookieInvalid");
      return;
    }
    setIsSaving(true);
    try {
      await youtubeAuthStore.getState().setSession({
        cookie,
        visitorData: null,
        dataSyncId: null,
      });
      clearAllQueries();
      setPastedCookie("");
      toast.t("feat.online.youtubeSignedIn");
    } catch (err) {
      console.log("[YouTube Auth] Could not save pasted cookie.", err);
      toast.tError("feat.online.youtubeSignInFailed");
    }
    setIsSaving(false);
  };

  const signOut = async () => {
    await youtubeAuthStore.getState().clear();
    await clearWebViewCookies().catch(() => {});
    clearAllQueries();
    toast.t("feat.online.youtubeSignedOut");
  };

  if (showLogin) {
    return (
      <View className="shrink grow">
        <WebView
          source={{ uri: LOGIN_URL }}
          userAgent={LOGIN_USER_AGENT}
          sharedCookiesEnabled
          thirdPartyCookiesEnabled
          javaScriptEnabled
          domStorageEnabled
          setSupportMultipleWindows={false}
          injectedJavaScript={READ_YT_CFG_JS}
          onMessage={(event: { nativeEvent: { data: string } }) => {
            try {
              const message = JSON.parse(event.nativeEvent.data) as {
                type?: string;
                visitorData?: string | null;
                dataSyncId?: string | null;
              };
              if (message.type !== "ytcfg") return;
              if (message.visitorData) visitorRef.current = message.visitorData;
              if (message.dataSyncId)
                dataSyncRef.current = message.dataSyncId.split("||")[0]!;
            } catch {}
          }}
          onLoadEnd={() => {
            void finishLogin(COOKIE_URL);
          }}
          onNavigationStateChange={(navState: { url: string }) => {
            void finishLogin(navState.url);
          }}
        />
      </View>
    );
  }

  return (
    <ListLayout>
      <SegmentedList>
        <SegmentedList.Item
          labelText={
            session ? "Signed in to YouTube Music" : "YouTube Music account"
          }
          supportingText={
            session
              ? "YouTube playback and lyrics are enabled for this account."
              : "Sign in to play the full YouTube Music library and timed lyrics. Anonymous streaming still works from JioSaavn, Audius and SoundCloud."
          }
        />
      </SegmentedList>

      {session ? (
        <Button
          onPress={() => void signOut()}
          className="bg-secondary rounded-full"
        >
          <StyledText className="text-onSecondary">Sign out</StyledText>
        </Button>
      ) : (
        <>
          <Button
            onPress={() => void openLogin()}
            className="bg-primary rounded-full"
          >
            <StyledText className="text-onPrimary">
              Sign in with Google
            </StyledText>
          </Button>
          <View className="bg-surfaceContainerLowest gap-2 rounded-md p-4">
            <Em>Or paste the cookie header</Em>
            <StyledText dim className="text-xs">
              Open music.youtube.com in a browser while signed in, copy the full
              `cookie` request header from developer tools, and paste it here.
            </StyledText>
            <TextInput
              value={pastedCookie}
              onChangeText={setPastedCookie}
              placeholder="SID=...; SAPISID=...; __Secure-3PAPISID=..."
              autoCapitalize="none"
              autoCorrect={false}
              multiline
              className="min-h-24 py-2"
            />
            <Button
              onPress={() => void savePastedCookie()}
              disabled={isSaving || !pastedCookie.trim()}
              className="bg-secondary rounded-full"
            >
              <StyledText className="text-onSecondary">
                {isSaving ? "Saving…" : "Save cookie"}
              </StyledText>
            </Button>
          </View>
        </>
      )}

      <SegmentedList.Item
        labelText="How audio resolves"
        supportingText="When signed in, YouTube Music is tried first, then JioSaavn, Audius and SoundCloud as fallbacks. The session cookie is stored unencrypted on this device, like the scrobbling tokens."
      />
    </ListLayout>
  );
}
