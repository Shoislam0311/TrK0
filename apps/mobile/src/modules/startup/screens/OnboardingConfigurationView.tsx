// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { useState } from "react";
import { View } from "react-native";
import { Image as ExpoImage } from "expo-image";
import { useTranslation } from "react-i18next";
import Animated, { FadeIn } from "react-native-reanimated";

import { clearWebViewCookies } from "@trk0/core";
import { preferenceStore, usePreferenceStore } from "~/stores/Preference/store";
import { PreferenceTogglers } from "~/stores/Preference/actions";

import { Icon } from "~/resources/icons";
import { useYoutubeSession } from "~/modules/online/youtubeAuth";
import { YoutubeLoginWebView } from "~/modules/online/components/YoutubeLoginWebView";

import { ListLayout } from "~/navigation/layouts/ListLayout";

import { Button, ExtendedTButton } from "~/components/Form/Button";
import { Switch } from "~/components/Form/Switch";
import { SegmentedList } from "~/components/List/Segmented";
import { AccentText } from "~/components/Typography/AccentText";
import { Em, StyledText, TEm } from "~/components/Typography/StyledText";

/** Welcome/splash screen with the YouTube Music sign-in prompt. */
export function OnboardingConfiguration() {
  const { t } = useTranslation();
  const session = useYoutubeSession();
  const [showLogin, setShowLogin] = useState(false);

  const openLogin = async () => {
    await clearWebViewCookies().catch(() => {});
    setShowLogin(true);
  };

  if (showLogin) {
    return (
      <YoutubeLoginWebView overlay onClose={() => setShowLogin(false)} />
    );
  }

  return (
    <Animated.View entering={FadeIn} className="flex-1">
      <ListLayout contentContainerClassName="pt-safe-offset-8 pb-safe-offset-4">
        <View className="items-center gap-2 pt-2">
          <View className="bg-primary h-20 w-20 items-center justify-center rounded-full">
            <Icon name="glyph-music" size={40} color="onPrimary" />
          </View>
          <AccentText className="text-2xl">TrK0</AccentText>
          <StyledText dim className="text-center text-xs">
            A quiet, serverless player for Android and iOS.
          </StyledText>
        </View>

        <View className="bg-surfaceContainerLow gap-3 rounded-2xl p-4">
          <Em>Sign in to YouTube Music for full playback</Em>
          <StyledText dim className="text-xs">
            Play most songs through YouTube Music, get YouTube Music radio
            recommendations and timed lyrics. Your profile photo is imported
            on this device and your cookie stays on this device until you sign
            out.
          </StyledText>
          {session ? (
            <View className="bg-surfaceContainerLowest flex-row items-center gap-3 rounded-xl p-3">
              {session.profile?.avatarPath ? (
                <ExpoImage
                  source={{ uri: session.profile.avatarPath }}
                  style={{ width: 44, height: 44, borderRadius: 22 }}
                  contentFit="cover"
                />
              ) : (
                <View className="bg-secondary h-11 w-11 items-center justify-center rounded-full">
                  <Icon name="glyph-music" size={22} color="onSecondary" />
                </View>
              )}
              <View className="shrink grow gap-0.5">
                <StyledText className="text-sm font-medium">
                  {session.profile?.name ?? "Signed in to YouTube Music"}
                </StyledText>
                <StyledText dim className="text-xs">
                  {session.profile?.handle ??
                    "Profile photo saved on this device."}
                </StyledText>
              </View>
            </View>
          ) : (
            <>
              <Button
                onPress={() => void openLogin()}
                className="bg-primary rounded-full"
              >
                <StyledText className="text-onPrimary text-center text-sm">
                  Sign in to YouTube Music
                </StyledText>
              </Button>
              <StyledText dim className="text-center text-[11px]">
                You can continue without signing in; JioSaavn, Audius and
                SoundCloud still work.
              </StyledText>
            </>
          )}
        </View>

        <AccentText>
          {t("feat.onboarding.extra.configureSettings")}
        </AccentText>

        <TEm textKey="feat.appUpdate.title" className="-mb-4" />
        <AppUpdateConfigurations />

        <ExtendedTButton
          textKey="feat.onboarding.extra.continue"
          onPress={() =>
            preferenceStore.setState({ completedOnboarding: true })
          }
          className="mt-auto rounded-full"
          theme="secondary"
        />
      </ListLayout>
    </Animated.View>
  );
}

function AppUpdateConfigurations() {
  const checkForUpdates = usePreferenceStore((s) => s.checkForUpdates);
  const showRCNotification = usePreferenceStore((s) => s.rcNotification);

  return (
    <SegmentedList>
      <SegmentedList.Item
        labelText="feat.appUpdate.extra.checkUpdates"
        onPress={PreferenceTogglers.toggleKey("checkForUpdates")}
        Trailing={<Switch enabled={checkForUpdates} />}
      />
      <SegmentedList.Item
        labelText="feat.appUpdate.extra.rcNotification"
        onPress={PreferenceTogglers.toggleKey("rcNotification")}
        disabled={!checkForUpdates}
        Trailing={<Switch enabled={showRCNotification} />}
      />
    </SegmentedList>
  );
}
