// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { useQuery } from "@tanstack/react-query";

import { usePreferenceStore } from "~/stores/Preference/store";

import { APP_VERSION } from "~/constants/Config";

type UpdateResult =
  | { hasNewUpdate: false; release: null }
  | { hasNewUpdate: true; release: { releaseNotes: string; version: string } };

/** Determines if we have a new update. */
export function useHasNewUpdate(): UpdateResult {
  const { isPending, error, data } = useLatestRelease();
  const rcNotification = usePreferenceStore((s) => s.rcNotification);

  if (isPending || !!error) return { hasNewUpdate: false, release: null };

  let usedRelease = data.latestStable;
  if (APP_VERSION.includes("-rc") || rcNotification) {
    usedRelease = data.latestRelease;
  }

  // Note: We can technically display an older release note if we updated
  // to the latest version before the GitHub release notes are published.
  const { releaseNotes, version } = usedRelease;
  if (!releaseNotes || version === APP_VERSION) {
    return { hasNewUpdate: false, release: null };
  } else {
    return { hasNewUpdate: true, release: { releaseNotes, version } };
  }
}

//#region Data Query
async function getLatestRelease() {
  return {
    latestStable: await fetch(`${RELEASE_NOTES_LINK}/latest`)
      .then((res) => res.json())
      .then((data) => formatGitHubRelease(data)),
    latestRelease: await fetch(`${RELEASE_NOTES_LINK}?per_page=1`)
      .then((res) => res.json())
      .then(([data]) => formatGitHubRelease(data)),
  };
}

const queryKey = ["settings", "release-notes"];

function useLatestRelease() {
  const checkForUpdates = usePreferenceStore((s) => s.checkForUpdates);
  return useQuery({
    queryKey,
    queryFn: getLatestRelease,
    enabled: checkForUpdates,
    gcTime: Infinity,
  });
}
//#endregion

//#region Internal Utils
const RELEASE_NOTES_LINK =
  "https://api.github.com/repos/Shoislam0311/TrK0/releases";

type ReleaseNotes = { version: string; releaseNotes: string | undefined };

const CommentBodyRegex = /<!--([\s\S]*?)(?:-->)/g;

type GitHubReleaseSchema = { tag_name: string; body: string | null };

/** Formats the data returned from the GitHub API. */
function formatGitHubRelease({
  tag_name,
  body,
}: GitHubReleaseSchema): ReleaseNotes {
  if (!body) return { version: tag_name, releaseNotes: undefined };

  return {
    version: tag_name,
    releaseNotes: body.replace(CommentBodyRegex, ""),
  };
}
//#endregion
