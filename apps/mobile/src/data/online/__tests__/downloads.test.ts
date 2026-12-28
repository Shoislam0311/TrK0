// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import type { Track } from "~/data/track/types";

import {
  deleteDownloadedTrack,
  downloadOnlineTrack,
  downloadOnlineTracks,
  getDownloadedTracks,
} from "../downloads";

const mockResolveDownloadStream = jest.fn();
const mockDownloadBestTrack = jest.fn();
const mockEmbedLyrics = jest.fn();
jest.mock("@trk0/core", () => ({
  resolveDownloadStream: (...args: unknown[]) =>
    mockResolveDownloadStream(...args),
  downloadBestTrack: (...args: unknown[]) => mockDownloadBestTrack(...args),
  embedLyrics: (...args: unknown[]) => mockEmbedLyrics(...args),
}));

const mockGetTrack = jest.fn();
jest.mock("~/data/track/api", () => ({
  getTrack: (...args: unknown[]) => mockGetTrack(...args),
}));

let mockPrefer320 = true;
jest.mock("~/stores/Preference/store", () => ({
  preferenceStore: { getState: () => ({ prefer320: mockPrefer320 }) },
}));

const mockGetOrFetchTrackLyrics = jest.fn();
jest.mock("~/modules/lyric/helpers/fetchTrackLyrics", () => ({
  getOrFetchTrackLyrics: (...args: unknown[]) =>
    mockGetOrFetchTrackLyrics(...args),
}));

jest.mock("drizzle-orm", () => ({
  eq: jest.fn(() => ({})),
}));

jest.mock("~/db/schema", () => ({
  tracks: {
    id: { name: "id" },
    downloadPath: { name: "downloadPath" },
    source: { name: "source" },
    name: { name: "name" },
  },
}));

let capturedSet: Record<string, unknown> | undefined;
const mockUpdate = jest.fn();
const mockFindMany = jest.fn();
jest.mock("~/db", () => ({
  db: {
    update: (...args: unknown[]) => mockUpdate(...args),
    query: {
      tracks: {
        findMany: (...args: unknown[]) => mockFindMany(...args),
      },
    },
  },
}));

type MockFileEntry = { size: number | null; exists: boolean };
const mockFiles = new Map<string, MockFileEntry>();
(globalThis as { __mockFiles?: Map<string, MockFileEntry> }).__mockFiles =
  mockFiles;

jest.mock("expo-file-system", () => {
  class MockDirectory {
    uri: string;
    exists = false;
    create = jest.fn();
    constructor(uri: string) {
      this.uri = uri;
    }
  }
  class MockFile {
    uri: string;
    constructor(uri: string) {
      this.uri = uri;
    }
    get size() {
      return (
        (
          globalThis as { __mockFiles?: Map<string, MockFileEntry> }
        ).__mockFiles?.get(this.uri)?.size ?? null
      );
    }
    get exists() {
      return (
        (
          globalThis as { __mockFiles?: Map<string, MockFileEntry> }
        ).__mockFiles?.get(this.uri)?.exists ?? false
      );
    }
    delete = jest.fn(() => {
      (
        globalThis as { __mockFiles?: Map<string, MockFileEntry> }
      ).__mockFiles?.delete(this.uri);
    });
  }
  return {
    Directory: MockDirectory,
    File: MockFile,
    Paths: {
      document: "file:///app/documents",
      join: (...parts: string[]) => parts.join("/"),
    },
  };
});

function track(overrides: Partial<Track> = {}): Track {
  return {
    id: "yt-abc123",
    name: "Test Song",
    externalId: "abc123",
    onlineArtist: "Test Artist",
    onlineAlbum: "Test Album",
    onlineGenre: null,
    artists: null,
    duration: 180,
    downloadPath: null,
    format: null,
    bitrate: null,
    size: 0,
    ...overrides,
  } as Track;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockFiles.clear();
  capturedSet = undefined;
  mockPrefer320 = true;
  mockUpdate.mockImplementation(() => ({
    set: (values: Record<string, unknown>) => {
      capturedSet = values;
      return { where: jest.fn().mockResolvedValue(undefined) };
    },
  }));
  mockGetTrack.mockImplementation(async (id: string) =>
    track({ id, externalId: id.replace(/^yt-/, "") }),
  );
  mockResolveDownloadStream.mockResolvedValue({
    trackId: "abc123",
    url: "https://media.example/stream",
    mimeType: "audio/mp4",
    bitrateKbps: 320,
    expiresInSeconds: 240,
    source: "jiosaavn",
    genre: "Pop",
  });
  mockDownloadBestTrack.mockImplementation(async (id: string) => ({
    trackId: id,
    path: `/app/documents/downloads/${id}.m4a`,
    bytes: 1234,
    source: "jiosaavn",
  }));
  mockEmbedLyrics.mockResolvedValue(undefined);
  mockGetOrFetchTrackLyrics.mockResolvedValue(null);
});

