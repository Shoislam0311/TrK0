// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { toast } from "@missingcore/ui/toast";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { ExtendedTButton } from "~/components/Form/Button";
import type { PickerOption } from "~/components/Form/SegmentedPicker";
import { SegmentedPicker } from "~/components/Form/SegmentedPicker";
import { DetachedSheet } from "~/components/Sheet";
import type { TrueSheetRef } from "~/components/Sheet/useSheetRef";
import { exportPlaylistAsCSV, exportPlaylistAsM3U } from "~/modules/backup/M3U";

type ExportFormat = "m3u" | "spotify" | "youtube";
const Formats = ["m3u", "spotify", "youtube"] as const;

export function ExportM3USheet(props: { ref: TrueSheetRef; id: string }) {
  const { t } = useTranslation();
  const [formatIdx, setFormatIdx] = useState(0);
  const [pathIdx, setPathIdx] = useState(0);
  const [isExporting, setIsExporting] = useState(false);

  const formatOptions: PickerOption[] = useMemo(
    () => [
      { icon: "file-save", label: t("feat.playlist.extra.m3uExport") },
      { icon: "queue-music", label: t("feat.playlist.extra.spotifyCsv") },
      { icon: "glyph-music", label: t("feat.playlist.extra.youtubeMusicCsv") },
    ],
    [t],
  );

  const pathOptions: PickerOption[] = useMemo(
    () => [
      { icon: "conversion-path", label: t("feat.playlist.extra.absolute") },
      { icon: "graph-1", label: t("feat.playlist.extra.relative") },
    ],
    [t],
  );

  const format: ExportFormat = Formats[formatIdx]!;

  const onExport = async () => {
    setIsExporting(true);
    try {
      if (format === "m3u") {
        await exportPlaylistAsM3U(props.id, pathIdx === 0);
      } else {
        await exportPlaylistAsCSV(props.id, format);
      }
      toast.t("feat.backup.extra.exportSuccess");
    } catch (err) {
      toast.error((err as Error).message);
    }
    setIsExporting(false);
  };

  return (
    <DetachedSheet
      ref={props.ref}
      titleKey="feat.playlist.extra.exportPlaylist"
      onCleanup={() => {
        setFormatIdx(0);
        setPathIdx(0);
      }}
    >
      <SegmentedPicker
        options={formatOptions}
        selectedIndex={formatIdx}
        onOptionSelected={setFormatIdx}
      />
      {format === "m3u" ? (
        <SegmentedPicker
          options={pathOptions}
          selectedIndex={pathIdx}
          onOptionSelected={setPathIdx}
        />
      ) : null}
      <ExtendedTButton
        textKey="feat.backup.extra.export"
        onPress={onExport}
        disabled={isExporting}
        className="mt-4 rounded-full"
      />
    </DetachedSheet>
  );
}
