// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { homeItemToTrack, homeTrackArtist, uniqueTracks } from "./homeFeed";

describe("online home feed helpers", () => {
  it("cleans YouTube Music track subtitles into artist names", () => {
    expect(homeTrackArtist("Mariah Carey • 2.6B plays")).toBe("Mariah Carey");
    expect(homeTrackArtist("Song • Oasis • 4:19")).toBe("Oasis");
  });

  it("converts only playable track home items", () => {
    expect(
      homeItemToTrack({
        id: "fRyhqobl0sk",
        title: "All I Want for Christmas Is You",
        subtitle: "Mariah Carey • 2.6B plays",
        thumbnailUrl: "https://img/a.jpg",
        kind: "track",
        browseId: null,
      }),
    ).toMatchObject({
      id: "fRyhqobl0sk",
      title: "All I Want for Christmas Is You",
      artist: "Mariah Carey",
    });
    expect(
      homeItemToTrack({
        id: "PL1",
        title: "Morning sunshine",
        subtitle: "Shania Twain",
        thumbnailUrl: null,
        kind: "playlist",
        browseId: "VLPL1",
      }),
    ).toBeNull();
  });

  it("deduplicates tracks while keeping order", () => {
    const track = (id: string) => ({
      id,
      title: id,
      artist: "",
      album: null,
      durationMs: null,
      thumbnailUrl: null,
      artistId: null,
      albumId: null,
      genre: null,
    });
    expect(
      uniqueTracks([track("a"), track("b"), track("a")]).map((t) => t.id),
    ).toEqual(["a", "b"]);
  });
});
