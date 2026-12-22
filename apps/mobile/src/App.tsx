// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { useEffect, useMemo, useRef, useState } from "react";
import { View } from "react-native";
import Bootsplash from "react-native-bootsplash";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { preferenceStore, usePreferenceStore } from "~/stores/Preference/store";
import { useStartup } from "~/modules/startup/useStartup";
import { useScanning } from "~/modules/startup/scanning/useScanning";

import NavigationContainer from "~/navigation";
import { AppProvider } from "~/navigation/providers/AppProvider";
import { ErrorBoundary } from "~/navigation/components/ErrorBoundary";
import { OnboardingConfiguration } from "~/modules/startup/screens/OnboardingConfigurationView";
import { ScanningProgress } from "~/modules/startup/screens/ScanningProgressView";

import "~/modules/i18n"; // Make sure translations are bundled.

export default function App() {
  const { success: completedStartup, error } = useStartup();
  const completedOnboarding = usePreferenceStore((s) => s.completedOnboarding);
  const { completed, error: scanningError } = useScanning(
    completedStartup && completedOnboarding,
  );

  // Track whether this user had already onboarded before this session. For
  // existing users, the library scan runs in the background so the app (and
  // the online feed) opens immediately instead of waiting on the scan.
  const wasOnboardedRef = useRef<boolean | null>(null);
  if (completedStartup && wasOnboardedRef.current === null) {
    wasOnboardedRef.current = preferenceStore.getState().completedOnboarding;
  }
  const alreadyOnboarded = wasOnboardedRef.current === true;
  const appReady =
    completedStartup &&
    completedOnboarding &&
    (alreadyOnboarded || completed);

  const OnboardingScreen = useMemo(() => {
    // Prevent flashing in `OnboardingConfiguration` when we're waiting for hydration.
    if (!completedStartup || completedOnboarding) return ScanningProgress;
    return OnboardingConfiguration;
  }, [completedOnboarding, completedStartup]);

  if (error || scanningError) {
    return (
      <>
        <View ref={handleAppLifeCycle} />
        <ErrorBoundary error={error || scanningError} />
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
