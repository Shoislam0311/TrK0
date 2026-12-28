// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { useRef } from "react";
import { Linking, View } from "react-native";
import { toast } from "@missingcore/ui/toast";
import { WebView as RawWebView } from "react-native-webview";

import { getWebViewCookies } from "@trk0/core";

import { youtubeAuthStore } from "../youtubeAuth";

import { clearAllQueries } from "~/lib/react-query";
import { Button } from "~/components/Form/Button";
import { StyledText } from "~/components/Typography/StyledText";

const LOGIN_URL =
  "https://accounts.google.com/ServiceLogin?continue=https%3A%2F%2Fmusic.youtube.com";
const COOKIE_URL = "https://music.youtube.com";
// Same host allowlist as Echo Music's login WebView: keep Google/YouTube auth
// and asset hosts in-app, send everything else to the system browser.
const ALLOWED_LOGIN_HOSTS =
  /(^|\.)(google|youtube|gstatic|googleusercontent|googleapis|googlevideo)\.[a-z.]+$|^g\.co$/i;

function isAllowedLoginHost(host: string) {
  return host.length > 0 && ALLOWED_LOGIN_HOSTS.test(host);
}

function handleLoginRequest(url: string) {
  if (!url || url.startsWith("about:") || url.startsWith("data:")) return true;
  // Parse manually instead of `new URL()`: React Native's URL polyfill is
  // partial on some platforms and this runs for every navigation.
  const match = url.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):\/\/([^/?#]+)/);
  if (!match) return false;
  const scheme = match[1]!.toLowerCase();
  const host = match[2]!
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/:\d+$/, "");
  if (scheme === "http" || scheme === "https") {
    if (isAllowedLoginHost(host)) return true;
    void Linking.openURL(url).catch(() => {});
    return false;
  }
  void Linking.openURL(url).catch(() => {});
  return false;
}
// Strip the embedded-WebView signature so Google's login/2FA flows run.
const LOGIN_USER_AGENT =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
// Reads the page bootstrap so signed-in playback can send the account-bound
// visitor id captured on sign-in.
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

export function hasYoutubeAuthToken(cookie: string | null | undefined) {
  return (
    !!cookie &&
    /(?:^|;\s*)(?:SAPISID|__Secure-3PAPISID|__Secure-1PAPISID)=[^;\s]+/.test(
      cookie,
    )
  );
}

type Props = {
  onClose: () => void;
  /** Adds a top back bar when shown outside a navigator header. */
  overlay?: boolean;
};

/** Google sign-in WebView that captures the music.youtube.com cookies. */
export function YoutubeLoginWebView({ onClose, overlay = false }: Props) {
  const visitorRef = useRef<string | null>(null);
  const dataSyncRef = useRef<string | null>(null);
  const completingRef = useRef(false);

  const finishLogin = async (url: string) => {
    if (completingRef.current) return;
    if (!url.includes("youtube.com")) return;
    const cookie = await getWebViewCookies(COOKIE_URL).catch(() => null);
    if (!hasYoutubeAuthToken(cookie)) return;
    completingRef.current = true;
    try {
      await youtubeAuthStore.getState().setSession({
        cookie: cookie!,
        visitorData: visitorRef.current,
        dataSyncId: dataSyncRef.current,
      });
      clearAllQueries();
      toast.t("feat.online.youtubeSignedIn");
      onClose();
    } catch (err) {
      console.log("[YouTube Auth] Could not save session.", err);
      toast.tError("feat.online.youtubeSignInFailed");
    } finally {
      completingRef.current = false;
    }
  };

  const webview = (
    <WebView
      source={{ uri: LOGIN_URL }}
      userAgent={LOGIN_USER_AGENT}
      sharedCookiesEnabled
      thirdPartyCookiesEnabled
      javaScriptEnabled
      domStorageEnabled
      allowFileAccess={false}
      allowFileAccessFromFileURLs={false}
      allowUniversalAccessFromFileURLs={false}
      mixedContentMode="compatibility"
      setSupportMultipleWindows={false}
      injectedJavaScript={READ_YT_CFG_JS}
      onShouldStartLoadWithRequest={(request: { url: string }) =>
        handleLoginRequest(request.url)
      }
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
  );

  if (!overlay) return <View className="shrink grow">{webview}</View>;

  return (
    <View className="bg-surfaceContainerLowest flex-1">
      <View className="flex-row items-center gap-3 px-3 pt-safe-offset-4 pb-2">
        <Button
          onPress={onClose}
          className="bg-secondary rounded-full px-4 py-2"
        >
          <StyledText className="text-onSecondary text-sm">Back</StyledText>
        </Button>
        <StyledText dim className="text-xs">
          Sign in with Google
        </StyledText>
      </View>
      <View className="flex-1">{webview}</View>
    </View>
  );
}
