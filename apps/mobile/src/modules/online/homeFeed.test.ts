// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import {
  homeItemToTrack,
  homeTrackArtist,
  homeTrackDurationMs,
  uniqueTracks,
} from "./homeFeed";

describe("online home feed helpers", () => {
  it("cleans YouTube Music track subtitles into artist names", () => {
    expect(homeTrackArtist("Mariah Carey • 2.6B plays")).toBe("Mariah Carey");
    expect(homeTrackArtist("Song • Oasis • 4:19")).toBe("Oasis");
  });

  it("reads track duration tokens from subtitles", () => {
    expect(homeTrackDurationMs("Oasis • 4:19")).toBe(259_000);
    expect(homeTrackDurationMs("Blur • 1:02:03")).toBe(3_723_000);
    expect(homeTrackDurationMs("Mariah Carey • 2.6B plays")).toBeNull();
    expect(homeTrackDurationMs("Artist • 4:99")).toBeNull();
    expect(homeTrackDurationMs("Artist • 1:99:59")).toBeNull();
    expect(homeTrackDurationMs("Artist • 0:00")).toBeNull();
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
      durationMs: null,
    });
    expect(
      homeItemToTrack({
        id: "fRyhqobl0sk",
        title: "Wonderwall",
        subtitle: "Oasis • 4:19",
        thumbnailUrl: null,
        kind: "track",
        browseId: null,
      }),
    ).toMatchObject({ durationMs: 259_000 });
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
