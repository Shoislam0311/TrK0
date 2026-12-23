// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { useNavigation } from "@react-navigation/native";
import type { ParseKeys } from "i18next";
import { View } from "react-native";

import type { SupportedIconName } from "~/resources/icons";
import { Icon } from "~/resources/icons";

import { cn } from "~/lib/style";
import { Button } from "~/components/Form/Button";
import { TStyledText } from "~/components/Typography/StyledText";

type Props = {
  onRetry?: () => void;
  className?: string;
  /** Defaults to `link-off`. */
  icon?: SupportedIconName;
  titleKey?: ParseKeys;
  messageKey?: ParseKeys;
};

/** Centered offline / unreachable state with a retry action. */
export function OfflineScreen({
  onRetry,
  className,
  icon = "link-off",
  titleKey = "feat.online.offlineTitle",
  messageKey = "feat.online.offlineMessage",
}: Props) {
  const navigation = useNavigation();

  return (
    <View
      className={cn(
        "w-full shrink grow items-center justify-center gap-4 p-6",
        className,
      )}
    >
      <Icon name={icon} size={64} color="primary" />
      <View className="gap-1">
        <TStyledText textKey={titleKey} bold className="text-center text-lg" />
        <TStyledText textKey={messageKey} dim className="text-center text-sm" />
      </View>
      <View className="w-full max-w-xs gap-2">
        {onRetry ? (
          <Button className="rounded-sm py-3" onPress={onRetry}>
            <TStyledText
              textKey="feat.online.retry"
              bold
              className="text-center text-sm"
            />
          </Button>
        ) : null}
        <Button
          className="rounded-sm py-3"
          onPress={() => navigation.navigate("Downloads")}
        >
          <TStyledText
            textKey="feat.online.goToDownloads"
            bold
            className="text-center text-sm"
          />
        </Button>
      </View>
    </View>
  );
}
