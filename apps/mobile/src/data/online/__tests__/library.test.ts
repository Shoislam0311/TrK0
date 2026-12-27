// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import type { LibraryTrack } from "../library";

import {
  buildLibraryGroups,
  libraryTrackToTrk0,
  summarizeDownloadedPlaylists,
} from "../library";

jest.mock("~/db", () => ({ db: {} }));
jest.mock("~/db/schema", () => ({ tracksPlayEvents: {}, tracks: {} }));
jest.mock("../downloads", () => ({ getDownloadedTracks: jest.fn() }));

function track(overrides: Partial<LibraryTrack> = {}): LibraryTrack {
  return {
    id: "yt-abc",
    name: "Song",
    externalId: "abc",
    onlineArtist: "Artist",
    onlineAlbum: "Album",
    onlineGenre: "Pop",
    altArtwork: "https://img/a.jpg",
    duration: 180,
    downloadPath: null,
    source: "youtube",
    ...overrides,
  } as LibraryTrack;
}

describe("libraryTrackToTrk0", () => {
  it("maps stored library fields to a provider track", () => {
    expect(libraryTrackToTrk0(track())).toEqual({
      id: "abc",
      title: "Song",
      artist: "Artist",
      album: "Album",
      durationMs: 180_000,
      thumbnailUrl: "https://img/a.jpg",
      artistId: null,
      albumId: null,
      genre: "Pop",
    });
  });

  it("falls back to stripping the yt prefix and handles missing values", () => {
    expect(
      libraryTrackToTrk0(
        track({
          externalId: null,
          onlineArtist: null,
          onlineGenre: null,
          altArtwork: null,
          duration: 0,
        }),
      ),
    ).toMatchObject({
      id: "abc",
      artist: "",
      durationMs: null,
      thumbnailUrl: null,
      genre: null,
    });
  });
});

describe("buildLibraryGroups", () => {
  it("counts tracks per artist, keeps fallback artwork and sorts by count/name", () => {
    const groups = buildLibraryGroups(
      [
        track({ onlineArtist: "Beta", altArtwork: null }),
        track({ onlineArtist: "Beta", altArtwork: "https://img/b.jpg" }),
        track({ onlineArtist: "Alpha" }),
        track({ onlineArtist: "Gamma", altArtwork: null }),
        track({ onlineArtist: "Alpha", altArtwork: "https://img/a.jpg" }),
        track({ onlineArtist: "  ", altArtwork: "https://img/skip.jpg" }),
      ],
      "artist",
    );
    expect(groups).toEqual([
      { name: "Alpha", trackCount: 2, artwork: "https://img/a.jpg" },
      { name: "Beta", trackCount: 2, artwork: "https://img/b.jpg" },
      { name: "Gamma", trackCount: 1, artwork: null },
    ]);
  });

  it("groups by genre and ignores tracks without one", () => {
    const groups = buildLibraryGroups(
      [
        track({ onlineGenre: "Rock" }),
        track({ onlineGenre: "Pop" }),
        track({ onlineGenre: "Rock", altArtwork: "https://img/r2.jpg" }),
        track({ onlineGenre: null }),
      ],
      "genre",
    );
    expect(groups).toEqual([
      { name: "Rock", trackCount: 2, artwork: "https://img/a.jpg" },
      { name: "Pop", trackCount: 1, artwork: "https://img/a.jpg" },
    ]);
  });
});

describe("summarizeDownloadedPlaylists", () => {
  it("counts only downloaded online tracks and falls back to their artwork", () => {
    const playlists = summarizeDownloadedPlaylists([
      {
        name: "Road Trip",
        artwork: null,
        tracksToPlaylists: [
          {
            track: {
              source: "youtube",
              downloadPath: "file:///a.m4a",
              altArtwork: "https://img/a.jpg",
            },
          },
          {
            track: {
              source: "youtube",
              downloadPath: "file:///b.m4a",
              altArtwork: "https://img/b.jpg",
            },
          },
          {
            track: {
              source: "youtube",
              downloadPath: null,
              altArtwork: "https://img/stream.jpg",
            },
          },
          {
            track: {
              source: "local",
              downloadPath: null,
              altArtwork: "https://img/local.jpg",
            },
          },
        ],
      },
      {
        name: "Cover Art Wins",
        artwork: "https://img/cover.jpg",
        tracksToPlaylists: [
          {
            track: {
              source: "youtube",
              downloadPath: "file:///c.m4a",
              altArtwork: "https://img/c.jpg",
            },
          },
        ],
      },
      {
        name: "Empty",
        artwork: null,
        tracksToPlaylists: [
          {
            track: {
              source: "youtube",
              downloadPath: null,
              altArtwork: "https://img/none.jpg",
            },
          },
        ],
      },
    ]);

    expect(playlists).toEqual([
      {
        id: "Road Trip",
        name: "Road Trip",
        artwork: "https://img/a.jpg",
        trackCount: 2,
      },
      {
        id: "Cover Art Wins",
        name: "Cover Art Wins",
        artwork: "https://img/cover.jpg",
        trackCount: 1,
      },
    ]);
  });
});
