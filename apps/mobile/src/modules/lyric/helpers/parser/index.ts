// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { parseLRC, stripLrcMetadata } from "./parseLRC";
import {
  isLyricsFileDocument,
  parseLyricsFile,
  parseLyricsFilePlain,
} from "./parseLyricsFile";
import { parseTTML } from "./parseTTML";
import type { SynchronizedLine } from "./utils";

function looksLikeTTML(lyrics: string) {
  return (
    lyrics.includes("http://www.w3.org/ns/ttml") ||
    (/<tt(?:\s|>)/i.test(lyrics) && /<\/tt>/i.test(lyrics))
  );
}

/**
 * Cleans provider/cached output before validation or caching: plain-only
 * `lyricsfile` YAML becomes plain text (no metadata), timed documents keep
 * their timings, and empty markup documents are rejected.
 */
export function normalizeLyricsText(input: string): string | null {
  const trimmed = input.replace(/^\uFEFF/, "").trim();
  if (!trimmed) return null;

  if (isLyricsFileDocument(trimmed)) {
    if (parseLyricsFile(trimmed).length > 0) return trimmed;
    const plain = parseLyricsFilePlain(trimmed);
    return plain?.trim() ? plain : null;
  }

  if (looksLikeTTML(trimmed) && parseTTML(trimmed).length === 0) {
    return null;
  }

  return trimmed;
}

/** Identifies and returns the lyrics we want to display. */
export function parseLyrics(lyrics: string): string | SynchronizedLine[] {
  const trimmed = lyrics.replace(/^\uFEFF/, "").trim();
  if (!trimmed) return "";

  if (looksLikeTTML(trimmed)) {
    const results = parseTTML(trimmed);
    if (results.length > 0) return results;
  }

  //* LRCLIB / lrc.red `lyricsfile` YAML document.
  if (isLyricsFileDocument(trimmed)) {
    const results = parseLyricsFile(trimmed);
    if (results.length > 0) return results;
    const plain = parseLyricsFilePlain(trimmed);
    if (plain) return plain;
  }

  //* Current way of testing for `LRC` or `LRC A2` format is to run it
  //* through the parser and see if it returns a result.
  const results = parseLRC(trimmed);
  if (results.length > 0) return results;

  return stripLrcMetadata(trimmed) || trimmed;
}
