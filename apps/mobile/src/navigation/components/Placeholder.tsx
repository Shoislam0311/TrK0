// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import type { ParseKeys } from "i18next";
import { useEffect } from "react";
import { View } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";

import { cn } from "~/lib/style";
import { StyledText, TStyledText } from "~/components/Typography/StyledText";
import { Icon } from "~/resources/icons";

type ErrorMsgProps = {
  /** Key to error messaeg in translations. */
  errMsgKey?: ParseKeys;
  /** Displays this over the string specified by `errMsgKey`. */
  errMsg?: string;
};

/** Branded loading animation. */
export function Loading() {
  const pulse = useSharedValue(0);

  useEffect(() => {
    pulse.set(
      withRepeat(
        withTiming(1, { duration: 900, easing: Easing.inOut(Easing.quad) }),
        -1,
        true,
      ),
    );
  }, [pulse]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: 0.4 + pulse.value * 0.6,
    transform: [{ scale: 0.85 + pulse.value * 0.15 }],
  }));

  return (
    <View className="w-full flex-row justify-center">
      <Animated.View style={animatedStyle}>
        <Icon name="glyph-music" size={32} color="primary" />
      </Animated.View>
    </View>
  );
}

/** Placeholder to render inside a list. */
export function ContentPlaceholder(
  props: ErrorMsgProps & {
    isPending?: boolean;
    className?: string;
  },
) {
  return (
    <View className={cn("p-4", props.className)}>
      {props.isPending ? (
        <Loading />
      ) : props.errMsg ? (
        <StyledText className="text-center">{props.errMsg}</StyledText>
      ) : (
        <TStyledText
          textKey={props.errMsgKey ?? "err.msg.noContent"}
          className="text-center"
        />
      )}
    </View>
  );
}

/** Placeholder to render while waiting for data from React Query. */
export function PagePlaceholder({
  wrapperClassName,
  ...props
}: ErrorMsgProps & { isPending: boolean; wrapperClassName?: string }) {
  return (
    <View className={cn("w-full flex-1 p-4", wrapperClassName)}>
      <ContentPlaceholder {...props} />
    </View>
  );
}
