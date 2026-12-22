// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { useNavigation } from "@react-navigation/native";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { Icon } from "~/resources/icons";
import type { SupportedIconName } from "~/resources/icons";

import { ScrollView } from "~/components/Base/ScrollView";
import { FilledIconButton } from "~/components/Form/Button/Icon";
import { TStyledText } from "~/components/Typography/StyledText";
import { SearchResult } from "~/modules/search/components/SearchResult";

const BrowseSections = [
  { browseId: "FEmusic_explore", title: "Explore", icon: "search" },
  { browseId: "FEmusic_charts", title: "Charts", icon: "bar-chart-4-bars" },
  {
    browseId: "FEmusic_moods_and_genres",
    title: "Moods & Genres",
    icon: "grid-view",
  },
  { browseId: "FEmusic_podcasts", title: "Podcasts", icon: "queue-music" },
] as const;

function LeadingIcon(props: { name: SupportedIconName }) {
  return (
    <View className="size-12 items-center justify-center rounded-xs bg-surfaceContainerHigh">
      <Icon name={props.name} size={24} />
    </View>
  );
}

export default function OnlineDiscover() {
  const { t } = useTranslation();
  const navigation = useNavigation();

  return (
    <View className="shrink grow gap-2">
      <View className="flex-row items-center justify-between px-4 pt-safe">
        <TStyledText textKey="feat.online.discover" bold className="text-base" />
        <FilledIconButton
          icon="search"
          accessibilityLabel={t("feat.online.search")}
          onPress={() => navigation.navigate("OnlineSearch")}
        />
      </View>
      <ScrollView contentContainerClassName="grow gap-2 p-4 pb-safe-offset-4">
        {BrowseSections.map((section) => (
          <SearchResult
            key={section.browseId}
            type="playlist"
            title={section.title}
            Leading={<LeadingIcon name={section.icon} />}
            className="mb-2"
            onPress={() =>
              navigation.navigate("OnlineCollection", { id: section.browseId })
            }
          />
        ))}
        <SearchResult
          type="playlist"
          title="Import from Spotify"
          description="Paste a track list to match it in TrK0"
          Leading={<LeadingIcon name="document-search" />}
          className="mb-2"
          onPress={() => navigation.navigate("SpotifyImport")}
        />
      </ScrollView>
    </View>
  );
}
