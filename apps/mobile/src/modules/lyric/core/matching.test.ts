// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import {
  MIN_LYRIC_SCORE,
  cleanTrackTitle,
  extractLyricHeaderFields,
  isAcceptableLyricForTrack,
  isClearlyMismatchedLyric,
  scoreLyricCandidate,
} from "./matching";

const track = {
  name: "Tum Hi Ho",
  artists: ["Arijit Singh"],
  albumName: "Aashiqui 2",
  duration: 262,
};

describe("lyric candidate matching", () => {
  it("scores the same recording well above the threshold", () => {
    const score = scoreLyricCandidate(track, {
      title: 'Tum Hi Ho (From "Aashiqui 2")',
      artist: "Arijit Singh",
      album: "Aashiqui 2 (Original Motion Picture Soundtrack)",
      durationMs: 262_000,
    });
    expect(score).toBeGreaterThan(MIN_LYRIC_SCORE);
  });

  it("rejects a same-title song by another artist", () => {
    expect(
      scoreLyricCandidate(track, {
        title: "Tum Hi Ho",
        artist: "Some Cover Singer",
        durationMs: 262_000,
      }),
    ).toBeLessThan(0);
  });

  it("rejects an unrelated title and artist", () => {
    expect(
      scoreLyricCandidate(track, {
        title: "Shape of You",
        artist: "Ed Sheeran",
        durationMs: 234_000,
      }),
    ).toBeLessThan(0);
  });

  it("ranks the original above a remix even when durations are close", () => {
    const original = scoreLyricCandidate(track, {
      title: 'Tum Hi Ho (From "Aashiqui 2")',
      artist: "Arijit Singh",
      durationMs: 262_000,
    })!;
    const remix = scoreLyricCandidate(track, {
      title: "Tum Hi Ho (Remix)",
      artist: "Arijit Singh",
      durationMs: 237_000,
    })!;
    expect(original).toBeGreaterThan(remix);
    expect(remix).toBeGreaterThanOrEqual(MIN_LYRIC_SCORE);
  });

  it("returns null for opaque custom-provider payloads", () => {
    expect(scoreLyricCandidate(track, {})).toBeNull();
  });

  it("accepts a localized artist name for the same title", () => {
    const score = scoreLyricCandidate(
      {
        name: "Lemon",
        artists: ["Kenshi Yonezu"],
        albumName: "STRAY SHEEP",
        duration: 255,
      },
      {
        title: "Lemon",
        artist: "米津玄師",
        album: "STRAY SHEEP",
        durationMs: 255_883,
      },
    );
    expect(score).toBeGreaterThanOrEqual(MIN_LYRIC_SCORE);
  });

  it("rejects a longer unrelated title containing the requested title", () => {
    expect(
      scoreLyricCandidate(
        { name: "봄날", artists: ["BTS"], duration: 273 },
        {
          title: "어느 봄날",
          artist: "유아이",
          durationMs: 273_000,
        },
      ),
    ).toBeLessThan(0);
  });

  it("flags cached lyrics whose tags belong to a different artist", () => {
    expect(
      isClearlyMismatchedLyric(
        track,
        "[ti:Tum Hi Ho]\n[ar:Some Cover Singer]\n[00:01.00]hello",
      ),
    ).toBe(true);
    expect(
      isClearlyMismatchedLyric(
        track,
        "[ti:Tum Hi Ho]\n[ar:Arijit Singh]\n[00:01.00]hello",
      ),
    ).toBe(false);
  });

  it("does not flag localized titles when the artist matches", () => {
    expect(
      isClearlyMismatchedLyric(
        { name: "Lemon", artists: ["Kenshi Yonezu"] },
        "[ti:レモン]\n[ar:Kenshi Yonezu]\n[00:01.00]hello",
      ),
    ).toBe(false);
  });

  it("matches accented or punctuated artists and localized titles", () => {
    expect(
      isClearlyMismatchedLyric(
        { name: "Halo", artists: ["Beyoncé"] },
        "[ti:Halo]\n[ar:Beyonce]\n[00:01.00]hi",
      ),
    ).toBe(false);
    expect(
      scoreLyricCandidate(
        { name: "Halo", artists: ["Beyoncé"] },
        { title: "Halo", artist: "Beyonce" },
      ),
    ).toBeGreaterThan(0);
    expect(
      scoreLyricCandidate(
        { name: "봄날", artists: ["BTS"] },
        { title: "Spring Day", artist: "방탄소년단" },
      ),
    ).toBeGreaterThan(0);
  });

  it("reads album headers alongside title and artist", () => {
    expect(
      extractLyricHeaderFields(
        "[ti:Tum Hi Ho]\n[ar:Arijit Singh]\n[al:Aashiqui 2]\n[00:01.00]hi",
      ),
    ).toEqual({
      title: "Tum Hi Ho",
      artist: "Arijit Singh",
      album: "Aashiqui 2",
    });
  });

  it("flags cached lyrics with only a clearly different title tag", () => {
    expect(
      isClearlyMismatchedLyric(track, "[ti:Shape of You]\n[00:01.00]hello"),
    ).toBe(true);
    expect(
      isClearlyMismatchedLyric(track, "[ti:Tum Hi Ho]\n[00:01.00]hello"),
    ).toBe(false);
  });

  it("stays conservative for localized or translated titles", () => {
    expect(
      isClearlyMismatchedLyric(
        { name: "Lemon", artists: ["Kenshi Yonezu"] },
        "[ti:レモン]\n[00:01.00]hello",
      ),
    ).toBe(false);
    expect(
      isClearlyMismatchedLyric(
        { name: "봄날", artists: ["BTS"] },
        "[ti:Spring Day]\n[00:01.00]hello",
      ),
    ).toBe(false);
    expect(
      isClearlyMismatchedLyric(
        track,
        "[ti:Another Title]\n[al:Aashiqui 2]\n[00:01.00]hello",
      ),
    ).toBe(false);
  });

  it("uses album headers only when the artist also clearly differs", () => {
    expect(
      isClearlyMismatchedLyric(
        track,
        "[ar:Some Cover Singer]\n[al:Different Album]\n[00:01.00]hello",
      ),
    ).toBe(true);
    expect(
      isClearlyMismatchedLyric(
        track,
        "[ar:Some Cover Singer]\n[al:Aashiqui 2]\n[00:01.00]hello",
      ),
    ).toBe(false);
    expect(
      isClearlyMismatchedLyric(track, "[al:Aashiqui 2]\n[00:01.00]hello"),
    ).toBe(false);
  });

  it("rejects a same-title hit without an artist credit", () => {
    expect(scoreLyricCandidate(track, { title: "Tum Hi Ho" })).toBeLessThan(0);
  });

  it("rejects Chinese lyrics and NetEase credits for a non-CJK track", () => {
    expect(isAcceptableLyricForTrack(track, "[00:01.00] 我愛你")).toBe(false);
    expect(
      isAcceptableLyricForTrack(
        track,
        "[00:00.000] 作词 : Amitabh Bhattacharya\n[00:10.00] Hum tere bin ab reh nahi sakte",
      ),
    ).toBe(false);
    expect(
      isAcceptableLyricForTrack(
        track,
        "[00:10.00] Hum tere bin ab reh nahi sakte",
      ),
    ).toBe(true);
  });

  it("rejects lyrics whose script does not fit the track", () => {
    expect(
      isAcceptableLyricForTrack(
        { name: "봄날", artists: ["BTS"] },
        "[00:01.00] bomnal",
      ),
    ).toBe(false);
    expect(
      isAcceptableLyricForTrack(
        { name: "봄날", artists: ["BTS"] },
        "[00:01.00] 보고 싶다",
      ),
    ).toBe(true);
    expect(
      isAcceptableLyricForTrack(
        { name: "Lemon", artists: ["Kenshi Yonezu"] },
        "[00:01.00] 夢ならばどれほどよかったでしょう",
      ),
    ).toBe(true);
  });

  it("keeps meaningful parenthetical titles and version penalties", () => {
    expect(cleanTrackTitle("Dancing (With You)")).toBe("Dancing (With You)");
    expect(cleanTrackTitle("Song (From Me)")).toBe("Song (From Me)");
    expect(
      scoreLyricCandidate(
        { name: "Lemon", artists: ["Kenshi Yonezu"] },
        { title: "Lemon (Live)", artist: "Kenshi Yonezu" },
      ),
    ).toBeGreaterThan(0);
  });
});
