// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { parseLRC } from "./parseLRC";
import { parseLyricsFile } from "./parseLyricsFile";
import { parseLyrics } from "./index";

describe("parseLRC", () => {
  it("drops provider credit lines", () => {
    const result = parseLRC(
      [
        "[00:00.000] 作词 : Amitabh Bhattacharya",
        "[00:01.000] 作曲 : Sachin-Jigar",
        "[00:02.000] Aaj ki raat",
      ].join("\n"),
    );

    expect(result).toEqual([
      {
        timeMS: 2000,
        words: [{ timeMS: 2000, word: "Aaj ki raat" }],
      },
    ]);
  });

  it("expands repeated lines with multiple leading timestamps", () => {
    const result = parseLRC(
      ["[00:10.00][00:20.00]Chorus line", "[00:30.00]End"].join("\n"),
    );

    expect(result).toEqual([
      {
        timeMS: 10_000,
        words: [{ timeMS: 10_000, word: "Chorus line" }],
      },
      {
        timeMS: 20_000,
        words: [{ timeMS: 20_000, word: "Chorus line" }],
      },
      {
        timeMS: 30_000,
        words: [{ timeMS: 30_000, word: "End" }],
      },
    ]);
  });

  it("parses A2 word timings and ignores CRLF/header tags", () => {
    const result = parseLRC(
      [
        "[ti:Lemon]",
        "[ar:Kenshi Yonezu]",
        "[00:00.98]<00:00.98>夢ならば <00:06.12>",
      ].join("\r\n"),
    );

    expect(result).toEqual([
      {
        timeMS: 980,
        words: [{ timeMS: 980, word: "夢ならば " }],
      },
    ]);
  });

  it("drops wider provider credit lines", () => {
    const result = parseLRC(
      [
        "[00:00.00]Lyrics: Someone",
        "[00:00.50]Lyrics by: Someone",
        "[00:00.75]Composed by : Someone",
        "[00:01.00]作曲：Someone",
        "[00:01.50]OP : Someone",
        "[00:01.75]By: Someone",
        "[00:02.00]Real lyric",
      ].join("\n"),
    );

    expect(result).toEqual([
      { timeMS: 2000, words: [{ timeMS: 2000, word: "Real lyric" }] },
    ]);
  });

  it("supports hour timestamps and sorts repeated lines chronologically", () => {
    const result = parseLRC(
      [
        "[00:10.00][00:30.00]Chorus",
        "[00:20.00]Verse",
        "[01:02:03.50]Hour",
      ].join("\n"),
    );
    expect(result.map((line) => line.timeMS)).toEqual([
      10_000, 20_000, 30_000, 3_723_500,
    ]);
  });

  it("drops trailing empty A2 timestamps and ignores [offset] tags", () => {
    const result = parseLRC(
      [
        "[offset:500]",
        "[00:09.62]<00:09.62>Mujhko <00:13.12>itna ",
        "[00:14.00]<00:14.00>",
      ].join("\n"),
    );
    expect(result).toEqual([
      {
        timeMS: 9620,
        words: [
          { timeMS: 9620, word: "Mujhko " },
          { timeMS: 13_120, word: "itna" },
        ],
      },
    ]);
  });
});

describe("parseLyricsFile", () => {
  it("parses LRCLIB word-sync YAML with quoted, split and untimed words", () => {
    const result = parseLyricsFile(
      [
        "version: '1.0'",
        "metadata:",
        "  title: Blinding Lights",
        "lines:",
        "- text: Yeah",
        "  start_ms: 13140",
        "  end_ms: 14571",
        "  words:",
        "  - text: Yeah",
        "    start_ms: 13179",
        "- text: I've been tryna call",
        "  start_ms: 27100",
        "  end_ms: 28198",
        "  words:",
        "  - text: 'I''ve '",
        "    start_ms: 27139",
        "  - text: 'been '",
        "    start_ms: 27528",
        "  - text: call",
        "    start_ms: 28130",
      ].join("\n"),
    );
    expect(result).toEqual([
      {
        timeMS: 13_140,
        words: [{ timeMS: 13_179, word: "Yeah" }],
      },
      {
        timeMS: 27_100,
        words: [
          { timeMS: 27_139, word: "I've " },
          { timeMS: 27_528, word: "been " },
          { timeMS: 28_130, word: "call" },
        ],
      },
    ]);
  });

  it("keeps word timings monotonic and handles empty lines and indent variance", () => {
    const result = parseLyricsFile(
      [
        "version: '1.0'",
        "lines:",
        "  - text: ''",
        "    start_ms: 1000",
        "    words:",
        "      - text: ''",
        "      - text: 'Hi '",
        "        start_ms: 1200",
        "      - text: there",
        "  - text: Fallback line",
        "    start_ms: 500",
        "    words:",
        "      - text: 'Fall '",
        "        start_ms: 500",
        "      - text: back",
        "        start_ms: 400",
        "  - text: ''",
        "    start_ms: 900",
      ].join("\r\n"),
    );
    expect(result).toEqual([
      {
        timeMS: 1000,
        words: [
          { timeMS: 1200, word: "Hi " },
          { timeMS: 1200, word: "there" },
        ],
      },
      {
        timeMS: 500,
        words: [
          { timeMS: 500, word: "Fall " },
          { timeMS: 500, word: "back" },
        ],
      },
    ]);
  });

  it("is picked up by parseLyrics", () => {
    const result = parseLyrics(
      ["version: '1.0'", "lines:", "- text: Hello", "  start_ms: 1000"].join(
        "\n",
      ),
    );
    expect(result).toEqual([
      { timeMS: 1000, words: [{ timeMS: 1000, word: "Hello" }] },
    ]);
  });
});
