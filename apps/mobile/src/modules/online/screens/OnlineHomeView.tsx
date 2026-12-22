// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { useNavigation } from "@react-navigation/native";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { useOnlineHome } from "~/data/online/queries";
import { playOnlineTrack } from "../actions";

import { ContentPlaceholder } from "~/navigation/components/Placeholder";

import { ScrollView } from "~/components/Base/ScrollView";
import { Ripple } from "~/components/Base/Pressable";
import { FilledIconButton } from "~/components/Form/Button/Icon";
import { Em, TEm, StyledText } from "~/components/Typography/StyledText";
import { MediaImage } from "~/modules/media/components/MediaImage";

export default function OnlineHome() {
  const { t } = useTranslation();
  const navigation = useNavigation();
  const { isPending, error, data } = useOnlineHome();

  return (
    <View className="shrink grow gap-2">
      <View className="flex-row items-center justify-between px-4 pt-safe">
        <TEm textKey="feat.online.homeTitle" className="text-base" />
        <FilledIconButton
          icon="search"
          accessibilityLabel={t("feat.online.search")}
          onPress={() => navigation.navigate("OnlineSearch")}
        />
      </View>
      <ScrollView contentContainerClassName="grow gap-6 p-4 pb-safe-offset-4">
        {isPending || error ? (
          <ContentPlaceholder
            isPending={isPending}
            errMsg={error ? t("err.msg.noOnline") : undefined}
          />
        ) : data.sections.length === 0 ? (
          <ContentPlaceholder errMsgKey="err.msg.noResults" />
        ) : (
          data.sections.map((section) => (
            <View key={section.title} className="gap-2">
              <Em>{section.title}</Em>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerClassName="gap-3"
              >
                {section.items.map((item) => (
                  <Ripple
                    key={`${item.kind}-${item.id}`}
                    className="w-32 items-start gap-1 bg-transparent p-0"
                    onPress={() => {
                      if (item.kind === "track") {
                        void playOnlineTrack({
                          id: item.id,
                          title: item.title,
                          artist: item.subtitle,
                          album: null,
                          durationMs: null,
                          thumbnailUrl: item.thumbnailUrl,
                          artistId: null,
                          albumId: null,
                        });
                      } else if (item.browseId) {
                        navigation.navigate("OnlineCollection", {
                          id: item.browseId,
                        });
                      }
                    }}
                  >
                    <MediaImage
                      type="playlist"
                      size={128}
                      source={item.thumbnailUrl}
                      className="rounded-md"
                    />
                    <StyledText numberOfLines={1} className="text-sm">
                      {item.title}
                    </StyledText>
                    <StyledText numberOfLines={1} dim className="text-xs">
                      {item.subtitle}
                    </StyledText>
                  </Ripple>
                ))}
              </ScrollView>
            </View>
          ))
        )}
      </ScrollView>
    </View>
  );
}
