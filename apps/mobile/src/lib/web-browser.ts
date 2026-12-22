// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { Linking } from "react-native";

import { APP_VERSION } from "~/constants/Config";

//#region Constants
const GITHUB = "https://github.com/Shoislam0311/TrK0";

export const Links = {
  GitHub: GITHUB,
  CurrentRelease: `${GITHUB}/releases/tag/${APP_VERSION}`,
  SpecificRelease: (version: string) => `${GITHUB}/releases/tag/${version}`,
  Issues: `${GITHUB}/issues`,
  License: `${GITHUB}/blob/main/LICENSE`,
  PrivacyPolicy: `${GITHUB}/blob/main/docs/PRIVACY.md`,
  AndroidAuto: `${GITHUB}/blob/main/docs/android-auto.md`,
  LyricsProviders: `${GITHUB}/blob/main/docs/lyrics.md#-experimental-lyrics-providers`,
};
//#endregion

/** Opens link in device's default browser. */
export async function openLink(url: string) {
  return Linking.openURL(url);
}
