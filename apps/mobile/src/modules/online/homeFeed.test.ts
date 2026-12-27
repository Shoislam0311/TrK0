// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import {
  FALLBACK_FEEDS,
  homeItemMediaType,
  homeItemsToTracks,
  homeItemToTrack,
  homeTrackArtist,
  homeTrackDurationMs,
  quickPickShelfIndex,
  uniqueTracks,
} from "./homeFeed";

describe("online home feed helpers", () => {
  it("cleans YouTube Music track subtitles into artist names", () => {
    expect(homeTrackArtist("Mariah Carey • 2.6B plays")).toBe("Mariah Carey");
    expect(homeTrackArtist("Song • Oasis • 4:19")).toBe("Oasis");
    expect(homeTrackArtist("Video • 1:02")).toBe("");
    expect(homeTrackArtist("Artist • 2.6B plays • 4:19")).toBe("Artist");
    expect(homeTrackArtist("")).toBe("");
  });

  it("reads track duration tokens from subtitles", () => {
    expect(homeTrackDurationMs("Oasis • 4:19")).toBe(259_000);
    expect(homeTrackDurationMs("Blur • 1:02:03")).toBe(3_723_000);
    expect(homeTrackDurationMs("Blur • 01:02:03")).toBe(3_723_000);
    expect(homeTrackDurationMs("Mariah Carey • 2.6B plays")).toBeNull();
    expect(homeTrackDurationMs("Artist • 4:99")).toBeNull();
    expect(homeTrackDurationMs("Artist • 1:99:59")).toBeNull();
    expect(homeTrackDurationMs("Artist • 0:00")).toBeNull();
    expect(homeTrackDurationMs("Artist • 4:19")).toBe(259_000);
    expect(homeTrackDurationMs("Artist • (4:19)")).toBeNull();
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

  it("keeps every fallback shelf query non-empty and unique", () => {
    const ids = FALLBACK_FEEDS.map((entry) => entry.id);
    const queries = FALLBACK_FEEDS.map((entry) => entry.query);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(queries).size).toBe(queries.length);
    expect(FALLBACK_FEEDS.some((entry) => entry.id === "top")).toBe(true);
    for (const entry of FALLBACK_FEEDS) {
      expect(entry.query.trim().length).toBeGreaterThan(0);
      expect(entry.labelKey.startsWith("feat.online.")).toBe(true);
    }
  });

  it("extracts only playable tracks from a section", () => {
    const tracks = homeItemsToTracks([
      {
        id: "5U5Ru0nTiUM",
        title: "Tere Liye",
        subtitle: "Atif Aslam, Shreya Ghoshal & Sachin Gupta",
        thumbnailUrl: null,
        kind: "track",
        browseId: null,
      },
      {
        id: "MPREb_Doorie",
        title: "Doorie",
        subtitle: "2006",
        thumbnailUrl: null,
        kind: "album",
        browseId: "MPREb_Doorie",
      },
    ]);
    expect(tracks).toHaveLength(1);
    expect(tracks[0]).toMatchObject({
      id: "5U5Ru0nTiUM",
      artist: "Atif Aslam, Shreya Ghoshal & Sachin Gupta",
    });
  });

  it("maps shelf item kinds to media types", () => {
    expect(homeItemMediaType("album")).toBe("album");
    expect(homeItemMediaType("artist")).toBe("artist");
    expect(homeItemMediaType("playlist")).toBe("playlist");
    expect(homeItemMediaType("browse")).toBe("playlist");
  });

  it("finds the first sufficiently-sized all-track shelf for Quick picks", () => {
    const item = (kind: string) => ({ kind });
    expect(quickPickShelfIndex([])).toBe(-1);
    expect(
      quickPickShelfIndex([
        { items: [item("playlist"), item("playlist"), item("playlist")] },
        { items: [item("track"), item("track")] },
        { items: [item("track"), item("track"), item("track")] },
        { items: [item("track"), item("track"), item("track")] },
      ]),
    ).toBe(2);
    expect(
      quickPickShelfIndex([
        { items: [item("track"), item("track"), item("playlist")] },
      ]),
    ).toBe(-1);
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
    expect(uniqueTracks([track(""), track("c")]).map((t) => t.id)).toEqual([
      "c",
    ]);
  });

  it("converts, dedupes and drops non-track section items", () => {
    const tracks = homeItemsToTracks([
      {
        id: "v1",
        title: "Song 1",
        subtitle: "Artist • 3:10",
        thumbnailUrl: null,
        kind: "track",
        browseId: null,
      },
      {
        id: "v1",
        title: "Song 1 duplicate",
        subtitle: "Artist • 3:10",
        thumbnailUrl: null,
        kind: "track",
        browseId: null,
      },
      {
        id: "PL1",
        title: "Playlist",
        subtitle: "Artist",
        thumbnailUrl: null,
        kind: "playlist",
        browseId: "VLPL1",
      },
      {
        id: "v2",
        title: "Song 2",
        subtitle: "Other Artist • 4:00",
        thumbnailUrl: null,
        kind: "track",
        browseId: null,
      },
    ]);
    expect(tracks.map((track) => track.id)).toEqual(["v1", "v2"]);
    expect(tracks[0]).toMatchObject({
      artist: "Artist",
      durationMs: 190_000,
    });
  });
});
