import { isRemovedLyricProvider } from "./constants";

describe("isRemovedLyricProvider", () => {
  it("matches NetEase entries by id, display name or endpoint", () => {
    expect(
      isRemovedLyricProvider({
        id: "builtin-netease",
        name: "LRCLIB",
        endpoint: "https://example.test/",
      }),
    ).toBe(true);
    expect(
      isRemovedLyricProvider({
        id: "custom-1",
        name: "NetEase Cloud Music",
        endpoint: "https://example.test/",
      }),
    ).toBe(true);
    expect(
      isRemovedLyricProvider({
        id: "custom-2",
        name: "Lyrics",
        endpoint: "https://music.163.com/api/search/get",
      }),
    ).toBe(true);
    expect(
      isRemovedLyricProvider({
        id: "builtin-lrclib-word",
        name: "LRCLIB (word-synced)",
        endpoint: "https://lrclib.net/api/search",
      }),
    ).toBe(false);
  });
});
