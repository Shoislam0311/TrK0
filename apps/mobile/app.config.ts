// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import navigationBarPlugin from "@zoontek/react-native-navigation-bar/expo";
import type { ExpoConfig } from "expo/config";
import buildPropertiesPlugin from "expo-build-properties/plugin";
import fontPlugin from "expo-font/plugin";
import imagePickerPlugin from "expo-image-picker/plugin";
import type { WithAndroidWidgetsParams } from "react-native-android-widget";
import bootsplashPlugin from "react-native-bootsplash/expo";

const BUILD_THEME: "light" | "dark" = "light";
const BACKGROUND_COLOR = BUILD_THEME === "light" ? "#F2F2F0" : "#080808";
const ICON_BACKGROUND_COLOR = "#080808";

export default (): ExpoConfig => {
  return {
    name: "TrK0",
    slug: "trk0",
    description:
      "TrK0 — open-source, ad-free music player for Android and iOS.",
    version: "1.3.1",
    platforms: ["android", "ios"],
    githubUrl: "https://github.com/Shoislam0311/TrK0",
    orientation: "portrait",
    primaryColor: "#D71921",
    icon: `./assets/${BUILD_THEME}/icon.png`,
    scheme: ["trk0"],
    backgroundColor: BACKGROUND_COLOR,
    userInterfaceStyle: "automatic",
    assetBundlePatterns: ["**/*"],
    ios: {
      bundleIdentifier: "com.trk0.music",
      supportsTablet: false,
    },
    android: {
      package: "com.trk0.music",
      versionCode: 1301,
      allowBackup: false,
      adaptiveIcon: {
        foregroundImage: `./assets/${BUILD_THEME}/adaptive-icon.png`,
        monochromeImage: `./assets/${BUILD_THEME}/adaptive-icon-monochrome.png`,
        backgroundColor: ICON_BACKGROUND_COLOR,
      },
      blockedPermissions: [
        // Optional permissions that Expo adds.
        "android.permission.VIBRATE",
        // From `expo-image-picker`.
        "android.permission.CAMERA",
      ],
      intentFilters: [
        // Whenever we rebuild the `AndroidManifest.xml` file, we should delete
        // the generated "MAIN" intent filter.
        {
          action: "MAIN",
          category: ["DEFAULT", "LAUNCHER", "APP_MUSIC"],
        },
        // Allows us to "Open With" on music files.
        {
          action: "VIEW",
          category: ["DEFAULT", "BROWSABLE"],
          data: [
            // Recieve intent from `file://` & `content://` URIs.
            { scheme: "content" },
            { scheme: "file" },
            // Normal audio mime types + weird mime types we can "Open With".
            { mimeType: "audio/*" },
            { mimeType: "application/ogg" },
            { mimeType: "application/x-ogg" },
            { mimeType: "application/itunes" },
          ],
        },
      ],
    },
    plugins: [
      buildPropertiesPlugin({
        android: {
          cmakeVersion: "3.31.6",
          enableBundleCompression: true,
          enableMinifyInReleaseBuilds: true,
          enableShrinkResourcesInReleaseBuilds: true,
          packagingOptions: {
            //? This is to fix the following error after adding `cmakeVersion`:
            //?   "2 files found with path 'lib/arm64-v8a/libNitroModules.so' from inputs"
            //?
            //? Ref: https://github.com/mrousavy/react-native-mmkv/issues/979#issuecomment-3705749982
            pickFirst: ["lib/*/libNitroModules.so"],
          },
        },
      }),
      fontPlugin({
        fonts: [
          "assets/fonts/Geist-Regular.otf",
          "assets/fonts/Geist-Medium.otf",
          "assets/fonts/GeistMono-Regular.otf",
          "assets/fonts/GeistMono-Medium.otf",
          "assets/fonts/Ndot-77_JP_Extended.ttf",
          "assets/fonts/NType82-Regular.otf",
          "assets/fonts/NType82-Headline.otf",
        ],
      }),
      imagePickerPlugin({ microphonePermission: false }),
      bootsplashPlugin({
        logo: `./assets/${BUILD_THEME}/splash-icon.png`,
        background: BACKGROUND_COLOR,
        assetsOutput: `./assets/${BUILD_THEME}/bootsplash`,
      }),
      navigationBarPlugin({ android: { enforceNavigationBarContrast: false } }),
      ["react-native-android-widget", widgetPluginConfig],
      [
        "react-native-nano-icons",
        {
          iconSets: [
            {
              inputDir: "./assets/icons/app-icons",
              outputDir: "./src/resources/icons",
            },
            {
              inputDir: "./src/_next/shared/resources/icons",
              outputDir: "./src/_next/shared/resources/icons",
            },
          ],
        },
      ],
    ],
    experiments: {
      reactCompiler: true,
    },
  };
};

//#region Sentry Plugin Configs
//? Sentry is not part of official TrK0 builds. If error reporting is enabled
//? later, configure a TrK0-owned project here instead of upstream's.
//#endregion

//#region Widget Plugin Configs
const widgetPluginConfig: WithAndroidWidgetsParams = {
  widgets: [
    {
      name: "ArtworkPlayer",
      label: "🧪 Artwork Player",
      minWidth: "110dp",
      minHeight: "110dp",
      targetCellWidth: 2,
      targetCellHeight: 2,
      description:
        "[Experimental] Displays track artwork and allows for play/pause.",
      previewImage: "./assets/widget/light/artwork-player.png",
    },
    {
      name: "NowPlaying",
      label: "🧪 Now Playing",
      minWidth: "110dp",
      minHeight: "110dp",
      targetCellWidth: 2,
      targetCellHeight: 2,
      description: "[Experimental] Quick access to your media controls.",
      previewImage: "./assets/widget/light/now-playing.png",
      widgetFeatures: "reconfigurable",
    },
    {
      name: "ResizableNowPlaying",
      label: "🧪 Now Playing",
      minWidth: "250dp",
      minHeight: "110dp",
      targetCellWidth: 4,
      targetCellHeight: 2,
      description: "[Experimental] Quick access to your media controls.",
      previewImage: "./assets/widget/light/resizable-now-playing.png",
      resizeMode: "horizontal",
      widgetFeatures: "reconfigurable",
    },
    {
      name: "SkinnyNowPlaying",
      label: "🧪 Now Playing",
      minWidth: "110dp",
      minHeight: "50dp",
      targetCellWidth: 2,
      targetCellHeight: 1,
      description: "[Experimental] Quick access to your media controls.",
      previewImage: "./assets/widget/light/skinny-now-playing.png",
      resizeMode: "horizontal",
      widgetFeatures: "reconfigurable",
    },
  ],
};
//#endregion
