// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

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
  /(official|video|audio|lyric|visual|music\s*video|\bmv\b|\bm\/v\b|\bhd\b|\b4k\b|full\s*(?:song|video)|from|feat\b|ft\.|featuring|with|prod\.|remaster|topic|color\s*coded|closed\s*caption|subtitles?)/i;

const TRAILING_NOISE =
  /\s*[-–—|]\s*(?:official\s+(?:music\s+)?video|official\s+audio|lyric\s+video|visuali[sz]er|audio|m\/v)\s*$/i;

const NonLatinLettersRegex =
  /[\u0370-\u052f\u0530-\u058f\u0590-\u08ff\u0900-\u0dff\u0e00-\u0eff\u0f00-\u0fff\u1000-\u109f\u10a0-\u10ff\u1100-\u11ff\u1200-\u139f\u1780-\u17ff\u3040-\u30ff\u3130-\u318f\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af\uf900-\ufaff\ufb50-\ufdff\ufe70-\ufeff\uff66-\uff9f]/;

/** Lowercased word tokens that keep non-Latin letters intact. */
export function matchWords(text: string) {
  const normalized = text
    .toLowerCase()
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

  const matchedTitleWords = sharedWords(queryTitle, candTitle);
  const queryCoverage = matchedTitleWords / queryTitle.length;
  const candCoverage = matchedTitleWords / candTitle.length;
  // This also rejects unrelated songs that only share one common word, or a
  // longer song whose title merely contains the requested short title.
  if (queryCoverage < 0.6 || candCoverage < 0.55) return -1000;

  let score =
    Math.round(overlapF1(queryTitle, candTitle) * 140) +
    Math.round(queryCoverage * 25);
  if (
    queryTitle.length === candTitle.length &&
    queryCoverage === 1 &&
    candCoverage === 1
  ) {
    score += 20;
  }

  const trackArtistText = (track.artists ?? [])
    .map(cleanArtistName)
    .filter(Boolean)
    .join(" ");
  const candidateArtistText = candidate.artist
    ? cleanArtistName(candidate.artist)
    : "";
  const queryArtist = contentWords(uniqueWords(matchWords(trackArtistText)));
  const candArtist = contentWords(uniqueWords(matchWords(candidateArtistText)));
  if (queryArtist.length > 0 && candArtist.length > 0) {
    const artistMatched = sharedWords(queryArtist, candArtist);
    if (artistMatched === 0) {
      // Same-title covers by another Latin-script artist are the common
      // mismatch source. Cross-script names are often the same artist
      // localized (e.g. "Kenshi Yonezu" vs "米津玄師"), so only penalize them.
      if (!artistScriptDiffers(trackArtistText, candidateArtistText)) {
        return -1000;
      }
      score -= 25;
    } else {
      score += Math.round(overlapF1(queryArtist, candArtist) * 40);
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
  for (const line of lyricText.split(/\r?\n/).slice(0, 40)) {
    const match = line.match(/^\[(ti|ar|title|artist):([^\]]*)\]/i);
    if (!match) {
      if (/^\s*\[\d/.test(line)) break;
      continue;
    }
    const key = match[1]!.toLowerCase();
    const value = match[2]!.trim();
    if (!value) continue;
    if (key === "ti" || key === "title") title ??= value;
    else artist ??= value;
  }
  return { title, artist };
}

/** True when embedded LRC title/artist tags clearly belong to another song. */
export function isClearlyMismatchedLyric(
  track: LyricMatchTrack,
  lyricText: string,
) {
  const { title, artist } = extractLyricHeaderFields(lyricText);
  if (!title || !artist) return false;

  const trackArtistText = (track.artists ?? [])
    .map(cleanArtistName)
    .filter(Boolean)
    .join(" ");
  const candidateArtistText = cleanArtistName(artist);
  const queryArtist = contentWords(uniqueWords(matchWords(trackArtistText)));
  const candArtist = contentWords(uniqueWords(matchWords(candidateArtistText)));
  // Matching artists often mean the title is merely localized/translated
  // (e.g. a Korean title with an English LRC header), so don't flag it.
  if (
    queryArtist.length > 0 &&
    candArtist.length > 0 &&
    (sharedWords(queryArtist, candArtist) > 0 ||
      artistScriptDiffers(trackArtistText, candidateArtistText))
  ) {
    return false;
  }

  const score = scoreLyricCandidate(track, { title, artist });
  return score !== null && score < MIN_LYRIC_SCORE;
}
