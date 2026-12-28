// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import type { SynchronizedLine, SynchronizedWord } from "./utils";

type ParsedWord = { timeMS: number | null; word: string };
type ParsedLine = { timeMS: number | null; text: string; words: ParsedWord[] };

/** True for LRCLIB/lrc.red `lyricsfile` YAML documents (version 1.x). */
export function isLyricsFileDocument(input: string) {
  return (
    /^[\uFEFF\s]*version:\s*['"]?1\./m.test(input) &&
    /(?:^|\r?\n)\s*(?:lines|plain)\s*:/m.test(input)
  );
}

/** Extracts the `plain:` block/scalar from a `lyricsfile` YAML document. */
export function parseLyricsFilePlain(input: string): string | null {
  const lines = input.replace(/^\uFEFF/, "").split(/\r?\n/);
  for (let index = 0; index < lines.length; index++) {
    const rawLine = lines[index]!;
    const match = rawLine.match(/^(\s*)plain\s*:\s*(.*)$/);
    if (!match) continue;
    const keyIndent = match[1]!.length;
    const rest = (match[2] ?? "").trim();

    const isBlockScalar = rest === "" || /^[|>][-+]?\d*(?:\s+#.*)?$/.test(rest);
    if (isBlockScalar) {
      const block: string[] = [];
      let minIndent = Number.POSITIVE_INFINITY;
      for (let cursor = index + 1; cursor < lines.length; cursor++) {
        const line = lines[cursor]!;
        if (!line.trim()) {
          block.push("");
          continue;
        }
        const indent = line.length - line.trimStart().length;
        if (indent <= keyIndent) break;
        minIndent = Math.min(minIndent, indent);
        block.push(line);
      }
      if (!Number.isFinite(minIndent)) return null;
      let text = block
        .map((line) => (line.trim() ? line.slice(minIndent) : ""))
        .join("\n");
      if (rest.startsWith(">")) {
        text = text.replace(/([^\n])\n(?=[^\n])/g, "$1 ");
      }
      const cleaned = text.replace(/^\n+/, "").replace(/\s+$/, "");
      return cleaned.trim() ? cleaned : null;
    }

    const inline = parseScalar(rest);
    return inline.trim() ? inline.trim() : null;
  }
  return null;
}

/**
 * Parses LRCLIB's / lrc.red's `lyricsfile` YAML document (word/line timings)
 * into the same structure as the LRC A2 parser so the player can highlight
 * words. Returns an empty array when the document has no timed `lines`
 * (for example `lines: []` + a `plain:` block).
 *
 * Shape:
 *   version: '1.0'
 *   metadata:
 *     title: ...
 *   lines:
 *   - text: Hello world
 *     start_ms: 1000
 *     words:
 *     - text: 'Hello '
 *       start_ms: 1000
 *   plain: |-
 *     Hello world
 */
export function parseLyricsFile(input: string): SynchronizedLine[] {
  if (/(?:^|\r?\n)\s*lines:\s*\[\s*\]\s*(?:#.*)?(?:\r?\n|$)/.test(input)) {
    return [];
  }

  const formattedLines: SynchronizedLine[] = [];
  let inLines = false;
  let linesIndent = 0;
  let lineIndent: number | null = null;
  let currentLine: ParsedLine | null = null;
  let currentWord: ParsedWord | null = null;
  let currentWordIndent: number | null = null;

  const flushWord = () => {
    if (!currentWord) return;
    if (currentWord.word.length > 0) currentLine?.words.push(currentWord);
    currentWord = null;
    currentWordIndent = null;
  };

  const flushLine = () => {
    flushWord();
    const line = currentLine;
    currentLine = null;
    if (!line) return;

    const lineTime =
      line.timeMS ??
      line.words.find((word) => word.timeMS !== null)?.timeMS ??
      0;
    const words: SynchronizedWord[] = [];
    let lastTime = lineTime;
    for (const word of line.words) {
      if (word.word.length === 0) continue;
      // Keep word timings monotonic even if a word has no `start_ms`.
      lastTime = Math.max(lastTime, word.timeMS ?? lastTime);
      words.push({ timeMS: lastTime, word: word.word });
    }

    const joinedWords = words.map(({ word }) => word).join("");
    if (words.length === 0 || joinedWords.trim().length === 0) {
      if (!line.text) return;
      words.length = 0;
      words.push({ timeMS: lineTime, word: line.text });
    }
    formattedLines.push({ timeMS: lineTime, words });
  };

  for (const rawLine of input.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const indent = rawLine.length - rawLine.trimStart().length;

    if (!inLines) {
      if (/^lines:\s*(?:#.*)?$/.test(trimmed)) {
        inLines = true;
        linesIndent = indent;
      }
      continue;
    }

    // A new top-level key ends the `lines` sequence.
    if (indent <= linesIndent && !trimmed.startsWith("-")) {
      flushLine();
      break;
    }

    const listItem = rawLine.match(/^(\s*)-\s*(.*)$/);
    if (!listItem) {
      if (!currentLine) continue;
      const field = rawLine.match(/^\s*([A-Za-z_][\w-]*):\s*(.*)$/);
      if (!field) continue;
      const key = field[1]!.toLowerCase();
      const value = field[2] ?? "";

      if (key === "words") {
        flushWord();
        continue;
      }

      const activeWord =
        currentWordIndent !== null && indent > currentWordIndent
          ? currentWord
          : null;
      if (activeWord) {
        if (key === "text") activeWord.word = parseScalar(value);
        else if (key === "start_ms") activeWord.timeMS = parseMS(value);
        continue;
      }

      // Any line-level field closes the last word entry.
      flushWord();
      if (key === "text") currentLine.text = parseScalar(value);
      else if (key === "start_ms") currentLine.timeMS = parseMS(value);
      continue;
    }

    const itemIndent = listItem[1]!.length;
    const itemField = (listItem[2] ?? "").match(/^([A-Za-z_][\w-]*):\s*(.*)$/);
    const key = itemField?.[1]?.toLowerCase() ?? "";
    const value = itemField?.[2] ?? "";
    const isWordItem = lineIndent !== null && itemIndent > lineIndent;

    if (isWordItem) {
      flushWord();
      currentWord = { timeMS: null, word: "" };
      currentWordIndent = itemIndent;
      if (key === "text") currentWord.word = parseScalar(value);
      else if (key === "start_ms") currentWord.timeMS = parseMS(value);
      continue;
    }

    flushLine();
    if (lineIndent === null) lineIndent = itemIndent;
    currentLine = { timeMS: null, text: "", words: [] };
    if (key === "text") currentLine.text = parseScalar(value);
    else if (key === "start_ms") currentLine.timeMS = parseMS(value);
  }
  flushLine();
  return formattedLines;
}

function parseMS(raw: string) {
  const value = parseScalar(raw).trim();
  if (!value) return null;
  const ms = Number.parseFloat(value);
  return Number.isFinite(ms) && ms >= 0 ? Math.round(ms) : null;
}

/** Reads a YAML scalar value (quoted or plain). */
function parseScalar(raw: string) {
  const value = raw.trim();
  if (value.startsWith("'")) {
    let out = "";
    for (let i = 1; i < value.length; i++) {
      const char = value[i]!;
      if (char === "'") {
        if (value[i + 1] === "'") {
          out += "'";
          i++;
          continue;
        }
        return out;
      }
      out += char;
    }
    // Unterminated quote: treat as a plain scalar instead of dropping the `'`.
  } else if (value.startsWith('"')) {
    let out = "";
    for (let i = 1; i < value.length; i++) {
      const char = value[i]!;
      if (char === "\\" && i + 1 < value.length) {
        const next = value[++i]!;
        if (next === "n") out += "\n";
        else if (next === "t") out += "\t";
        else out += next;
        continue;
      }
      if (char === '"') return out;
      out += char;
    }
  }
  // Strip trailing inline comments on unquoted scalars.
  return value.replace(/\s+#.*$/, "").trimEnd();
}
