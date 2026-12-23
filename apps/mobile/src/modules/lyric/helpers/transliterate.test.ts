// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import {
  clearTransliterationCache,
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

  it("transliterates Urdu retroflex letters", () => {
    expect(romanizeText("ٹوٹ")).toBe("tut");
  });

  it("leaves Latin and punctuation untouched", () => {
    expect(romanizeText("Hello, world!")).toBe("Hello, world!");
  });

  it("handles composed and decomposed nukta consonants", () => {
    expect(romanizeText("\u0915\u093c\u093e\u0932\u093e")).toBe("qaalaa");
    expect(romanizeText("\u0958\u093e\u0932\u093e")).toBe("qaalaa");
    expect(romanizeText("\u09a1\u09bc")).toBe("r");
    expect(romanizeText("\u09dc")).toBe("r");
    expect(romanizeText("\u0a16\u0a3c")).toBe("kh");
    expect(romanizeText("\u0a38\u0a3c\u0a3e")).toBe("shaa");
    expect(romanizeText("\u0a36\u0a3e")).toBe("shaa");
  });

  it("transliterates Cyrillic, Greek, Korean and kana offline", () => {
    expect(romanizeText("Привет, мир")).toBe("Privet, mir");
    expect(romanizeText("Γεια")).toBe("Geia");
    expect(romanizeText("봄날")).toBe("bomnal");
    expect(romanizeText("사랑해")).toBe("saranghae");
    expect(romanizeText("レモン")).toBe("remon");
    expect(romanizeText("がっこう")).toBe("gakkou");
    expect(romanizeText("きょう")).toBe("kyou");
  });

  it("keeps mixed kanji/kana intact offline instead of half-romanizing", () => {
    expect(romanizeText("夢ならば")).toBe("夢ならば");
  });

  it("works when String.prototype.normalize is unavailable", () => {
    const originalNormalize = String.prototype.normalize;
    try {
      // eslint-disable-next-line no-extend-native
      Object.defineProperty(String.prototype, "normalize", {
        value: undefined,
        configurable: true,
        writable: true,
      });
      expect(romanizeText("आज की रात")).toBe("aaj ki raat");
      expect(romanizeText("\u0915\u093c\u093e\u0932\u093e")).toBe("qaalaa");
    } finally {
      // eslint-disable-next-line no-extend-native
      Object.defineProperty(String.prototype, "normalize", {
        value: originalNormalize,
        configurable: true,
        writable: true,
      });
    }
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
  beforeEach(() => {
    clearTransliterationCache();
  });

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

  it("falls back to offline romanization when Google fails", async () => {
    jest
      .spyOn(globalThis, "fetch")
      .mockRejectedValue(new Error("network unavailable"));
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

  it("retries lines individually when Google keeps merging chunks", async () => {
    const fetchSpy = jest
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input) => {
        const url = String(input);
        const query = decodeURIComponent(
          url.slice(url.indexOf("&q=") + "&q=".length),
        );
        if (query.includes("\n")) {
          return {
            ok: true,
            json: async () => [[[null, null, null, "merged"]]],
          } as unknown as Response;
        }
        return {
          ok: true,
          json: async () => [
            [
              [
                null,
                null,
                null,
                query.replace("आज", "aaj").replace("रात", "raat"),
              ],
            ],
          ],
        } as unknown as Response;
      });

    const result = await romanizeLyricsOnline([
      { timeMS: 0, words: [{ timeMS: 0, word: "आज" }] },
      { timeMS: 1000, words: [{ timeMS: 1000, word: "रात" }] },
    ]);

    expect(result).toEqual([
      { timeMS: 0, words: [{ timeMS: 0, word: "aaj" }] },
      { timeMS: 1000, words: [{ timeMS: 1000, word: "raat" }] },
    ]);
    expect(fetchSpy.mock.calls.length).toBeGreaterThan(2);
  });

  it("does not cache transient Google failures", async () => {
    const fetchSpy = jest
      .spyOn(globalThis, "fetch")
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue({
        ok: true,
        json: async () => [[[null, null, null, "aaj"]]],
      } as unknown as Response);

    expect(await romanizeTextOnline("आज")).toBe("aaj");
    expect(await romanizeTextOnline("आज")).toBe("aaj");
    expect(fetchSpy).toHaveBeenCalledTimes(2);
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

  it("uses the online line for single-token synced lyrics", async () => {
    mockGoogle(() => "tum mere ho");
    const lyrics = [
      {
        timeMS: 0,
        words: [{ timeMS: 0, word: "تم میرے ہو" }],
      },
    ];

    expect(await romanizeLyricsOnline(lyrics)).toEqual([
      {
        timeMS: 0,
        words: [{ timeMS: 0, word: "tum mere ho" }],
      },
    ]);
  });

  it("skips blank and Latin lines while keeping them intact", async () => {
    const fetchSpy = jest
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input) => {
        const url = String(input);
        const query = decodeURIComponent(
          url.slice(url.indexOf("&q=") + "&q=".length),
        );
        expect(query).toBe("夢");
        return {
          ok: true,
          json: async () => [[[null, null, null, "Yume"]]],
        } as unknown as Response;
      });

    const result = await romanizeTextOnline("Hello\n\n夢\n\nWorld");

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(result).toBe("Hello\n\nYume\n\nWorld");
  });
});
