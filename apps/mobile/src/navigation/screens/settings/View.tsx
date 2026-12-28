// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { useNavigation } from "@react-navigation/native";
import { Image as ExpoImage } from "expo-image";
import { useTranslation } from "react-i18next";

import { Icon } from "~/resources/icons";
import { usePreferenceStore } from "~/stores/Preference/store";
import { PreferenceTogglers } from "~/stores/Preference/actions";
import { useYoutubeSession } from "~/modules/online/youtubeAuth";

import { useHasNewUpdate } from "~/navigation/hooks/useHasNewUpdate";
import { ListLayout } from "~/navigation/layouts/ListLayout";
import { LanguageSheet } from "./sheets/LanguageSheet";

import { APP_VERSION } from "~/constants/Config";
import { Divider } from "~/components/Divider";
import { Switch } from "~/components/Form/Switch";
import { SegmentedList } from "~/components/List/Segmented";
import { useSheetRef } from "~/components/Sheet/useSheetRef";
import { UnifiedBackupSheet } from "~/modules/backup/sheet";

export default function Settings() {
  const { t } = useTranslation();
  const navigation = useNavigation();
  const { hasNewUpdate } = useHasNewUpdate();
  const checkForUpdates = usePreferenceStore((s) => s.checkForUpdates);
  const showRCNotification = usePreferenceStore((s) => s.rcNotification);
  const youtubeSession = useYoutubeSession();
  const youtubeProfile = youtubeSession?.profile ?? null;
  const backupSheetRef = useSheetRef();
  const languageSheetRef = useSheetRef();

  return (
    <>
      <LanguageSheet ref={languageSheetRef} />
      <UnifiedBackupSheet ref={backupSheetRef} />

      <ListLayout>
        {hasNewUpdate && (
          <SegmentedList.Item
            labelText="feat.appUpdate.title"
            supportingText={t("feat.appUpdate.brief")}
            onPress={() => navigation.navigate("AppUpdate")}
            Leading={<Icon name="mobile-arrow-down" color="onSecondary" />}
            className="bg-secondary rounded-full"
            rippleColor="secondaryDim"
            _textColor="onSecondary"
          />
        )}

        <SegmentedList>
          <SegmentedList.Item
            labelText="feat.appearance.title"
            onPress={() => navigation.navigate("AppearanceSettings")}
            Leading={<Icon name="format-paint" />}
          />
          <SegmentedList.Item
            labelText="feat.language.title"
            onPress={() => languageSheetRef.current?.present()}
            Leading={<Icon name="translate" />}
          />
        </SegmentedList>

        <SegmentedList>
          <SegmentedList.Item
            labelText="feat.backup.title"
            onPress={() => backupSheetRef.current?.present()}
            Leading={<Icon name="archive" />}
          />
          <SegmentedList.Item
            labelText="feat.insights.title"
            onPress={() => navigation.navigate("Insights")}
            Leading={<Icon name="bar-chart-4-bars" />}
          />
        </SegmentedList>
        <SegmentedList>
          <SegmentedList.Item
            labelText="feat.audioEffects.title"
            onPress={() => navigation.navigate("AudioEffects", {})}
            Leading={<Icon name="graphic-eq" />}
          />
          <SegmentedList.Item
            labelText="feat.lyrics.title"
            onPress={() => navigation.navigate("LyricsSettings")}
            Leading={<Icon name="lyrics" />}
          />
          <SegmentedList.Item
            labelText="feat.playback.title"
            onPress={() => navigation.navigate("PlaybackSettings")}
            Leading={<Icon name="autoplay" />}
          />
        </SegmentedList>

        <SegmentedList>
          <SegmentedList.Item
            labelText="feat.online.youtubeAccount"
            supportingText={
              youtubeSession
                ? youtubeProfile?.name
                  ? `Signed in as ${youtubeProfile.name}`
                  : t("feat.online.youtubeSignedIn")
                : t("feat.online.youtubeAccountBrief")
            }
            onPress={() => navigation.navigate("YoutubeAccount")}
            Leading={
              youtubeProfile?.avatarPath ? (
                <ExpoImage
                  source={{ uri: youtubeProfile.avatarPath }}
                  style={{ width: 24, height: 24, borderRadius: 12 }}
                  contentFit="cover"
                />
              ) : (
                <Icon name="glyph-music" />
              )
            }
          />
          <SegmentedList.Item
            labelText="feat.online.sources"
            supportingText={t("feat.online.sourcesBrief")}
            onPress={() => navigation.navigate("SourcesSettings")}
            Leading={<Icon name="queue-music" />}
          />
          <SegmentedList.Item
            labelText="feat.online.scrobbling"
            supportingText={t("feat.online.scrobblingBrief")}
            onPress={() => navigation.navigate("ScrobblingSettings")}
            Leading={<Icon name="bar-chart-4-bars" />}
          />
        </SegmentedList>

        <SegmentedList.Item
          labelText="feat.experimental.title"
          onPress={() => navigation.navigate("ExperimentalSettings")}
          Leading={<Icon name="flask-filled" />}
        />

        <SegmentedList>
          <SegmentedList.Item
            labelText="feat.about.title"
            supportingText={t("feat.about.brief")}
            onPress={() => navigation.navigate("About")}
            Leading={<Icon name="info" />}
          />
          <SegmentedList.Item
            labelText="feat.license.title"
            onPress={() => navigation.navigate("Document", { id: "license" })}
          />
          <SegmentedList.Item
            labelText="feat.privacy.title"
            onPress={() => navigation.navigate("Document", { id: "privacy" })}
          />
          <SegmentedList.Item
            labelText="feat.terms.title"
            onPress={() => navigation.navigate("Document", { id: "terms" })}
          />
          <SegmentedList.Item
            labelText="feat.thirdParty.title"
            supportingText={t("feat.thirdParty.brief")}
            onPress={() => navigation.navigate("ThirdParty")}
          />
        </SegmentedList>

        <SegmentedList.CustomItem>
          <SegmentedList.Item
            labelText="feat.appUpdate.extra.version"
            supportingText={APP_VERSION}
            onPress={() =>
              navigation.navigate("Document", { id: "changelog" })
            }
            className="rounded-none"
          />
          <Divider className="mx-4" />
          <SegmentedList.Item
            labelText="feat.appUpdate.extra.checkUpdates"
            onPress={PreferenceTogglers.toggleKey("checkForUpdates")}
            Trailing={<Switch enabled={checkForUpdates} />}
            className="rounded-none"
          />
          <Divider className="mx-4" />
          <SegmentedList.Item
            labelText="feat.appUpdate.extra.rcNotification"
            onPress={PreferenceTogglers.toggleKey("rcNotification")}
            disabled={!checkForUpdates}
            Trailing={<Switch enabled={showRCNotification} />}
            className="rounded-none"
          />
        </SegmentedList.CustomItem>
      </ListLayout>
    </>
  );
}