describe("downloadOnlineTrack", () => {
  it("downloads, embeds lyrics, records metadata and returns the stored file", async () => {
    const destPath = "file:///app/documents/downloads/abc123.m4a";
    mockFiles.set(destPath, { size: 2222, exists: true });
    mockGetOrFetchTrackLyrics.mockResolvedValue("[00:01.00]lyrics");

    const result = await downloadOnlineTrack("yt-abc123");

    expect(mockGetTrack).toHaveBeenCalledWith("yt-abc123");
    expect(mockResolveDownloadStream).toHaveBeenCalledWith(
      "abc123",
      "Test Song",
      "Test Artist",
      180_000,
      false,
      true,
      null,
    );
    expect(mockDownloadBestTrack).toHaveBeenCalledWith(
      "abc123",
      "Test Song",
      "Test Artist",
      180_000,
      false,
      true,
      "/app/documents/downloads/abc123.m4a",
      null,
    );
    expect(mockEmbedLyrics).toHaveBeenCalledWith(
      "/app/documents/downloads/abc123.m4a",
      "[00:01.00]lyrics",
    );
    expect(capturedSet).toEqual({
      downloadPath: destPath,
      size: 2222,
      format: "audio/mp4",
      bitrate: 320_000,
      onlineGenre: "Pop",
    });
    expect(result).toEqual({
      trackId: "yt-abc123",
      path: "/app/documents/downloads/abc123.m4a",
      bytes: 2222,
    });
  });

  it("dedupes concurrent downloads of the same track", async () => {
    let resolveDownload!: (value: {
      trackId: string;
      path: string;
      bytes: number;
      source: string;
    }) => void;
    mockDownloadBestTrack.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveDownload = resolve;
        }),
    );

    const first = downloadOnlineTrack("yt-dedupe");
    const second = downloadOnlineTrack("yt-dedupe");
    expect(second).toBe(first);
    try {
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(mockGetTrack).toHaveBeenCalledTimes(1);
      expect(mockResolveDownloadStream).toHaveBeenCalledTimes(1);
      expect(mockDownloadBestTrack).toHaveBeenCalledTimes(1);
    } finally {
      resolveDownload({
        trackId: "dedupe",
        path: "/app/documents/downloads/dedupe.m4a",
        bytes: 4321,
        source: "jiosaavn",
      });
    }
    await expect(first).resolves.toMatchObject({ bytes: 4321 });
    await expect(second).resolves.toMatchObject({ bytes: 4321 });

    // A later retry starts a fresh download.
    mockDownloadBestTrack.mockResolvedValue({
      trackId: "dedupe",
      path: "/app/documents/downloads/dedupe.m4a",
      bytes: 4321,
      source: "jiosaavn",
    });
    await downloadOnlineTrack("yt-dedupe");
    expect(mockDownloadBestTrack).toHaveBeenCalledTimes(2);
  });

  it("maps resolved MIME types to file extensions", async () => {
    const cases: Array<[string, string]> = [
      ["audio/mpeg", ".mp3"],
      ["audio/webm; codecs=opus", ".webm"],
      ["audio/flac", ".flac"],
      ["audio/ogg", ".ogg"],
      ["audio/unknown", ".m4a"],
    ];
    for (const [index, [mimeType, expectedExt]] of cases.entries()) {
      const id = `case${index}`;
      mockGetTrack.mockResolvedValueOnce(
        track({ id: `yt-${id}`, externalId: id }),
      );
      mockResolveDownloadStream.mockResolvedValueOnce({
        trackId: id,
        url: "https://media.example/stream",
        mimeType,
        bitrateKbps: null,
        expiresInSeconds: null,
        source: "soundcloud",
        genre: null,
      });
      mockDownloadBestTrack.mockResolvedValueOnce({
        trackId: id,
        path: `/app/documents/downloads/${id}${expectedExt}`,
        bytes: 100,
        source: "soundcloud",
      });

      await downloadOnlineTrack(`yt-${id}`);

      expect(mockDownloadBestTrack).toHaveBeenLastCalledWith(
        id,
        "Test Song",
        "Test Artist",
        180_000,
        false,
        true,
        `/app/documents/downloads/${id}${expectedExt}`,
        null,
      );
    }
  });

  it("keeps a completed download when lyrics lookup or embedding fails", async () => {
    mockGetOrFetchTrackLyrics.mockRejectedValue(new Error("network"));
    await expect(downloadOnlineTrack("yt-abc123")).resolves.toMatchObject({
      trackId: "yt-abc123",
    });
    expect(mockEmbedLyrics).not.toHaveBeenCalled();

    mockGetOrFetchTrackLyrics.mockResolvedValue("[00:01.00]lyrics");
    mockEmbedLyrics.mockRejectedValue(new Error("unsupported container"));
    await expect(downloadOnlineTrack("yt-abc123")).resolves.toMatchObject({
      trackId: "yt-abc123",
    });
    expect(capturedSet).toMatchObject({
      downloadPath: "file:///app/documents/downloads/abc123.m4a",
    });
  });

  it("rejects tracks without a provider id", async () => {
    mockGetTrack.mockResolvedValueOnce(
      track({ id: "yt-noid", externalId: null }),
    );
    await expect(downloadOnlineTrack("yt-noid")).rejects.toThrow(
      "Track is not downloadable.",
    );
    expect(mockResolveDownloadStream).not.toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled();
  });
});

