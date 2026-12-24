// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { parseLRC } from "./parseLRC";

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
        "[00:01.00]作曲：Someone",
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
});
