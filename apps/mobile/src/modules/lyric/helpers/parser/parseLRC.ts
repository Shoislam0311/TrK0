// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import type { SynchronizedLine, SynchronizedWord } from "./utils";
import { parseTimestampAsMS } from "./utils";

/** Timestamp body shared by LRC line and A2 word timestamps. */
const LRCTimestampPattern = "(?:[0-9]+:){1,2}[0-9]+(?:\\.[0-9]+)?";
/** One or more line timestamps at the start of an LRC line. */
const LRCLeadingTimestampsRegex = new RegExp(
  `^((?:\\[${LRCTimestampPattern}\\])+)`,
);
const LRCTimestampRegex = new RegExp(`\\[${LRCTimestampPattern}\\]`, "g");
/** Identifies the timestamps in the LRC A2 format. */
const A2TimestampRegex = new RegExp(
  `(?:\\[|<)${LRCTimestampPattern}(?:\\]|>)`,
  "g",
);
/** LRC credit lines that are metadata, not lyrics. */
const LRCMetadataRegex =
  /^\s*(?:(?:作词|作詞|词曲|詞曲|作曲|编曲|編曲|制作|製作|制作人|作詞人|词作者|曲作者|词|詞|曲|歌词|歌詞|翻译|翻譯|上传|上傳|监制|監製|混音|母带|母帶|出品|发行|發行|op|sp)\s*[:：]|(?:lyrics?|lyricist|composer|composed|arranger|producer|produced|mixed|mastered|written|by)(?:\s+by)?\s*[:：])/i;

function pushLine(
  formattedLines: SynchronizedLine[],
  timestamp: string,
  lineContent: string,
) {
  const startMS = parseTimestampAsMS(timestamp);

  //? See if the lyrics are in A2 format.
  const a2LRCTimestamps = lineContent.match(A2TimestampRegex);
  if (a2LRCTimestamps) {
    //? Get words after each timestamp. We expect `a2LRCTimestamps` &
    //? `words` to have the same length.
    const [firstWord, ...words] = lineContent.split(A2TimestampRegex);

    const syncWords: SynchronizedWord[] = a2LRCTimestamps
      .map((a2Timestamp, idx) => {
        const word = words[idx];
        if (word) return { timeMS: parseTimestampAsMS(a2Timestamp), word };
      })
      .filter((word): word is SynchronizedWord => word !== undefined);

    //? Assign the first word (could be an empty string) the line's timestamp.
    //? This situation would be if we got `[mm:ss.xxx]word` instead of
    //? `[mm:ss.xxx]<mm:ss.xxx>word`.
    if (firstWord) syncWords.unshift({ timeMS: startMS, word: firstWord });

    //? Lines with only empty word timestamps aren't useful.
    if (syncWords.length > 0) {
      formattedLines.push({ timeMS: startMS, words: syncWords });
    }
  } else {
    formattedLines.push({
      timeMS: startMS,
      words: [{ timeMS: startMS, word: lineContent }],
    });
  }
}

/** Removes `[ti:]`, `[ar:]`, ... tags from a plain LRC-style response. */
export function stripLrcMetadata(lyrics: string) {
  return lyrics
    .split(/\r?\n/)
    .filter(
      (line) =>
        !/^\s*\[(?:ti|ar|al|au|by|offset|length|re|ve|tool|encoding|language|la)\s*:/i.test(
          line,
        ),
    )
    .join("\n")
    .trim();
}

/**
 * Supports parsing the following formats:
 *  - **LRC:** `[mm:ss]`, `[mm:ss.xx]`, `[mm:ss.xxx]`
 *  - **LRC A2:** `[mm:ss.xx] <mm:ss.xx>`, `[mm:ss.xx] [mm:ss.xx]`
 *  - Repeated lines with multiple leading timestamps: `[mm:ss.xx][mm:ss.xx]text`
 */
export function parseLRC(lyrics: string): SynchronizedLine[] {
  const formattedLines: SynchronizedLine[] = [];

  for (const rawLine of lyrics.split(/\r?\n/)) {
    const line = rawLine.trimStart();
    const leadingMatch = line.match(LRCLeadingTimestampsRegex);
    if (!leadingMatch) continue;
    const timestamps = Array.from(
      leadingMatch[1]!.matchAll(LRCTimestampRegex),
      (match) => match[0].slice(1, -1),
    );
    const lineContent = line.slice(leadingMatch[0].length).trim();
    if (!lineContent) continue;
    if (LRCMetadataRegex.test(lineContent)) continue;

    for (const timestamp of timestamps) {
      pushLine(formattedLines, timestamp, lineContent);
    }
  }

  // Multi-timestamp lines / repeated sections can arrive out of order.
  return formattedLines.sort((a, b) => a.timeMS - b.timeMS);
}
