// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

export type MigrationOption =
  | "hide-home-tab"
  | "hidden-tracks"
  | "multi-artist"
  | "favorites"
  | "onboarding-flow"
  | "clear-image-cache"
  | "waveform-slider"
  | "geist-font"
  | "insane-play-event-time"
  | "populate-added-time"
  | "online-first"
  | "prefer-320"
  | "lyric-providers"
  | "online-tabs"
  | "lyric-providers-v131"
  | "lyric-providers-v132"
  | "lyric-providers-v133"
  | "lyric-providers-v134"
  | "lyric-providers-v135"
  | "flow-autoplay";

/**
 * History of data migrations due to "breaking" changes.
 *
 * TODO: When adding new entries, make sure to:
 *  - Remove the use of the `MigrationOption` in earlier changes. This
 *  helps prevent duplicate logic from being run if the user updates to
 *  the latest version from a very old version.
 *  - Periodically update the migration code to work with the latest
 *  version and have it work with any new changes we added (ie: if we
 *  add a new schema field).
 */
export const MigrationHistory: Record<
  number,
  { version: string; changes: MigrationOption[] }
> = {
  0: { version: "v2.3.0", changes: [] },
  1: { version: "v2.4.0", changes: [] },
  2: { version: "v2.6.0", changes: ["hide-home-tab"] },
  3: {
    version: "v3.0.0-rc.0",
    changes: ["onboarding-flow", "hidden-tracks", "multi-artist", "favorites"],
  },
  4: { version: "v3.4.0-rc.0", changes: ["clear-image-cache"] },
  5: { version: "v3.5.0-rc.0", changes: ["waveform-slider"] },
  6: {
    version: "v3.6.0-rc.0",
    changes: ["geist-font", "insane-play-event-time"],
  },
  7: {
    version: "v3.10.0-rc.0",
    changes: ["populate-added-time"],
  },
  8: {
    version: "v1.1.0",
    changes: ["online-first"],
  },
  9: {
    version: "v1.2.0",
    changes: ["prefer-320", "lyric-providers"],
  },
  10: {
    version: "v1.3.0",
    changes: ["online-tabs"],
  },
  11: {
    version: "v1.3.1",
    changes: ["lyric-providers-v131"],
  },
  12: {
    version: "v1.3.2",
    changes: ["lyric-providers-v132"],
  },
  13: {
    version: "v1.3.3",
    changes: ["lyric-providers-v133", "flow-autoplay"],
  },
  14: {
    version: "v1.3.4",
    changes: ["lyric-providers-v134"],
  },
  15: {
    version: "v1.3.5",
    changes: ["lyric-providers-v135"],
  },
};
