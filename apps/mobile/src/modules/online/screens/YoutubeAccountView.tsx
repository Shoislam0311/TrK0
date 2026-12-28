// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { useState } from "react";
import { View } from "react-native";
import { toast } from "@missingcore/ui/toast";
import { Image as ExpoImage } from "expo-image";

import { clearWebViewCookies } from "@trk0/core";

import { Icon } from "~/resources/icons";
import {
  youtubeAuthStore,
  useYoutubeSession,
  hasYoutubeAuthToken,
} from "../youtubeAuth";
import { YoutubeLoginWebView } from "../components/YoutubeLoginWebView";

import { ListLayout } from "~/navigation/layouts/ListLayout";

import { clearAllQueries } from "~/lib/react-query";
import { Button } from "~/components/Form/Button";
import { TextInput } from "~/components/Form/Input";
import { SegmentedList } from "~/components/List/Segmented";
import { Em, StyledText } from "~/components/Typography/StyledText";

/** Sign in to YouTube Music for full playback, radio and timed lyrics. */
export default function YoutubeAccount() {
  const session = useYoutubeSession();
  const [showLogin, setShowLogin] = useState(false);
  const [pastedCookie, setPastedCookie] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  const openLogin = async () => {
    await clearWebViewCookies().catch(() => {});
    setShowLogin(true);
  };

  const savePastedCookie = async () => {
    const cookie = pastedCookie.trim();
    if (!hasYoutubeAuthToken(cookie)) {
      toast.tError("feat.online.youtubeCookieInvalid");
      return;
    }
    setIsSaving(true);
    try {
      await youtubeAuthStore.getState().setSession({
        cookie,
        visitorData: null,
        dataSyncId: null,
        source: "cookie",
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
      <YoutubeLoginWebView
        onClose={() => setShowLogin(false)}
        overlay={false}
      />
    );
  }

  return (
    <ListLayout>
      {session ? (
        <SegmentedList>
          <SegmentedList.CustomItem className="flex-row items-center gap-4 p-4">
            {session.profile?.avatarPath ? (
              <ExpoImage
                source={{ uri: session.profile.avatarPath }}
                style={{ width: 56, height: 56, borderRadius: 28 }}
                contentFit="cover"
              />
            ) : (
              <View className="bg-secondary h-14 w-14 items-center justify-center rounded-full">
                <Icon name="glyph-music" size={28} color="onSecondary" />
              </View>
            )}
            <View className="shrink grow gap-0.5">
              <StyledText className="text-base font-medium">
                {session.profile?.name ?? "Signed in to YouTube Music"}
              </StyledText>
              {session.profile?.handle ? (
                <StyledText dim className="text-xs">
                  {session.profile.handle}
                </StyledText>
              ) : null}
              <StyledText dim className="text-xs">
                YouTube Music playback, radio recommendations and lyrics are
                enabled. Your profile photo is stored on this device.
              </StyledText>
            </View>
          </SegmentedList.CustomItem>
        </SegmentedList>
      ) : (
        <SegmentedList>
          <SegmentedList.Item
            labelText="YouTube Music account"
            supportingText="Sign in to play the full YouTube Music library, get YouTube Music radio recommendations, timed lyrics and your profile photo on-device. Anonymous playback still uses JioSaavn, Audius and SoundCloud."
          />
        </SegmentedList>
      )}

      {session ? (
        <Button
          onPress={() => void signOut()}
          className="bg-secondary rounded-full"
        >
          <StyledText className="text-onSecondary text-center">
            Sign out
          </StyledText>
        </Button>
      ) : (
        <>
          <Button
            onPress={() => void openLogin()}
            className="bg-primary rounded-full"
          >
            <StyledText className="text-onPrimary text-center">
              Sign in with Google
            </StyledText>
          </Button>
          <View className="bg-surfaceContainerLowest gap-2 rounded-md p-4">
            <Em>Or paste the cookie header</Em>
            <StyledText dim className="text-xs">
              Open music.youtube.com in a browser while signed in, copy the full
              `cookie` request header from developer tools, and paste it here.
              Your name and profile photo are then imported on-device.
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
              <StyledText className="text-onSecondary text-center">
                {isSaving ? "Saving…" : "Save cookie"}
              </StyledText>
            </Button>
          </View>
        </>
      )}

      <SegmentedList.Item
        labelText="How audio resolves"
        supportingText="When signed in, YouTube Music is tried first when its source is enabled, then JioSaavn, Audius and SoundCloud as fallbacks. The session cookie is stored unencrypted on this device until you sign out. Sign out also deletes the saved profile photo."
      />
    </ListLayout>
  );
}
