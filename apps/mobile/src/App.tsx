// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { useEffect, useMemo, useState } from "react";
import { AppState, View } from "react-native";
import Bootsplash from "react-native-bootsplash";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { usePreferenceStore } from "~/stores/Preference/store";
import { useStartup } from "~/modules/startup/useStartup";
import { youtubeAuthStore } from "~/modules/online/youtubeAuth";

import NavigationContainer from "~/navigation";
import { AppProvider } from "~/navigation/providers/AppProvider";
import { ErrorBoundary } from "~/navigation/components/ErrorBoundary";
import { OnboardingConfiguration } from "~/modules/startup/screens/OnboardingConfigurationView";
import { Loading } from "~/navigation/components/Placeholder";

import "~/modules/i18n"; // Make sure translations are bundled.

export default function App() {
  const { success: completedStartup, error } = useStartup();
  const completedOnboarding = usePreferenceStore((s) => s.completedOnboarding);

  const appReady = completedStartup && completedOnboarding;

  // Re-validate/refresh the YouTube session when returning to the app
  // (throttled inside the store; mirrors Echo Music's live WebView cookies).
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        void youtubeAuthStore.getState().validateSession();
      }
    });
    return () => subscription.remove();
  }, []);

  const OnboardingScreen = useMemo(() => {
    // Prevent flashing in `OnboardingConfiguration` when we're waiting for hydration.
    if (!completedStartup) return Loading;
    return OnboardingConfiguration;
  }, [completedStartup]);

  if (error) {
    return (
      <>
        <View ref={handleAppLifeCycle} />
        <ErrorBoundary error={error} />
      </>
    );
  }

  return (
    <AppProvider>
      <ErrorBoundary>
        <View ref={handleAppLifeCycle} />
        {appReady && <NavigationContainer />}

        <FakeLayoutTransition unmount={appReady}>
          <OnboardingScreen />
        </FakeLayoutTransition>
      </ErrorBoundary>
    </AppProvider>
  );
}

function handleAppLifeCycle() {
  // Encountered issue in Android 12+ where one of the bootsplashes
  // persisted when it shouldn't. Make sure we close at least the bootsplash
  // from `react-native-bootsplash` whenever we render the app (in case its
  // "autohide" behavior doesn't work as expected).
  //  - https://github.com/MissingCore/Music/issues/61
  Bootsplash.hide({ fade: true });
}

//#region Layout Transition
type TransitionState = "idle" | "in-progress" | "finished";

function FakeLayoutTransition(props: {
  children: React.ReactNode;
  unmount?: boolean;
}) {
  const [animState, setAnimState] = useState<TransitionState>("idle");
  const opacity = useSharedValue(1);

  useEffect(() => {
    if (!props.unmount || animState !== "idle") return;
    setAnimState("in-progress");
    opacity.set(
      withDelay(
        500,
        withTiming(0, { duration: 500 }, () => {
          scheduleOnRN(setAnimState, "finished");
        }),
      ),
    );
  }, [props.unmount, animState, opacity]);

  const animatedStyle = useAnimatedStyle(() => ({ opacity: opacity.get() }));

  if (animState === "finished") return null;
  return (
    <Animated.View style={animatedStyle} className="absolute inset-0">
      {props.children}
    </Animated.View>
  );
}
//#endregion
