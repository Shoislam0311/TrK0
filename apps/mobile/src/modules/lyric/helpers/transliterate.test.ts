// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { romanizeLyrics, romanizeText } from "./transliterate";

describe("romanizeText", () => {
  it("transliterates Hindi with word-final schwa deletion", () => {
    expect(romanizeText("आज की रात")).toBe("aaj ki raat");
  });

  it("transliterates Bengali", () => {
    expect(romanizeText("আমার")).toBe("amar");
  });

  it("leaves Latin and punctuation untouched", () => {
    expect(romanizeText("Hello, world!")).toBe("Hello, world!");
  });
});

describe("romanizeLyrics", () => {
  it("preserves word and line timings", () => {
    const result = romanizeLyrics([
      {
        timeMS: 1000,
        words: [
          { timeMS: 1000, word: "आज" },
          { timeMS: 1400, word: " रात" },
        ],
      },
    ]);

    expect(result).toEqual([
      {
        timeMS: 1000,
        words: [
          { timeMS: 1000, word: "aaj" },
          { timeMS: 1400, word: " raat" },
        ],
      },
    ]);
  });
});
