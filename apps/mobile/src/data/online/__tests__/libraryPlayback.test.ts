// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import type { LibraryTrack } from "../library";

import { playLibraryTracks } from "~/modules/online/libraryPlayback";

const mockSaveOnlineList = jest.fn();
jest.mock("~/data/online/api", () => ({
  saveOnlineList: (...args: unknown[]) => mockSaveOnlineList(...args),
}));

const mockPlayFromList = jest.fn();
jest.mock("~/stores/Playback/actions", () => ({
  PlaybackControls: {
    playFromList: (...args: unknown[]) => mockPlayFromList(...args),
  },
}));

function track(overrides: Partial<LibraryTrack> = {}): LibraryTrack {
  return {
    id: "yt-a",
    name: "Track A",
    externalId: "a",
    onlineArtist: "Artist",
    onlineAlbum: "Album",
    onlineGenre: "Pop",
    altArtwork: "https://img/a.jpg",
    duration: 120,
    downloadPath: null,
    source: "youtube",
    ...overrides,
  } as LibraryTrack;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockSaveOnlineList.mockImplementation(
    async (args: {
      id: string;
      name: string;
      tracks: Array<{ id: string }>;
    }) => ({
      id: args.id,
      name: args.name,
      trackIds: args.tracks.map((entry) => `yt-${entry.id}`),
    }),
  );
  mockPlayFromList.mockResolvedValue(undefined);
});

describe("playLibraryTracks", () => {
  it("saves mapped tracks and starts at the requested row", async () => {
    await playLibraryTracks(
      "online:group:artist:Artist",
      "Artist",
      [
        track(),
        track({
          id: "yt-b",
          externalId: "b",
          name: "Track B",
          duration: 0,
          onlineArtist: null,
          onlineGenre: null,
          altArtwork: null,
        }),
      ],
      "yt-b",
    );

    expect(mockSaveOnlineList).toHaveBeenCalledWith({
      id: "online:group:artist:Artist",
      name: "Artist",
      tracks: [
        {
          id: "a",
          title: "Track A",
          artist: "Artist",
          album: "Album",
          genre: "Pop",
          durationMs: 120_000,
          thumbnailUrl: "https://img/a.jpg",
          artistId: null,
          albumId: null,
        },
        {
          id: "b",
          title: "Track B",
          artist: "",
          album: "Album",
          genre: null,
          durationMs: null,
          thumbnailUrl: null,
          artistId: null,
          albumId: null,
        },
      ],
    });
    expect(mockPlayFromList).toHaveBeenCalledWith({
      source: { type: "playlist", id: "online:group:artist:Artist" },
      trackId: "yt-b",
    });
  });

  it("falls back to the first track when the start id is missing", async () => {
    await playLibraryTracks("list", "List", [track()], "yt-missing");
    expect(mockPlayFromList).toHaveBeenCalledWith({
      source: { type: "playlist", id: "list" },
      trackId: "yt-a",
    });
  });

  it("does nothing for an empty track list", async () => {
    await playLibraryTracks("list", "List", [], "yt-a");
    expect(mockSaveOnlineList).not.toHaveBeenCalled();
    expect(mockPlayFromList).not.toHaveBeenCalled();
  });
});
