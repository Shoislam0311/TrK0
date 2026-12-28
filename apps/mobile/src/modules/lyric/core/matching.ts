// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { normalizeLyricsText } from "../helpers/parser";

/** Track metadata used to reject mismatched provider search hits. */
export type LyricMatchTrack = {
  name: string;
  artists?: string[] | null;
  albumName?: string | null;
  /** Duration in seconds. */
  duration?: number | null;
};

export type LyricMatchCandidate = {
  title?: string | null;
  artist?: string | null;
  album?: string | null;
  durationMs?: number | null;
};

/** Scores below this are treated as "not the same recording". */
export const MIN_LYRIC_SCORE = 50;

const VERSION_WORDS = new Set([
  "remix",
  "remixed",
  "live",
  "cover",
  "acoustic",
  "instrumental",
  "karaoke",
  "slowed",
  "reverb",
  "sped",
  "nightcore",
  "lofi",
  "edit",
  "demo",
  "unplugged",
  "teaser",
  "clip",
  "mix",
  "japanese",
  "english",
  "korean",
  "chinese",
  "spanish",
  "version",
  "ver",
  "inst",
]);

/** Version words that mean a different recording, not just a localized title. */
const RECORDING_VARIANT_WORDS = new Set([
  "remix",
  "remixed",
  "live",
  "cover",
  "acoustic",
  "instrumental",
  "karaoke",
  "slowed",
  "reverb",
  "sped",
  "nightcore",
  "lofi",
  "edit",
  "demo",
  "unplugged",
  "teaser",
  "clip",
  "inst",
]);

const NOISE_WORDS = new Set([
  "official",
  "video",
  "videos",
  "audio",
  "lyric",
  "lyrics",
  "visualizer",
  "visualiser",
  "music",
  "mv",
  "hd",
  "4k",
  "full",
  "song",
  "track",
  "single",
  "ep",
  "from",
  "ost",
  "soundtrack",
  "feat",
  "ft",
  "featuring",
  "topic",
  "color",
  "coded",
  "closed",
  "caption",
  "captions",
]);

