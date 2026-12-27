// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import type { StaticScreenProps } from "@react-navigation/native";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { useGroupTracks } from "~/data/online/library";
import { playLibraryTracks } from "../libraryPlayback";
import { useBulkDownload } from "../components/BulkDownloadButton";

import { FlatList } from "~/components/Base/List";
import { FilledIconButton } from "~/components/Form/Button/Icon";
import { StyledText } from "~/components/Typography/StyledText";
import { useBottomActionsOffset } from "~/navigation/components/BottomActions/useBottomActions";
import { ContentPlaceholder } from "~/navigation/components/Placeholder";
import { SearchResult } from "~/modules/search/components/SearchResult";

type Props = StaticScreenProps<{
  kind: "artist" | "genre";
  value: string;
  downloadedOnly?: boolean;
}>;

export default function OnlineGroup({
  route: {
    params: { kind, value, downloadedOnly },
  },
}: Props) {
  const { t } = useTranslation();
  const bottomOffset = useBottomActionsOffset();
  const { isPending, data } = useGroupTracks(kind, value, downloadedOnly);
  const { download, isDownloading } = useBulkDownload();

  return (
    <View className="shrink grow gap-2 p-4">
      <View className="flex-row items-center justify-between gap-2">
        <View className="shrink grow gap-1">
          <StyledText bold className="text-lg">
            {value}
          </StyledText>
          <StyledText dim className="text-xs">
            {t("plural.track", { count: data?.length ?? 0 })}
          </StyledText>
        </View>
        <FilledIconButton
          icon="mobile-arrow-down"
          accessibilityLabel={t("feat.online.downloadAll")}
          onPress={() => void download((data ?? []).map((track) => track.id))}
          disabled={isDownloading || !data?.length}
        />
      </View>
      <FlatList
        data={data}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <SearchResult
            type="track"
            title={item.name}
            description={[item.onlineArtist, item.onlineAlbum]
              .filter(Boolean)
              .join(" • ")}
            imageSource={item.altArtwork}
            className="mb-2"
            onPress={() =>
              playLibraryTracks(
                `online:group:${kind}:${value}`,
                value,
                data ?? [],
                item.id,
              )
            }
          />
        )}
        ListEmptyComponent={
          <ContentPlaceholder
            isPending={isPending}
            errMsgKey="feat.online.emptyGroup"
          />
        }
        contentContainerStyle={{ paddingBottom: bottomOffset }}
      />
    </View>
  );
}
