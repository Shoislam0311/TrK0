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
          { timeMS: 1400, word: "ki " },
          { timeMS: 1800, word: "raat" },
        ],
      },
    ]);
  });

  it("splits background vocals into their own timed line", () => {
    const result = parseTTML(`
      <tt xmlns:ttm="http://www.w3.org/ns/ttml#metadata" xmlns:itunes="http://music.apple.com/lyric-ttml-internal">
        <body>
          <div>
            <p begin="2:19.610" end="2:22.261" itunes:key="L27" ttm:agent="v1">
              <span begin="2:19.610">I'm</span> <span begin="2:19.900">calling</span>
              <span ttm:role="x-bg"><span begin="2:21.720">(Back</span> <span begin="2:22.154">to</span> <span begin="2:22.295">you)</span></span>
            </p>
          </div>
        </body>
      </tt>
    `);

    expect(result).toEqual([
      {
        timeMS: 139610,
        words: [
          { timeMS: 139610, word: "I'm " },
          { timeMS: 139900, word: "calling" },
        ],
      },
      {
        timeMS: 141720,
        words: [
          { timeMS: 141720, word: "(Back " },
          { timeMS: 142154, word: "to " },
          { timeMS: 142295, word: "you)" },
        ],
      },
    ]);
  });

  it("keeps split word spans adjacent without inventing spaces", () => {
    const result = parseTTML(`
      <tt xmlns:ttm="http://www.w3.org/ns/ttml#metadata">
        <body>
          <div>
            <p begin="1.000">
              <span begin="1.000">bo</span><span begin="1.200">dy</span>
              <span begin="1.400">move</span>
              <span ttm:role="x-romanization">body move</span>
            </p>
          </div>
        </body>
      </tt>
    `);

    expect(result).toEqual([
      {
        timeMS: 1000,
        words: [
          { timeMS: 1000, word: "bo" },
          { timeMS: 1200, word: "dy " },
          { timeMS: 1400, word: "move" },
        ],
      },
    ]);
    expect(
      result[0]!.words
        .map((word) => word.word)
        .join("")
        .trim(),
    ).toBe("body move");
  });

  it("skips translation blocks and decodes XML entities", () => {
    const result = parseTTML(`
      <tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttm="http://www.w3.org/ns/ttml#metadata">
        <head><metadata><ttm:title>Song</ttm:title></metadata></head>
        <body>
          <div>
            <p begin="1:02.500" ttm:role="x-translation" xml:lang="es">Hola mundo</p>
            <p begin="1:02.500">I&#x27;m fine &amp; okay</p>
            <p begin='1:04.000'>Second &lt;line&gt;</p>
          </div>
        </body>
      </tt>
    `);

    expect(result).toEqual([
      {
        timeMS: 62500,
        words: [{ timeMS: 62500, word: "I'm fine & okay" }],
      },
      {
        timeMS: 64000,
        words: [{ timeMS: 64000, word: "Second <line>" }],
      },
    ]);
  });

  it("supports plain seconds, seconds offsets and hour timestamps", () => {
    const result = parseTTML(`
      <tt xmlns="http://www.w3.org/ns/ttml">
        <body>
          <div>
            <p begin="10.228">Plain seconds</p>
            <p begin="1.25s">Seconds offset</p>
            <p begin="01:00:02.000">Hour timestamp</p>
          </div>
        </body>
      </tt>
    `);

    expect(result.map((line) => line.timeMS)).toEqual([
      1250, 10_228, 3_602_000,
    ]);
  });

  it("keeps trailing text outside timed spans at the parent timestamp", () => {
    const result = parseTTML(`
      <tt xmlns="http://www.w3.org/ns/ttml">
        <body>
          <div>
            <p begin="1.0">Hello <span begin="2.0">world</span> again</p>
          </div>
        </body>
      </tt>
    `);
    expect(result).toEqual([
      {
        timeMS: 1000,
        words: [
          { timeMS: 1000, word: "Hello " },
          { timeMS: 2000, word: "world" },
          { timeMS: 2000, word: " again" },
        ],
      },
    ]);
  });

  it("decodes entities once and ignores comments and nested metadata divs", () => {
    const result = parseTTML(`
      <tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttm="http://www.w3.org/ns/ttml#metadata">
        <body>
          <!-- <p begin="1">Hidden</p> -->
          <div ttm:role="x-translation"><div><p begin="1">Inner</p></div><p begin="2">Leaked</p></div>
          <div>
            <p begin="3.0">A &amp;lt; B &#65;</p>
          </div>
        </body>
      </tt>
    `);
    expect(result).toEqual([
      {
        timeMS: 3000,
        words: [{ timeMS: 3000, word: "A &lt; B A" }],
      },
    ]);
  });

  it("parses Apple Music-style word-timed TTML spans", () => {
    const result = parseTTML(`
      <tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttm="http://www.w3.org/ns/ttml#metadata" xmlns:itunes="http://music.apple.com/lyric-ttml-internal" itunes:timing="Word">
        <body>
          <div>
            <p begin="00:12.000" end="00:15.000" itunes:key="L1" xml:lang="en">
              <span begin="00:12.000">I've </span><span begin="00:12.300">had </span><span begin="00:12.600">e</span><span begin="00:12.800">nough</span>
            </p>
            <p begin="00:16.000" end="00:18.000" itunes:key="L2">
              <span begin="00:16.000">Hello</span> <span begin="00:16.500">world</span>
              <span ttm:role="x-translation" xml:lang="es"><span begin="00:16.000">Hola</span></span>
            </p>
          </div>
        </body>
      </tt>
    `);
    expect(result).toEqual([
      {
        timeMS: 12_000,
        words: [
          { timeMS: 12_000, word: "I've " },
          { timeMS: 12_300, word: "had " },
          { timeMS: 12_600, word: "e" },
          { timeMS: 12_800, word: "nough" },
        ],
      },
      {
        timeMS: 16_000,
        words: [
          { timeMS: 16_000, word: "Hello " },
          { timeMS: 16_500, word: "world" },
        ],
      },
    ]);
  });

  it("sorts background vocal lines chronologically", () => {
    const result = parseTTML(`
      <tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttm="http://www.w3.org/ns/ttml#metadata">
        <body>
          <div>
            <p begin="10">Main <span ttm:role="x-bg"><span begin="25">(echo)</span></span></p>
            <p begin="20">Next</p>
          </div>
        </body>
      </tt>
    `);
    expect(result.map((line) => line.timeMS)).toEqual([10000, 20000, 25000]);
  });
});
