// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import type { SynchronizedLine, SynchronizedWord } from "./utils";
import { parseTimestampAsMS } from "./utils";

/** Identifies a lyric line, which may contain words in the form of `<span>`. */
const PLineRegex = /<p\b((?:"[^"]*"|'[^']*'|[^"'>])*)>([\s\S]*?)<\/p>/gi;
const MetadataTagRegex = /<metadata\b[^>]*>[\s\S]*?<\/metadata>/gi;
const HeadBlockRegex = /<head\b[^>]*>[\s\S]*?<\/head>/gi;
/** Splits inline TTML into tags and text while keeping quoted `>` intact. */
const TagTokenRegex =
  /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<(?:"[^"]*"|'[^']*'|[^"'>])*>|[^<]+/g;
/** Identifies the attributes in a tag. Supports namespaced keys and quotes. */
const TagAttributeRegex = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
/** Lines such as "Date: ...", "By: ..." that appear in subtitle metadata. */
const MetadataLineRegex =
  /^\s*(date|info|by|artist|album|title|composer|lyricist|writer|producer|duration|language)\s*[:\-]/i;

type TtmlToken =
  | { type: "text"; value: string }
  | {
      type: "open";
      name: string;
      attrs: Record<string, string>;
      selfClosing: boolean;
    }
  | { type: "close"; name: string };

type WordCollector = { words: SynchronizedWord[]; pendingSpace: boolean };

type ParseFrame = {
  name: string;
  attrs: Record<string, string>;
  collector: WordCollector;
  timeMS: number;
  ownsWord: boolean;
  wordIndex: number | null;
  skip: boolean;
  isBackgroundRoot: boolean;
  backgroundTimeMS: number | null;
};

const NamedEntities: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

function decodeEntities(text: string) {
  if (!text.includes("&")) return text;
  return text.replace(
    /&(amp|lt|gt|quot|apos|nbsp|#x[0-9a-f]+|#[0-9]+);/gi,
    (match, entity: string) => {
      const lower = entity.toLowerCase();
      if (lower.startsWith("#x")) {
        const codePoint = Number.parseInt(lower.slice(2), 16);
        return codePoint > 0 ? safeFromCodePoint(codePoint, match) : match;
      }
      if (lower.startsWith("#")) {
        const codePoint = Number.parseInt(lower.slice(1), 10);
        return codePoint > 0 ? safeFromCodePoint(codePoint, match) : match;
      }
      return NamedEntities[lower] ?? match;
    },
  );
}

function safeFromCodePoint(codePoint: number, fallback: string) {
  try {
    return Number.isFinite(codePoint)
      ? String.fromCodePoint(codePoint)
      : fallback;
  } catch {
    return fallback;
  }
}

function isMetadataLine(text: string) {
  return !text || MetadataLineRegex.test(text);
}

function parseTagAttributes(tag: string) {
  const attrs: Record<string, string> = {};
  for (const match of tag.matchAll(TagAttributeRegex)) {
    const key = match[1]?.toLowerCase();
    if (!key) continue;
    attrs[key] = decodeEntities(match[2] ?? match[3] ?? "");
  }
  return attrs;
}

function parseTime(value?: string): number | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const ms = trimmed.match(/^([0-9]+(?:\.[0-9]+)?)ms$/i);
  if (ms) return Math.round(Number.parseFloat(ms[1]!));
  const seconds = trimmed.match(/^([0-9]+(?:\.[0-9]+)?)s$/i);
  if (seconds) return Math.round(Number.parseFloat(seconds[1]!) * 1000);
  if (/^[0-9]+(?:\.[0-9]+)?$/.test(trimmed)) {
    return Math.round(Number.parseFloat(trimmed) * 1000);
  }
  if (!/^[0-9]+(?::[0-9]+)+(?:\.[0-9]+)?$/.test(trimmed)) return null;
  return parseTimestampAsMS(trimmed);
}

function roleOf(attrs: Record<string, string>) {
  return (attrs["ttm:role"] ?? attrs.role ?? "").trim().toLowerCase();
}

function isSkippedRole(role: string) {
  return (
    role.includes("metadata") ||
    role.includes("credit") ||
    role.includes("translation") ||
    role.includes("romanization")
  );
}

function isBackgroundRole(role: string) {
  return (
    role.includes("background") ||
    role.includes("x-bg") ||
    /(?:^|-)bg$/.test(role)
  );
}

function tokenizeTTML(content: string) {
  const tokens: TtmlToken[] = [];
  for (const match of content.matchAll(TagTokenRegex)) {
    const raw = match[0];
    if (!raw) continue;
    if (raw.startsWith("<!--") || raw.startsWith("<?")) continue;
    if (raw.startsWith("<![CDATA[")) {
      tokens.push({ type: "text", value: raw.slice(9, -3) });
      continue;
    }
    if (raw.startsWith("<!")) continue;
    if (raw.startsWith("</")) {
      const name = raw.match(/^<\/\s*([^\s>]+)/)?.[1]?.toLowerCase();
      if (name) tokens.push({ type: "close", name });
      continue;
    }
    if (raw.startsWith("<")) {
      const name = raw.match(/^<\s*([^\s/>]+)/)?.[1]?.toLowerCase();
      if (!name) continue;
      if (name === "br") {
        tokens.push({ type: "text", value: " " });
        continue;
      }
      tokens.push({
        type: "open",
        name,
        attrs: parseTagAttributes(raw),
        selfClosing: /\/\s*>$/.test(raw),
      });
      continue;
    }
    tokens.push({ type: "text", value: decodeEntities(raw) });
  }
  return tokens;
}

function newCollector(): WordCollector {
  return { words: [], pendingSpace: false };
}

function finalizeWords(collector: WordCollector) {
  const words = collector.words.filter((word) => word.word.length > 0);
  if (words.length > 0) {
    words[0] = { ...words[0]!, word: words[0]!.word.trimStart() };
    const last = words[words.length - 1]!;
    words[words.length - 1] = { ...last, word: last.word.trimEnd() };
  }
  return words;
}

function appendText(frame: ParseFrame, raw: string) {
  if (frame.skip) return;
  const normalized = raw.replace(/\s+/g, " ");
  const trimmed = normalized.trim();
  const collector = frame.collector;
  if (!trimmed) {
    const last = collector.words[collector.words.length - 1];
    if (last) {
      if (!/\s$/.test(last.word)) last.word += " ";
    } else {
      collector.pendingSpace = true;
    }
    return;
  }

  const leadingSpace = normalized.startsWith(" ");
  const trailingSpace = normalized.endsWith(" ");
  const suffix = trailingSpace ? " " : "";
  const words = collector.words;
  let target: SynchronizedWord | undefined;

  if (frame.ownsWord) {
    if (frame.wordIndex !== null && frame.wordIndex === words.length - 1) {
      target = words[frame.wordIndex];
    } else {
      const previous = words[words.length - 1];
      const prefix =
        leadingSpace && previous && !/\s$/.test(previous.word) ? " " : "";
      target = {
        // Keep word timings monotonic when returning from a nested timed span.
        timeMS: previous
          ? Math.max(frame.timeMS, previous.timeMS)
          : frame.timeMS,
        word: `${prefix}${trimmed}${suffix}`,
      };
      words.push(target);
      frame.wordIndex = words.length - 1;
      collector.pendingSpace = false;
      return;
    }
  } else {
    target = words[words.length - 1];
    if (!target) {
      target = { timeMS: frame.timeMS, word: `${trimmed}${suffix}` };
      words.push(target);
      collector.pendingSpace = false;
      return;
    }
    // Text after a timed child span belongs to the parent frame, not the
    // child's word. Start a new word at the parent's (monotonic) time.
    if (target.timeMS !== frame.timeMS) {
      const prefix =
        (leadingSpace || collector.pendingSpace) && !/\s$/.test(target.word)
          ? " "
          : "";
      target = {
        timeMS: Math.max(frame.timeMS, target.timeMS),
        word: `${prefix}${trimmed}${suffix}`,
      };
      words.push(target);
      collector.pendingSpace = false;
      return;
    }
  }

  if (!target) return;
  let addition = `${trimmed}${suffix}`;
  if ((leadingSpace || collector.pendingSpace) && !/\s$/.test(target.word)) {
    addition = ` ${addition}`;
  }
  target.word += addition;
  collector.pendingSpace = false;
}

function buildLine(
  words: SynchronizedWord[],
  fallbackTimeMS: number | null,
): SynchronizedLine | null {
  const cleaned = words.length > 0 ? words : [];
  if (cleaned.length === 0) return null;
  const lineWords = cleaned
    .map((word, index) => ({ word, index }))
    .filter(({ word }) => word.word.trim().length > 0)
    .map(({ word }) => word);
  if (lineWords.length === 0) return null;
  const first = lineWords[0]!;
  const cleanedFirst = { ...first, word: first.word.trimStart() };
  const last = lineWords[lineWords.length - 1]!;
  const cleanedLast = { ...last, word: last.word.trimEnd() };
  const normalizedWords = lineWords.map((word, index) =>
    index === 0
      ? cleanedFirst
      : index === lineWords.length - 1
        ? cleanedLast
        : word,
  );
  const text = normalizedWords
    .map((word) => word.word)
    .join("")
    .trim();
  if (isMetadataLine(text)) return null;
  return {
    timeMS: fallbackTimeMS ?? normalizedWords[0]!.timeMS,
    words: normalizedWords,
  };
}

/** Removes `<div role=metadata|credit|translation...>` subtrees including
 * nested divs, without relying on a non-greedy regex that stops early. */
function stripRoleDivs(content: string) {
  let out = "";
  let index = 0;
  while (index < content.length) {
    const next = content.indexOf("<div", index);
    if (next === -1) {
      out += content.slice(index);
      break;
    }
    out += content.slice(index, next);
    const openEnd = content.indexOf(">", next);
    if (openEnd === -1) {
      out += content.slice(next);
      break;
    }
    const openTag = content.slice(next, openEnd + 1);
    const attrs = parseTagAttributes(openTag);
    const role = roleOf(attrs);
    if (!isSkippedRole(role)) {
      out += openTag;
      index = openEnd + 1;
      continue;
    }
    // Skip the whole subtree by balancing <div> / </div>.
    let depth = 1;
    let cursor = openEnd + 1;
    const tagRegex = /<\/div\s*>|<div\b[^>]*>/gi;
    tagRegex.lastIndex = cursor;
    let match: RegExpExecArray | null;
    while (depth > 0 && (match = tagRegex.exec(content)) !== null) {
      if (match[0].startsWith("</")) depth--;
      else depth++;
      cursor = match.index + match[0].length;
    }
    index = depth > 0 ? content.length : cursor;
  }
  return out;
}

export function parseTTML(lyrics: string): SynchronizedLine[] {
  const formattedLines: SynchronizedLine[] = [];

  const lyricBody = stripRoleDivs(
    lyrics
      .replace(HeadBlockRegex, "")
      .replace(MetadataTagRegex, "")
      .replace(/<!--[\s\S]*?-->/g, ""),
  );
  PLineRegex.lastIndex = 0;
  let lineMatch: RegExpExecArray | null;

  while ((lineMatch = PLineRegex.exec(lyricBody)) !== null) {
    const tagText =
      lineMatch[0].match(/^<p\b(?:"[^"]*"|'[^']*'|[^"'>])*>/i)?.[0] ??
      lineMatch[0];
    const pAttrs = parseTagAttributes(tagText);
    const pRole = roleOf(pAttrs);
    if (isSkippedRole(pRole)) continue;

    const pBegin = parseTime(pAttrs.begin);
    const content = lineMatch[2] ?? "";
    const tokens = tokenizeTTML(content);

    const mainCollector = newCollector();
    const backgrounds: Array<{
      collector: WordCollector;
      timeMS: number | null;
    }> = [];

    const rootFrame: ParseFrame = {
      name: "root",
      attrs: {},
      collector: mainCollector,
      timeMS: pBegin ?? 0,
      ownsWord: false,
      wordIndex: null,
      skip: false,
      isBackgroundRoot: false,
      backgroundTimeMS: null,
    };
    const stack: ParseFrame[] = [rootFrame];

    for (const token of tokens) {
      if (token.type === "text") {
        const frame = stack[stack.length - 1]!;
        appendText(frame, token.value);
        continue;
      }

      if (token.type === "open") {
        const parent = stack[stack.length - 1]!;
        const role = roleOf(token.attrs);
        const skip =
          parent.skip || (token.name === "span" && isSkippedRole(role));
        const begin = parseTime(token.attrs.begin);
        const isBgRoot =
          token.name === "span" &&
          isBackgroundRole(role) &&
          !parent.isBackgroundRoot;
        const timeMS = begin ?? parent.timeMS;
        const collector = isBgRoot ? newCollector() : parent.collector;
        const frame: ParseFrame = {
          name: token.name,
          attrs: token.attrs,
          collector,
          timeMS,
          ownsWord:
            token.name === "span" &&
            (begin !== null || isBgRoot || parent.isBackgroundRoot),
          wordIndex: null,
          skip,
          isBackgroundRoot: isBgRoot,
          backgroundTimeMS: isBgRoot && begin !== null ? begin : null,
        };
        if (token.selfClosing) {
          if (isBgRoot) {
            backgrounds.push({
              collector,
              timeMS: isBgRoot && begin !== null ? begin : null,
            });
          }
          continue;
        }
        stack.push(frame);
        continue;
      }

      // Close token: pop back to the matching open tag.
      let matched = false;
      while (stack.length > 1) {
        const frame = stack.pop()!;
        if (frame.isBackgroundRoot) {
          backgrounds.push({
            collector: frame.collector,
            timeMS: frame.backgroundTimeMS,
          });
        }
        if (frame.name === token.name) {
          matched = true;
          break;
        }
      }
      if (!matched) continue;
    }

    // Flush frames that were left open by malformed TTML.
    while (stack.length > 1) {
      const frame = stack.pop()!;
      if (frame.isBackgroundRoot) {
        backgrounds.push({
          collector: frame.collector,
          timeMS: frame.backgroundTimeMS,
        });
      }
    }

    const mainLine = buildLine(finalizeWords(mainCollector), pBegin);
    if (mainLine) formattedLines.push(mainLine);
    for (const background of backgrounds) {
      const bgLine = buildLine(
        finalizeWords(background.collector),
        background.timeMS,
      );
      if (bgLine) formattedLines.push(bgLine);
    }
  }

  return formattedLines.sort((a, b) => a.timeMS - b.timeMS);
}
