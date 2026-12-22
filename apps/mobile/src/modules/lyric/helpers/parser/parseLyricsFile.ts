// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import type { SynchronizedLine, SynchronizedWord } from "./utils";

/**
 * Parses LRCLIB's `lyricsfile` (a small YAML document with word timings) into
 * the same structure as the LRC A2 parser so the player can highlight words.
 *
 * Shape:
 *   version: '1.0'
 *   lines:
 *   - text: Hello world
 *     start_ms: 1000
 *     words:
 *     - text: 'Hello '
 *       start_ms: 1000
 */
export function parseLyricsFile(input: string): SynchronizedLine[] {
  const formattedLines: SynchronizedLine[] = [];
  let inLines = false;
  let current: {
    timeMS: number;
    text: string;
    words: SynchronizedWord[];
    pendingWord: string | null;
  } | null = null;

  const flushLine = () => {
    if (!current) return;
    const words =
      current.words.length > 0
        ? current.words
        : [{ timeMS: current.timeMS, word: current.text }];
    formattedLines.push({ timeMS: current.timeMS, words });
    current = null;
  };

  for (const rawLine of input.split(/\r?\n/)) {
    if (/^lines:\s*$/.test(rawLine)) {
      inLines = true;
      continue;
    }
    if (!inLines) continue;
    if (/^\S/.test(rawLine) && !rawLine.startsWith("- ")) break;

    const lineText = rawLine.match(/^-\s+text:\s?(.*)$/);
    if (lineText) {
      flushLine();
      current = {
        timeMS: 0,
        text: parseScalar(lineText[1] ?? ""),
        words: [],
        pendingWord: null,
      };
      continue;
    }
    if (!current) continue;

    const wordText = rawLine.match(/^\s{2,}-\s+text:\s?(.*)$/);
    if (wordText) {
      current.pendingWord = parseScalar(wordText[1] ?? "");
      continue;
    }

    const indent = rawLine.match(/^(\s*)start_ms:\s*([0-9]+)\s*$/);
    if (indent) {
      const ms = Number(indent[2]);
      if (!Number.isFinite(ms)) continue;
      if (indent[1]!.length >= 4 && current.pendingWord !== null) {
        current.words.push({ timeMS: ms, word: current.pendingWord });
        current.pendingWord = null;
      } else if (indent[1]!.length <= 2) {
        current.timeMS = ms;
      }
    }
  }
  flushLine();
  return formattedLines;
}

/** Reads a YAML scalar value (quoted or plain). */
function parseScalar(raw: string) {
  const value = raw.trim();
  if (value.length >= 2 && value.startsWith("'") && value.endsWith("'")) {
    return value.slice(1, -1).replace(/''/g, "'");
  }
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    return value.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, "\\");
  }
  // Strip trailing inline comments on unquoted scalars.
  return value.replace(/\s+#.*$/, "");
}
