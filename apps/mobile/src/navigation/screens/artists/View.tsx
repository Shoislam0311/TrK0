// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { useNavigation } from "@react-navigation/native";
import { useTranslation } from "react-i18next";

import { useLibraryGroups } from "~/data/online/library";

import { NScrollListLayout } from "~/navigation/layouts/NScrollLayout";
import { ContentPlaceholder } from "~/navigation/components/Placeholder";
import { SearchResult } from "~/modules/search/components/SearchResult";

export default function Artists() {
  const { t } = useTranslation();
  const navigation = useNavigation();
  const { isPending, data } = useLibraryGroups("artist", "all");

  return (
    <NScrollListLayout
      titleKey="term.artists"
      data={data}
      keyExtractor={(item) => item.name}
      renderItem={({ item }) => (
        <SearchResult
          type="artist"
          title={item.name}
          description={t("plural.track", { count: item.trackCount })}
          imageSource={item.artwork}
          className="mb-2"
          onPress={() =>
            navigation.navigate("OnlineGroup", {
              kind: "artist",
              value: item.name,
            })
          }
        />
      )}
      ListEmptyComponent={
        <ContentPlaceholder
          isPending={isPending}
          errMsgKey="feat.online.emptyLibrary"
        />
      }
      contentContainerClassName="px-4 pb-safe-offset-4"
    />
  );
}
