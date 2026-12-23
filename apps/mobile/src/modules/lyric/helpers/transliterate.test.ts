// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import {
  parseGoogleTransliteration,
  romanizeLyrics,
  romanizeLyricsOnline,
  romanizeText,
  romanizeTextOnline,
} from "./transliterate";

describe("romanizeText", () => {
  it("transliterates Hindi with word-final schwa deletion", () => {
    expect(romanizeText("आज की रात")).toBe("aaj ki raat");
  });

  it("transliterates Bengali", () => {
    expect(romanizeText("আমার")).toBe("amar");
    expect(romanizeText("নিটোল পায়ে রিনিক-ঝিনিক")).toBe(
      "nitol paye rinik-jhinik",
    );
  });

  it("leaves Latin and punctuation untouched", () => {
    expect(romanizeText("Hello, world!")).toBe("Hello, world!");
  });
});

describe("parseGoogleTransliteration", () => {
  it("extracts the romanization field from a Google response", () => {
    expect(
      parseGoogleTransliteration([
        [
          ["Tonight", "आज की रात", null, null, 10],
          [null, null, null, "aaj ki raat"],
        ],
        null,
        "hi",
      ]),
    ).toBe("aaj ki raat");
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

describe("online romanization", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  function mockGoogle(transform: (line: string) => string) {
    return jest.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      const query = decodeURIComponent(
        url.slice(url.indexOf("&q=") + "&q=".length),
      );
      const rm = query.split("\n").map(transform).join("\n");
      return {
        ok: true,
        json: async () => [[[null, null, null, rm]]],
      } as unknown as Response;
    });
  }

  it("chunks long lyrics without exceeding the URL limit", async () => {
    const lines = Array.from({ length: 600 }, (_, index) => `आज ${index}`);
    const fetchSpy = mockGoogle((line) => line.replace("आज", "aaj"));

    const result = await romanizeTextOnline(lines.join("\n"));

    expect(fetchSpy.mock.calls.length).toBeGreaterThan(1);
    expect(result.split("\n")).toEqual(
      lines.map((line) => line.replace("आज", "aaj")),
    );
    expect(
      fetchSpy.mock.calls.every(([url]) => String(url).length <= 12500),
    ).toBe(true);
  });

  it("falls back to offline romanization when line count mismatches", async () => {
    jest.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => [[[null, null, null, "mismatched"]]],
    } as unknown as Response);
    const lyrics = [
      {
        timeMS: 0,
        words: [{ timeMS: 0, word: "आज की रात" }],
      },
      {
        timeMS: 1000,
        words: [{ timeMS: 1000, word: "दिल की धड़कन" }],
      },
    ];

    const result = await romanizeLyricsOnline(lyrics);

    expect(result).toEqual(romanizeLyrics(lyrics));
  });

  it("retries with a delimiter when Google merges lines", async () => {
    const lines = [
      "夢ならばどれほどよかったでしょう",
      "未だにあなたのことを夢にみる",
    ];
    const fetchSpy = jest
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input) => {
        const url = String(input);
        const query = decodeURIComponent(
          url.slice(url.indexOf("&q=") + "&q=".length),
        );
        const rm = query.includes("\n|||\n")
          ? query
              .split("\n|||\n")
              .map((line, index) => `line ${index + 1}`)
              .join(" | | | ")
          : "merged into one line";
        return {
          ok: true,
          json: async () => [[[null, null, null, rm]]],
        } as unknown as Response;
      });

    const result = await romanizeTextOnline(lines.join("\n"));

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(result).toBe("line 1\nline 2");
  });

  it("collapses word-level CJK lines when token counts differ", async () => {
    mockGoogle(() => "Yumenaraba dorehodo yokattadeshou");
    const lyrics = [
      {
        timeMS: 100,
        words: [
          { timeMS: 100, word: "夢" },
          { timeMS: 500, word: "ならば" },
        ],
      },
    ];

    const result = await romanizeLyricsOnline(lyrics);

    expect(result).toEqual([
      {
        timeMS: 100,
        words: [{ timeMS: 100, word: "Yumenaraba dorehodo yokattadeshou" }],
      },
    ]);
  });

  it.each([
    ["Sinhala", "සුබ උදෑසනක්"],
    ["Armenian", "Բարեւ աշխարհ"],
    ["Ethiopic", "ሰላም አለም"],
    ["Myanmar", "မင်္ဂလာပါ"],
    ["Khmer", "សួស្តី ពិភពលោក"],
  ])("uses online romanization for %s", async (_name, text) => {
    const fetchSpy = mockGoogle(() => "romanized");

    const result = await romanizeTextOnline(text);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(result).toBe("romanized");
  });

  it("preserves leading and trailing word spacing", async () => {
    mockGoogle(() => "aaj ki raat");
    const lyrics = [
      {
        timeMS: 0,
        words: [
          { timeMS: 0, word: "आज " },
          { timeMS: 100, word: "की " },
          { timeMS: 200, word: "रात" },
        ],
      },
    ];

    const result = await romanizeLyricsOnline(lyrics);

    expect(result).toEqual([
      {
        timeMS: 0,
        words: [
          { timeMS: 0, word: "aaj " },
          { timeMS: 100, word: "ki " },
          { timeMS: 200, word: "raat" },
        ],
      },
    ]);
  });
});
