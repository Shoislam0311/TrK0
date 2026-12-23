// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import type { SynchronizedLine, SynchronizedWord } from "./utils";
import { parseTimestampAsMS } from "./utils";

/** Identifies a lyric line, which may contain words in the form of `<span>`. */
const PLineRegex = /<p\b([^>]*)>([\s\S]*?)<\/p>/g;
/** Identifies the representation of a word (or group of words if we get a nested span). */
const SpanLineRegex =
  /\s*<span\b[^>]*>(?:<span\b[^>]*>[^<]*<\/span>|[^<]+|\s)*<\/span>/g;
/** Identifies inner span contents. */
const SpanContentsRegex = /<span\b[^>]*>([\s\S]*)<\/span>\s*/;

/** Identifies the HTML tag portion. */
const HTMLTagRegex = /<[^>]*>/g;
/** Identifies the attributes in a HTML tag. */
const HTMLAttributeRegex = /(\w+)="([^"]*)"/g;
/** TTML metadata blocks that are not lyric lines. */
const MetadataBlockRegex =
  /<div\b[^>]*(?:ttm:role|role)="(?:x-)?metadata"[^>]*>[\s\S]*?<\/div>/gi;
const MetadataTagRegex = /<metadata\b[^>]*>[\s\S]*?<\/metadata>/gi;
/** Lines such as "Date: ...", "By: ..." that appear in subtitle metadata. */
const MetadataLineRegex =
  /^\s*(date|info|by|artist|album|title|composer|lyricist|writer|producer|duration|language)\s*[:\-]/i;

function cleanText(text: string) {
  return text
    .replace(/<br\s*\/?>/gi, " ")
    .replace(HTMLTagRegex, "")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function isMetadataLine(text: string) {
  return !text || MetadataLineRegex.test(text);
}

export function parseTTML(lyrics: string): SynchronizedLine[] {
  const formattedLines: SynchronizedLine[] = [];

  const lyricBody = lyrics
    .replace(MetadataBlockRegex, "")
    .replace(MetadataTagRegex, "");
  const lines = Array.from(lyricBody.match(PLineRegex) ?? []);

  //? Helper for tracking what goes in a `SynchronizedLine`.
  let lineWords: SynchronizedWord[] = [];
  const parseAndPushWord = (wordSpan: string) => {
    const attributes = parseAttributes(wordSpan);
    if (!attributes.begin) return;
    lineWords.push({
      timeMS: parseTimestampAsMS(attributes.begin),
      word: wordSpan.replace(HTMLTagRegex, "").replace(/\s+/g, " "),
    });
  };
  const pushWordsAsLine = () => {
    if (lineWords.length === 0) return;
    formattedLines.push({
      timeMS: lineWords[0]!.timeMS,
      words: lineWords.map((syncWord, idx) =>
        idx === 0 ? { ...syncWord, word: syncWord.word.trimStart() } : syncWord,
      ),
    });
    lineWords = [];
  };

  for (const line of lines) {
    const lineAttributes = parseAttributes(line);
    if (!lineAttributes.begin) continue;
    if (
      lineAttributes["ttm:role"]?.includes("metadata") ||
      lineAttributes.role?.includes("metadata")
    ) {
      continue;
    }

    const startMS = parseTimestampAsMS(lineAttributes.begin);
    const wordSpans = line.match(SpanLineRegex);

    //? Handle if line is made up of words/syllables.
    if (wordSpans) {
      const fullLine = cleanText(wordSpans.join(""));
      if (isMetadataLine(fullLine)) continue;

      for (const wordSpan of wordSpans) {
        if (wordSpan.split("</span>").length - 1 === 1) {
          //? Typical case of no nested spans.
          parseAndPushWord(wordSpan);
        } else {
          //? Case with nested spans, in which we create a new line.
          pushWordsAsLine();
          const newLine = wordSpan.match(SpanContentsRegex);
          if (!newLine) continue;
          newLine[1]?.match(SpanLineRegex)?.forEach(parseAndPushWord);
          pushWordsAsLine();
        }
      }

      pushWordsAsLine();
    } else {
      const text = cleanText(line);
      if (isMetadataLine(text)) continue;
      formattedLines.push({
        timeMS: startMS,
        words: [{ timeMS: startMS, word: text }],
      });
    }
  }

  return formattedLines;
}

//#region Helpers
/** Parse the "attributes" from the starting HTML tag in the segment. */
function parseAttributes(segment: string): Record<string, string> {
  const startingTag = segment.match(HTMLTagRegex)?.[0];
  if (!startingTag) return {};
  return Object.fromEntries(
    Array.from(startingTag.matchAll(HTMLAttributeRegex), ([_, key, val]) => [
      key,
      val,
    ]),
  );
}
//#endregion
