// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { parseTTML } from "./parseTTML";
import { romanizeLyrics } from "../transliterate";

describe("parseTTML", () => {
  it("drops metadata blocks and metadata lines", () => {
    const result = parseTTML(`
      <tt xmlns:ttm="http://www.w3.org/ns/ttml#metadata">
        <head><metadata><ttm:title>Song</ttm:title></metadata></head>
        <body>
          <div ttm:role="x-metadata">
            <p begin="00:00:00.500">Artist: Someone</p>
          </div>
          <div>
            <p begin="00:00:01.000">Date: 2024</p>
            <p begin="00:00:02.000">By: Someone</p>
            <p begin="00:00:03.000">Hello world</p>
          </div>
        </body>
      </tt>
    `);

    expect(result).toEqual([
      { timeMS: 3000, words: [{ timeMS: 3000, word: "Hello world" }] },
    ]);
  });

  it("conserves timings through TTML parsing and romanization", () => {
    const lines = parseTTML(`
      <tt xmlns:ttm="http://www.w3.org/ns/ttml#metadata">
        <body>
          <div>
            <p begin="00:00:01.000">
              <span begin="00:00:01.000">आज </span>
              <span begin="00:00:01.400">की </span>
              <span begin="00:00:01.800">रात</span>
            </p>
          </div>
        </body>
      </tt>
    `);

    expect(romanizeLyrics(lines)).toEqual([
      {
        timeMS: 1000,
        words: [
          { timeMS: 1000, word: "aaj " },
          { timeMS: 1400, word: " ki " },
          { timeMS: 1800, word: " raat" },
        ],
      },
    ]);
  });
});
