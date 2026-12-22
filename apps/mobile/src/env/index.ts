// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

/** Indicates whether the app is `__DEV__`. */
export const IS_DEV = __DEV__;

/** Configures if the "Check for Updates" setting is enabled by default. */
export const CHECK_FOR_UPDATES =
  process.env.EXPO_PUBLIC_CHECK_FOR_UPDATES === "true";
