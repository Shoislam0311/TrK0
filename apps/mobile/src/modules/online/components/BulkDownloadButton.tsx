// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import type { ParseKeys } from "i18next";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "@missingcore/ui/toast";

import { downloadOnlineTracks } from "~/data/online/downloads";

import { Icon } from "~/resources/icons";
import { ExtendedTButton } from "~/components/Form/Button";

export function useBulkDownload() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [isDownloading, setIsDownloading] = useState(false);

  const download = async (trackIds: string[]) => {
    if (trackIds.length === 0 || isDownloading) return;
    setIsDownloading(true);
    toast.t("feat.online.downloading");
    try {
      const result = await downloadOnlineTracks(trackIds);
      if (
        result.failed > 0 &&
        result.downloaded === 0 &&
        result.skipped === 0
      ) {
        toast.tError("feat.online.downloadFailed");
      } else if (result.failed > 0) {
        toast(
          t("feat.online.downloadPartial", {
            downloaded: result.downloaded,
            failed: result.failed,
          }),
        );
      } else if (result.downloaded === 0 && result.skipped > 0) {
        toast.t("feat.online.alreadyDownloaded");
      } else {
        toast(t("feat.online.downloadedCount", { count: result.downloaded }));
      }
      qc.invalidateQueries({ queryKey: ["online", "downloads"] });
      qc.invalidateQueries({ queryKey: ["online", "library"] });
    } catch {
      toast.tError("feat.online.downloadFailed");
    }
    setIsDownloading(false);
  };

  return { download, isDownloading };
}

/** Button that downloads every not-yet-downloaded track in a list. */
export function BulkDownloadButton(props: {
  trackIds: string[];
  textKey?: ParseKeys;
  className?: string;
}) {
  const { download, isDownloading } = useBulkDownload();

  return (
    <ExtendedTButton
      textKey={props.textKey ?? "feat.online.downloadAll"}
      onPress={() => void download(props.trackIds)}
      disabled={props.trackIds.length === 0 || isDownloading}
      Leading={<Icon name="mobile-arrow-down" />}
      theme="secondary"
      className={props.className}
    />
  );
}