describe("downloadOnlineTracks", () => {
  it("counts downloaded, skipped, failed and missing ids", async () => {
    const failedId = "fail";
    mockFindMany.mockResolvedValue([
      { id: "yt-a", downloadPath: null },
      { id: "yt-b", downloadPath: "file:///app/documents/downloads/b.m4a" },
      { id: `yt-${failedId}`, downloadPath: null },
    ]);
    mockDownloadBestTrack.mockImplementation(async (id: string) => {
      if (id === failedId) throw new Error("download failed");
      return {
        trackId: id,
        path: `/app/documents/downloads/${id}.m4a`,
        bytes: 1234,
        source: "jiosaavn",
      };
    });

    const result = await downloadOnlineTracks([
      "yt-a",
      "yt-b",
      "yt-missing",
      `yt-${failedId}`,
      "yt-a",
    ]);

    expect(mockFindMany).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ downloaded: 1, skipped: 1, failed: 2 });
    expect(mockDownloadBestTrack).toHaveBeenCalledTimes(2);
  });

  it("returns zero counts and skips the DB for an empty list", async () => {
    await expect(downloadOnlineTracks([])).resolves.toEqual({
      downloaded: 0,
      skipped: 0,
      failed: 0,
    });
    expect(mockFindMany).not.toHaveBeenCalled();
  });
});

describe("getDownloadedTracks / deleteDownloadedTrack", () => {
  it("returns the downloaded track query", async () => {
    const rows = [{ id: "yt-a", downloadPath: "file:///a.m4a" }];
    mockFindMany.mockResolvedValue(rows);
    await expect(getDownloadedTracks()).resolves.toBe(rows);
  });

  it("deletes the file and clears download metadata", async () => {
    const path = "file:///app/documents/downloads/abc123.m4a";
    mockFiles.set(path, { size: 2222, exists: true });
    mockGetTrack.mockResolvedValueOnce(
      track({ downloadPath: path, format: "audio/mp4", bitrate: 320000 }),
    );

    await deleteDownloadedTrack("yt-abc123");

    expect(mockFiles.has(path)).toBe(false);
    expect(capturedSet).toEqual({
      downloadPath: null,
      format: null,
      bitrate: null,
      size: 0,
    });
  });

  it("clears download metadata even when the file is already gone", async () => {
    mockGetTrack.mockResolvedValueOnce(
      track({ downloadPath: "file:///missing.m4a" }),
    );

    await expect(deleteDownloadedTrack("yt-abc123")).resolves.toBeUndefined();
    expect(capturedSet).toMatchObject({ downloadPath: null, size: 0 });
  });
});
