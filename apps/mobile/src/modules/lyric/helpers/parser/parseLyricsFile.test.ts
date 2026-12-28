// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { normalizeLyricsText, parseLyrics } from "./index";
import {
  isLyricsFileDocument,
  parseLyricsFile,
  parseLyricsFilePlain,
} from "./parseLyricsFile";

const plainLyricsfile = `version: '1.0'
metadata:
  title: Tumi Esechhile Parshu
  artist: Sachin Dev Burman
  album: Barne Gandhe Chande Gitite
  duration_ms: 197000
  instrumental: false
lines: []
plain: |-
  tumi esechhile parashu
  tumi esechhile parashu
  kal ken asoni?

  tumi ki amay bondhu
`;

const lrcRedPlainFile = `version: '1.0'

metadata:
  title: "Tumi Esechhile Porshu"
  artist: "एस डी बर्मन"
  album: "Barne Gandhe Chande Gitite"
  duration_ms: 197280
  language: "bn"

plain: |
  তুমি এসেছিলে পরশু
  তুমি এসেছিলে পরশু
  কাল কেন আসোনি?
`;

const timedFile = `version: '1.0'
metadata:
  title: Kesariya
lines:
- text: Mujhko itna bataye
  start_ms: 9620
  end_ms: 13400
  words:
  - text: "Mujhko "
    start_ms: 9620
  - text: "itna "
    start_ms: 13120
  - text: bataye
    start_ms: 13860
- text: ''
  start_ms: 15000
plain: |-
  Mujhko itna bataye
`;

describe("lyricsfile YAML", () => {
  it("extracts plain lyrics from lines: [] documents without showing YAML", () => {
    expect(isLyricsFileDocument(plainLyricsfile)).toBe(true);
    expect(parseLyricsFile(plainLyricsfile)).toEqual([]);
    const plain = parseLyricsFilePlain(plainLyricsfile);
    expect(plain).toBe(
      "tumi esechhile parashu\ntumi esechhile parashu\nkal ken asoni?\n\ntumi ki amay bondhu",
    );
    expect(parseLyrics(plainLyricsfile)).toBe(plain);
    expect(normalizeLyricsText(plainLyricsfile)).toBe(plain);
  });

  it("supports lrc.red plain: | documents without a lines key", () => {
    expect(isLyricsFileDocument(lrcRedPlainFile)).toBe(true);
    const parsed = parseLyrics(lrcRedPlainFile);
    expect(typeof parsed).toBe("string");
    expect(parsed).toBe("তুমি এসেছিলে পরশু\nতুমি এসেছিলে পরশু\nকাল কেন আসোনি?");
    expect(String(parsed)).not.toContain("metadata:");
  });

  it("keeps timed lines and word timings, and rejects empty documents", () => {
    const lines = parseLyricsFile(timedFile);
    expect(lines).toHaveLength(1);
    expect(lines[0]!.timeMS).toBe(9620);
    expect(lines[0]!.words).toEqual([
      { timeMS: 9620, word: "Mujhko " },
      { timeMS: 13120, word: "itna " },
      { timeMS: 13860, word: "bataye" },
    ]);
    // Timed YAML is kept intact for display so word timings are preserved.
    expect(normalizeLyricsText(timedFile)).toBe(timedFile.trim());
    expect(parseLyrics(timedFile)).toEqual(lines);

    const empty = `version: '1.0'\nmetadata:\n  title: X\nlines: []\n`;
    expect(parseLyricsFile(empty)).toEqual([]);
    expect(parseLyricsFilePlain(empty)).toBeNull();
    expect(normalizeLyricsText(empty)).toBeNull();
  });

  it("strips metadata from plain LRC responses and parses namespace-less TTML", () => {
    expect(
      parseLyrics("[ti:Song]\n[ar:Artist]\n[length:03:00]\nline one\nline two"),
    ).toBe("line one\nline two");
    expect(
      parseLyrics(
        `<tt><body><div><p begin="0:01.000">Hello</p></div></body></tt>`,
      ),
    ).toEqual([{ timeMS: 1000, words: [{ timeMS: 1000, word: "Hello" }] }]);
  });
});