const BRACKET_NOISE_CONTENT =
  /(official|video|audio|lyric|visual|music\s*video|\bmv\b|\bm\/v\b|\bhd\b|\b4k\b|full\s*(?:song|video)|from\s+(?:the\s+)?(?:original|motion\s+picture|soundtrack|film|series|movie)|from\s+["“‘]|feat\b|ft\.|featuring|with\s+(?:feat|ft|featuring)|prod\.|remaster|topic|color\s*coded|closed\s*caption|subtitles?)/i;

const TRAILING_NOISE =
  /\s*[-–—|]\s*(?:official\s+(?:music\s+)?video|official\s+audio|lyric\s+video|visuali[sz]er|audio|m\/v)\s*$/i;

const NonLatinLettersRegex =
  /[\u0370-\u052f\u0530-\u058f\u0590-\u08ff\u0900-\u0dff\u0e00-\u0eff\u0f00-\u0fff\u1000-\u109f\u10a0-\u10ff\u1100-\u11ff\u1200-\u139f\u1780-\u17ff\u3040-\u30ff\u3130-\u318f\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af\uf900-\ufaff\ufb50-\ufdff\ufe70-\ufeff\uff66-\uff9f]/;

const AccentFold: Record<string, string> = {
  á: "a",
  à: "a",
  â: "a",
  ä: "a",
  ã: "a",
  å: "a",
  ā: "a",
  é: "e",
  è: "e",
  ê: "e",
  ë: "e",
  ē: "e",
  í: "i",
  ì: "i",
  î: "i",
  ï: "i",
  ī: "i",
  ó: "o",
  ò: "o",
  ô: "o",
  ö: "o",
  õ: "o",
  ō: "o",
  ú: "u",
  ù: "u",
  û: "u",
  ü: "u",
  ū: "u",
  ñ: "n",
  ç: "c",
  ß: "ss",
  š: "s",
  ž: "z",
  ć: "c",
  č: "c",
  ś: "s",
  ź: "z",
  ż: "z",
  ń: "n",
  ł: "l",
  ą: "a",
  ę: "e",
  ő: "o",
  ű: "u",
  ğ: "g",
  ş: "s",
  ı: "i",
};

function foldLatin(text: string) {
  let out = "";
  for (const char of text) out += AccentFold[char] ?? char;
  return out;
}

/** Lowercased word tokens that keep non-Latin letters intact. */
export function matchWords(text: string) {
  const normalized = foldLatin(text.toLowerCase())
    .replace(/['’`]/g, "")
    .replace(
      /[.,!?;:"“”‘’()\[\]{}<>《》「」『』【】\-–—_/\\|&+~*#@^%$=•·।॥،؛؟…]/g,
      " ",
    )
    .replace(/\s+/g, " ")
    .trim();
  return normalized ? normalized.split(" ") : [];
}

/** Strip media noise from titles so search endpoints and scoring see the song name. */
export function cleanTrackTitle(title: string) {
  const original = title.trim();
  const cleaned = original
    .replace(/\s*[([{]([^)\]}]*)[)\]}]\s*/g, (match, inner: string) =>
      BRACKET_NOISE_CONTENT.test(inner) ? " " : match,
    )
    .replace(TRAILING_NOISE, "")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || original;
}

/** Strip YouTube auto-generated artist suffixes (e.g. "Artist - Topic"). */
export function cleanArtistName(name: string) {
  return (
    name
      .replace(/\s*[-–—]\s*topic\s*$/i, "")
      .replace(/\s+/g, " ")
      .trim() || name.trim()
  );
}

function uniqueWords(words: string[]) {
  return [...new Set(words)];
}

function compactText(words: string[]) {
  return words.join("");
}

function contentWords(words: string[]) {
  const filtered = words.filter((word) => !NOISE_WORDS.has(word));
  return filtered.length > 0 ? filtered : words;
}

function sharedWords(a: string[], b: string[]) {
  const set = new Set(b);
  return a.filter((word) => set.has(word)).length;
}

function overlapF1(query: string[], candidate: string[]) {
  if (query.length === 0 || candidate.length === 0) return 0;
  const matched = sharedWords(query, candidate);
  if (matched === 0) return 0;
  const precision = matched / candidate.length;
  const recall = matched / query.length;
  return (2 * precision * recall) / (precision + recall);
}

function artistScriptDiffers(trackArtist: string, candidateArtist: string) {
  return (
    NonLatinLettersRegex.test(trackArtist) !==
    NonLatinLettersRegex.test(candidateArtist)
  );
}

/** Lowercased word tokens of a title after cleaning media noise. */
function titleTokens(title: string) {
  return uniqueWords(matchWords(cleanTrackTitle(title)));
}

/** True when the candidate title adds a recording variant absent from the track title. */
export function titleHasUnexpectedRecordingVariant(
  trackTitle: string,
  candidateTitle: string,
) {
  const requested = new Set(titleTokens(trackTitle));
  for (const word of titleTokens(candidateTitle)) {
    if (RECORDING_VARIANT_WORDS.has(word) && !requested.has(word)) return true;
  }
  return false;
}

/** True when the text contains letters from a non-Latin script. */
export function hasNonLatinLetters(text: string) {
  return NonLatinLettersRegex.test(text);
}

const LatinLettersRegex = /[A-Za-z\u00c0-\u024f\u1e00-\u1eff\u0100-\u017f]/;
const HanLettersRegex = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
const KanaOrHangulRegex = /[\u3040-\u30ff\uac00-\ud7af]/;

/**
 * True when the lyric script does not fit the track metadata: Latin-only
 * lyrics for a non-Latin-titled track (transliteration/translation), or
 * Han-only lyrics for a track whose metadata has no CJK characters (a Chinese
 * mismatch or translation).
 */
export function isWrongScriptLyric(track: LyricMatchTrack, lyricText: string) {
  if (NonLatinLettersRegex.test(track.name)) {
    if (
      !NonLatinLettersRegex.test(lyricText) &&
      LatinLettersRegex.test(lyricText)
    ) {
      return true;
    }
  }
  const metadata = [
    track.name,
    ...(track.artists ?? []),
    track.albumName ?? "",
  ].join(" ");
  const metadataHasCjk =
    HanLettersRegex.test(metadata) || KanaOrHangulRegex.test(metadata);
  if (!metadataHasCjk && HanLettersRegex.test(lyricText)) {
    if (!KanaOrHangulRegex.test(lyricText)) return true;
  }
  return false;
}

/** NetEase inserted timestamped Chinese credit lines (e.g. `作词 : ...`). */
export function hasChineseProviderCredits(lyricText: string) {
  return /(?:作词|作曲|编曲|制作人)\s+:\s/.test(lyricText);
}

/** True when fetched or cached lyrics pass metadata and script validation. */
export function isAcceptableLyricForTrack(
  track: LyricMatchTrack,
  lyricText: string,
) {
  if (!lyricText.trim()) return false;
  // Raw serialized documents that cannot produce any lyrics must never be
  // shown as a plain string (e.g. YAML with no timed lines or no plain block).
  if (lyricText.includes("version:") && !normalizeLyricsText(lyricText)) {
    return false;
  }
  if (hasChineseProviderCredits(lyricText)) return false;
  if (isClearlyMismatchedLyric(track, lyricText)) return false;
  if (isWrongScriptLyric(track, lyricText)) return false;
  return true;
}

/**
 * Scores a provider candidate against the requested track. Returns `null`
 * when the candidate has no recognizable title to compare; `-1000` when the
 * title or credited artist clearly belongs to another track.
 */
export function scoreLyricCandidate(
  track: LyricMatchTrack,
  candidate: LyricMatchCandidate,
): number | null {
  const candidateTitle = candidate.title?.trim();
  if (!candidateTitle) return null;

  const queryTitle = contentWords(
    uniqueWords(matchWords(cleanTrackTitle(track.name))),
  );
  const candTitle = contentWords(
    uniqueWords(matchWords(cleanTrackTitle(candidateTitle))),
  );
  if (queryTitle.length === 0 || candTitle.length === 0) return null;

  const usefulCandTitle = candTitle.filter(
    (word) => !VERSION_WORDS.has(word) || queryTitle.includes(word),
  );
  const matchedTitleWords = sharedWords(queryTitle, usefulCandTitle);
  const queryCoverage = matchedTitleWords / queryTitle.length;
  const candCoverage = matchedTitleWords / usefulCandTitle.length;

  const trackArtistText = (track.artists ?? [])
    .map(cleanArtistName)
    .filter(Boolean)
    .join(" ");
  const candidateArtistText = candidate.artist
    ? cleanArtistName(candidate.artist)
    : "";
  const queryArtist = contentWords(uniqueWords(matchWords(trackArtistText)));
  const candArtist = contentWords(uniqueWords(matchWords(candidateArtistText)));
  const crossScriptArtist =
    queryArtist.length > 0 &&
    candArtist.length > 0 &&
    sharedWords(queryArtist, candArtist) === 0 &&
    artistScriptDiffers(trackArtistText, candidateArtistText);

  // This also rejects unrelated songs that only share one common word, or a
  // longer song whose title merely contains the requested short title.
  // Localized titles with a cross-script artist (e.g. "봄날" by BTS vs
  // "Spring Day" by 방탄소년단) are the same song, so keep them.
  if (queryCoverage < 0.6 || candCoverage < 0.55) {
    // A localized/translated title shares no words at all; a longer title
    // that merely contains the requested title still has partial overlap and
    // must be rejected.
    if (crossScriptArtist && matchedTitleWords === 0) return 60;
    return -1000;
  }

  let score =
    Math.round(overlapF1(queryTitle, usefulCandTitle) * 140) +
    Math.round(queryCoverage * 25);
  if (queryCoverage === 1 && candCoverage === 1) {
    score += 20;
  }

  let artistMatched = false;
  if (queryArtist.length > 0) {
    // A same-title hit without an artist credit can't be confirmed as the
    // same recording, so don't trust it over a credited match.
    if (candArtist.length === 0) return -1000;
    const shared = sharedWords(queryArtist, candArtist);
    const compactMatch =
      shared === 0 &&
      compactText(queryArtist).length > 0 &&
      compactText(queryArtist) === compactText(candArtist);
    artistMatched = shared > 0 || compactMatch;
    if (!artistMatched) {
      // Same-title covers by another Latin-script artist are the common
      // mismatch source. Cross-script names are often the same artist
      // localized (e.g. "Kenshi Yonezu" vs "米津玄師"), so only penalize them.
      if (!artistScriptDiffers(trackArtistText, candidateArtistText)) {
        return -1000;
      }
      score -= 25;
    } else {
      score += compactMatch
        ? 40
        : Math.round(overlapF1(queryArtist, candArtist) * 40);
    }
  }

  const querySet = new Set(queryTitle);
  for (const word of candTitle) {
    if (!querySet.has(word) && VERSION_WORDS.has(word)) score -= 35;
  }

  if (track.albumName && candidate.album) {
    const albumOverlap = overlapF1(
      uniqueWords(matchWords(track.albumName)),
      uniqueWords(matchWords(candidate.album)),
    );
    score += Math.round(albumOverlap * 10);
  }

  if (
    track.duration != null &&
    track.duration > 0 &&
    candidate.durationMs != null &&
    candidate.durationMs > 0
  ) {
    const delta = Math.abs(track.duration * 1000 - candidate.durationMs);
    if (delta <= 3000) score += 20;
    else if (delta <= 8000) score += 10;
    else if (delta <= 20000) score -= 10;
    else score -= 40;
  }

  return score;
}

export function extractLyricHeaderFields(lyricText: string) {
  let title: string | null = null;
  let artist: string | null = null;
  let album: string | null = null;
  for (const line of lyricText.split(/\r?\n/).slice(0, 40)) {
    const match = line.match(/^\[(ti|ar|al|title|artist|album):([^\]]*)\]/i);
    if (!match) {
      if (/^\s*\[\d/.test(line)) break;
      continue;
    }
    const key = match[1]!.toLowerCase();
    const value = match[2]!.trim();
    if (!value) continue;
    if (key === "ti" || key === "title") title ??= value;
    else if (key === "ar" || key === "artist") artist ??= value;
    else album ??= value;
  }
  return { title, artist, album };
}

function sameScript(a: string, b: string) {
  return NonLatinLettersRegex.test(a) === NonLatinLettersRegex.test(b);
}

function albumClearlyMatches(
  trackAlbum: string | null | undefined,
  album: string,
) {
  if (!trackAlbum) return false;
  const trackWords = contentWords(uniqueWords(matchWords(trackAlbum)));
  const albumWords = contentWords(uniqueWords(matchWords(album)));
  return (
    trackWords.length > 0 &&
    albumWords.length > 0 &&
    sharedWords(trackWords, albumWords) > 0
  );
}

/** True when embedded LRC title/artist/album tags clearly belong to another song. */
export function isClearlyMismatchedLyric(
  track: LyricMatchTrack,
  lyricText: string,
) {
  const { title, artist, album } = extractLyricHeaderFields(lyricText);
  if (!title && !artist) return false;

  const trackTitleText = cleanTrackTitle(track.name);
  const trackArtistText = (track.artists ?? [])
    .map(cleanArtistName)
    .filter(Boolean)
    .join(" ");
  const candidateArtistText = artist ? cleanArtistName(artist) : "";
  const queryArtist = contentWords(uniqueWords(matchWords(trackArtistText)));
  const candArtist = contentWords(uniqueWords(matchWords(candidateArtistText)));

  // Matching (or cross-script) artists mean the title may just be localized or
  // translated (e.g. a Korean title with an English LRC header), so don't flag
  // those on title/album differences alone.
  const artistsMatch =
    queryArtist.length > 0 &&
    candArtist.length > 0 &&
    (sharedWords(queryArtist, candArtist) > 0 ||
      artistScriptDiffers(trackArtistText, candidateArtistText));
  if (artistsMatch) return false;

  const artistMismatch =
    queryArtist.length > 0 &&
    candArtist.length > 0 &&
    sharedWords(queryArtist, candArtist) === 0 &&
    sameScript(trackArtistText, candidateArtistText);

  if (!title) {
    // Without a title tag, require an explicit artist mismatch plus an album
    // tag that clearly differs from the track's album.
    if (!artistMismatch || !album || !track.albumName) return false;
    if (!sameScript(track.albumName, album)) return false;
    return !albumClearlyMatches(track.albumName, album);
  }

  // A tag for a live/remix/cover recording is a different recording.
  if (titleHasUnexpectedRecordingVariant(track.name, title)) return true;
  // A matching album suggests the lyric is the same song under another title.
  if (album && albumClearlyMatches(track.albumName, album)) return false;
  // Without an artist mismatch, only flag titles in the same script so
  // localized/translated titles aren't mistaken for another song.
  if (!artistMismatch && !sameScript(trackTitleText, title)) return false;

  // Artist tags are optional; when absent, score the title against the track's
  // own credited artist so a matching title alone isn't treated as a mismatch.
  const headerArtist =
    artist ??
    ((track.artists ?? []).map(cleanArtistName).filter(Boolean).join(", ") ||
      undefined);
  const score = scoreLyricCandidate(track, {
    title,
    artist: headerArtist,
    album,
  });
  return score !== null && score < MIN_LYRIC_SCORE;
}
