// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

// Plain CSV serialization for library track lists. No file I/O here; callers
// handle picking/reading/writing files.

export type CSVTrack = {
  title: string;
  artist: string;
  album: string;
  /** Duration in seconds. */
  duration: number;
};

const Header = ["title", "artist", "album", "duration_seconds"] as const;

//#region Export
function escapeCell(value: string) {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export function tracksToCSV(tracks: readonly CSVTrack[]) {
  const rows = tracks.map((track) =>
    [track.title, track.artist, track.album, String(track.duration)]
      .map(escapeCell)
      .join(","),
  );
  // RFC 4180: every record, including the last, ends with CRLF.
  return [...[Header.join(",")], ...rows].join("\r\n") + "\r\n";
}
//#endregion

//#region Import
/** Splits into records/cells, honoring quoted cells (including embedded commas
 * and newlines) and doubled quotes. */
function splitRows(csv: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;

  for (let i = 0; i < csv.length; i++) {
    const char = csv[i]!;
    if (quoted) {
      if (char !== '"') cell += char;
      else if (csv[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === ",") {
      row.push(cell);
      cell = "";
    } else if (char === "\r" || char === "\n") {
      if (char === "\r" && csv[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += char;
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim().length > 0));
}

const ColumnAliases: Record<
  "title" | "artist" | "album" | "duration",
  readonly string[]
> = {
  title: ["title", "name", "track"],
  artist: ["artist", "artists", "albumartist"],
  album: ["album", "albumname"],
  duration: ["duration_seconds", "duration", "length", "time"],
};

function parseDuration(cell: string) {
  const value = cell.trim();
  if (!value) return 0;
  if (value.includes(":")) {
    const parts = value.split(":").map((part) => Number(part.trim()));
    if (parts.some((part) => !Number.isFinite(part))) return 0;
    return parts.reduce((total, part) => total * 60 + part, 0);
  }
  const seconds = Number(value);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : 0;
}

export function parseTracksCSV(csv: string): CSVTrack[] {
  const rows = splitRows(csv);
  if (rows.length === 0) return [];

  const header = rows[0]!.map((cell) => cell.trim().toLowerCase().replace(/\s+/g, ""));
  const hasHeader = ColumnAliases.title.some((alias) => header.includes(alias));

  // Map each logical column to its index, falling back to file order.
  const columns = {
    title: hasHeader ? header.findIndex((cell) => ColumnAliases.title.includes(cell)) : 0,
    artist: hasHeader ? header.findIndex((cell) => ColumnAliases.artist.includes(cell)) : 1,
    album: hasHeader ? header.findIndex((cell) => ColumnAliases.album.includes(cell)) : 2,
    duration: hasHeader
      ? header.findIndex((cell) => ColumnAliases.duration.includes(cell))
      : 3,
  };

  const dataRows = hasHeader ? rows.slice(1) : rows;
  return dataRows
    .map((row) => ({
      title: (row[columns.title] ?? "").trim(),
      artist: (row[columns.artist] ?? "").trim(),
      album: (row[columns.album] ?? "").trim(),
      duration:
        columns.duration === -1 ? 0 : parseDuration(row[columns.duration] ?? ""),
    }))
    .filter((track) => track.title.length > 0);
}
//#endregion
