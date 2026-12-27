// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { pinyin } from "pinyin-pro";
import aromanize from "aromanize";

import type { SynchronizedLine } from "./parser/utils";
import {
  JapaneseKunData,
  JapaneseOkuriganaData,
  JapaneseOnData,
  JapaneseStemData,
  JapaneseWordData,
} from "./japaneseReadings";

/**
 * Offline rule-based romanization for lyrics in major non-Latin scripts.
 * This is transliteration (sound), never translation, and runs fully on-device.
 */

type ScriptTable = {
  /** Inclusive code point ranges handled by this table. */
  ranges: Array<[number, number]>;
  independentVowels: Record<string, string>;
  vowelSigns: Record<string, string>;
  consonants: Record<string, string>;
  marks?: Record<string, string>;
  digits?: Record<string, string>;
  virama?: string;
  /** Combining nukta that may follow a consonant. */
  nukta?: string;
  /** Base consonant + nukta romanizations (when the input is decomposed). */
  nuktaConsonants?: Record<string, string>;
  /** Decomposed two-sign vowels (e.g. Bengali ে + া). */
  vowelSignCombinations?: Record<string, string>;
  /** Gemination mark that doubles the following consonant (Gurmukhi addak). */
  geminationMark?: string;
  /** Latin vowel appended to a bare consonant. */
  inherentVowel?: string;
  /** Indo-Aryan languages drop a word-final inherent vowel (schwa deletion). */
  finalSchwaDeletion?: boolean;
  /** Hindi-style syncope: drop a bare consonant's inherent vowel before CV. */
  internalSchwaDeletion?: boolean;
  /** Shorten a word-final long ā sign to "a" (तेरा -> tera, not teraa). */
  finalLongAShortening?: boolean;
  /** Word-final anusvara is pronounced "m" (Telugu/Kannada హృదయం -> hridayam). */
  finalAnusvaraM?: boolean;
  /** Insert a y/v glide when an independent vowel follows a vowel sign. */
  vowelGlide?: boolean;
  /** Exact-word overrides for spellings the letter rules cannot get right. */
  lexicon?: Record<string, string>;
};

const Devanagari: ScriptTable = {
  ranges: [
    [0x0900, 0x097f],
    [0xa8e0, 0xa8ff],
  ],
  independentVowels: {
    अ: "a",
    आ: "aa",
    इ: "i",
    ई: "ii",
    उ: "u",
    ऊ: "uu",
    ऋ: "ri",
    ॠ: "ri",
    ऌ: "li",
    ए: "e",
    ऐ: "ai",
    ओ: "o",
    औ: "au",
    ऍ: "e",
    ऑ: "o",
  },
  vowelSigns: {
    "ा": "aa",
    "ि": "i",
    "ी": "i",
    "ु": "u",
    "ू": "u",
    "ृ": "ri",
    "ॄ": "ri",
    "ॢ": "li",
    "े": "e",
    "ै": "ai",
    "ो": "o",
    "ौ": "au",
    "ॅ": "e",
    "ॉ": "o",
  },
  consonants: {
    क: "k",
    ख: "kh",
    ग: "g",
    घ: "gh",
    ङ: "ng",
    च: "ch",
    छ: "chh",
    ज: "j",
    झ: "jh",
    ञ: "ny",
    ट: "t",
    ठ: "th",
    ड: "d",
    ढ: "dh",
    ण: "n",
    त: "t",
    थ: "th",
    द: "d",
    ध: "dh",
    न: "n",
    प: "p",
    फ: "ph",
    ब: "b",
    भ: "bh",
    म: "m",
    य: "y",
    र: "r",
    ल: "l",
    व: "v",
    श: "sh",
    ष: "sh",
    स: "s",
    ह: "h",
    ळ: "l",
    ऱ: "r",
    ऴ: "zh",
    "\u0958": "q",
    "\u0959": "kh",
    "\u095a": "gh",
    "\u095b": "z",
    "\u095c": "r",
    "\u095d": "rh",
    "\u095e": "f",
    "\u095f": "y",
  },
  marks: {
    "ं": "n",
    "ँ": "n",
    "ः": "h",
    "़": "",
    "्": "",
    ॐ: "om",
    "।": ".",
    "॥": "..",
  },
  digits: {
    "०": "0",
    "१": "1",
    "२": "2",
    "३": "3",
    "४": "4",
    "५": "5",
    "६": "6",
    "७": "7",
    "८": "8",
    "९": "9",
  },
  virama: "्",
  nukta: "़",
  nuktaConsonants: {
    क: "q",
    ख: "kh",
    ग: "gh",
    ज: "z",
    ड: "r",
    ढ: "rh",
    फ: "f",
    य: "y",
  },
  inherentVowel: "a",
  finalSchwaDeletion: true,
  internalSchwaDeletion: true,
  finalLongAShortening: true,
};

const Bengali: ScriptTable = {
  ranges: [[0x0980, 0x09ff]],
  independentVowels: {
    অ: "o",
    আ: "a",
    ই: "i",
    ঈ: "i",
    উ: "u",
    ঊ: "u",
    ঋ: "ri",
    এ: "e",
    ঐ: "oi",
    ও: "o",
    ঔ: "ou",
  },
  vowelSigns: {
    "া": "a",
    "ি": "i",
    "ী": "i",
    "ু": "u",
    "ূ": "u",
    "ৃ": "ri",
    "ে": "e",
    "ৈ": "oi",
    "ো": "o",
    "ৌ": "ou",
  },
  consonants: {
    ক: "k",
    খ: "kh",
    গ: "g",
    ঘ: "gh",
    ঙ: "ng",
    চ: "ch",
    ছ: "chh",
    জ: "j",
    ঝ: "jh",
    ঞ: "ny",
    ট: "t",
    ঠ: "th",
    ড: "d",
    ঢ: "dh",
    ণ: "n",
    ত: "t",
    থ: "th",
    দ: "d",
    ধ: "dh",
    ন: "n",
    প: "p",
    ফ: "ph",
    ব: "b",
    ভ: "bh",
    ম: "m",
    য: "y",
    র: "r",
    ল: "l",
    শ: "sh",
    ষ: "sh",
    স: "s",
    হ: "h",
    "\u09dc": "r",
    "\u09dd": "rh",
    "\u09df": "y",
    "\u09f0": "r",
    "\u09f1": "w",
    ৎ: "t",
  },
  marks: { "ং": "ng", "ঁ": "n", "ঃ": "h", "্": "", "ৗ": "" },
  vowelSignCombinations: {
    "\u09c7\u09be": "o",
    "\u09c7\u09d7": "ou",
  },
  digits: {
    "০": "0",
    "১": "1",
    "২": "2",
    "৩": "3",
    "৪": "4",
    "৫": "5",
    "৬": "6",
    "৭": "7",
    "৮": "8",
    "৯": "9",
  },
  virama: "্",
  nukta: "়",
  nuktaConsonants: {
    ড: "r",
    ঢ: "rh",
    য: "y",
  },
  inherentVowel: "a",
  finalSchwaDeletion: true,
  lexicon: {
    শুকনো: "shukno",
    ঝিলমিল: "jhilmil",
    উড়নী: "urni",
    উড়নি: "urni",
  },
};

const Gurmukhi: ScriptTable = {
  ranges: [[0x0a00, 0x0a7f]],
  independentVowels: {
    ਅ: "a",
    ਆ: "aa",
    ਇ: "i",
    ਈ: "ii",
    ਉ: "u",
    ਊ: "uu",
    ਏ: "e",
    ਐ: "ai",
    ਓ: "o",
    ਔ: "au",
  },
  vowelSigns: {
    "ਾ": "aa",
    "ਿ": "i",
    "ੀ": "i",
    "ੁ": "u",
    "ੂ": "u",
    "ੇ": "e",
    "ੈ": "ai",
    "ੋ": "o",
    "ੌ": "au",
  },
  consonants: {
    ਕ: "k",
    ਖ: "kh",
    ਗ: "g",
    ਘ: "gh",
    ਙ: "ng",
    ਚ: "ch",
    ਛ: "chh",
    ਜ: "j",
    ਝ: "jh",
    ਞ: "ny",
    ਟ: "t",
    ਠ: "th",
    ਡ: "d",
    ਢ: "dh",
    ਣ: "n",
    ਤ: "t",
    ਥ: "th",
    ਦ: "d",
    ਧ: "dh",
    ਨ: "n",
    ਪ: "p",
    ਫ: "ph",
    ਬ: "b",
    ਭ: "bh",
    ਮ: "m",
    ਯ: "y",
    ਰ: "r",
    ਲ: "l",
    ਵ: "v",
    ਸ਼: "sh",
    ਸ: "s",
    ਹ: "h",
    ਖ਼: "kh",
    ਗ਼: "gh",
    ਜ਼: "z",
    ਫ਼: "f",
    ੜ: "r",
    "\u0a33": "l",
    "\u0a72": "i",
    "\u0a73": "u",
  },
  marks: { "ਂ": "n", "ੰ": "n", "ਃ": "h", "\u0a01": "n", ੴ: "ik onkar", "੍": "" },
  geminationMark: "ੱ",
  digits: {
    "੦": "0",
    "੧": "1",
    "੨": "2",
    "੩": "3",
    "੪": "4",
    "੫": "5",
    "੬": "6",
    "੭": "7",
    "੮": "8",
    "੯": "9",
  },
  virama: "੍",
  nukta: "਼",
  nuktaConsonants: {
    ਖ: "kh",
    ਗ: "gh",
    ਜ: "z",
    ਫ: "f",
    ਸ: "sh",
  },
  inherentVowel: "a",
  finalSchwaDeletion: true,
  vowelGlide: true,
};

const Gujarati: ScriptTable = {
  ranges: [[0x0a80, 0x0aff]],
  independentVowels: {
    અ: "a",
    આ: "aa",
    ઇ: "i",
    ઈ: "ii",
    ઉ: "u",
    ઊ: "uu",
    ઋ: "ri",
    એ: "e",
    ઐ: "ai",
    ઓ: "o",
    ઔ: "au",
    ઍ: "e",
    ઑ: "o",
  },
  vowelSigns: {
    "ા": "aa",
    "િ": "i",
    "ી": "i",
    "ુ": "u",
    "ૂ": "u",
    "ૃ": "ri",
    "ે": "e",
    "ૈ": "ai",
    "ો": "o",
    "ૌ": "au",
    "ૅ": "e",
    "ૉ": "o",
  },
  consonants: {
    ક: "k",
    ખ: "kh",
    ગ: "g",
    ઘ: "gh",
    ઙ: "ng",
    ચ: "ch",
    છ: "chh",
    જ: "j",
    ઝ: "jh",
    ઞ: "ny",
    ટ: "t",
    ઠ: "th",
    ડ: "d",
    ઢ: "dh",
    ણ: "n",
    ત: "t",
    થ: "th",
    દ: "d",
    ધ: "dh",
    ન: "n",
    પ: "p",
    ફ: "ph",
    બ: "b",
    ભ: "bh",
    મ: "m",
    ય: "y",
    ર: "r",
    લ: "l",
    વ: "v",
    શ: "sh",
    ષ: "sh",
    સ: "s",
    હ: "h",
    ળ: "l",
  },
  marks: { "ં": "n", "ઁ": "n", "ઃ": "h", "્": "", ૐ: "om", ઽ: "" },
  digits: {
    "૦": "0",
    "૧": "1",
    "૨": "2",
    "૩": "3",
    "૪": "4",
    "૫": "5",
    "૬": "6",
    "૭": "7",
    "૮": "8",
    "૯": "9",
  },
  virama: "્",
  nukta: "઼",
  inherentVowel: "a",
  finalSchwaDeletion: true,
};

const Odia: ScriptTable = {
  ranges: [[0x0b00, 0x0b7f]],
  independentVowels: {
    ଅ: "a",
    ଆ: "aa",
    ଇ: "i",
    ଈ: "ii",
    ଉ: "u",
    ଊ: "uu",
    ଋ: "ri",
    ଏ: "e",
    ଐ: "ai",
    ଓ: "o",
    ଔ: "au",
  },
  vowelSigns: {
    "ା": "aa",
    "ି": "i",
    "ୀ": "i",
    "ୁ": "u",
    "ୂ": "u",
    "ୃ": "ri",
    "େ": "e",
    "ୈ": "ai",
    "ୋ": "o",
    "ୌ": "au",
  },
  vowelSignCombinations: {
    "\u0b47\u0b3e": "o",
    "\u0b47\u0b57": "au",
  },
  consonants: {
    କ: "k",
    ଖ: "kh",
    ଗ: "g",
    ଘ: "gh",
    ଙ: "ng",
    ଚ: "ch",
    ଛ: "chh",
    ଜ: "j",
    ଝ: "jh",
    ଞ: "ny",
    ଟ: "t",
    ଠ: "th",
    ଡ: "d",
    ଢ: "dh",
    ଣ: "n",
    ତ: "t",
    ଥ: "th",
    ଦ: "d",
    ଧ: "dh",
    ନ: "n",
    ପ: "p",
    ଫ: "ph",
    ବ: "b",
    ଭ: "bh",
    ମ: "m",
    ଯ: "y",
    ର: "r",
    ଲ: "l",
    ୱ: "w",
    ଶ: "sh",
    ଷ: "sh",
    ସ: "s",
    ହ: "h",
    ଳ: "l",
    ୟ: "y",
    ଵ: "v",
    "\u0b5c": "r",
    "\u0b5d": "rh",
  },
  marks: { "ଂ": "n", "ଁ": "n", "ଃ": "h", "୍": "", "ୖ": "i", "ୗ": "u" },
  digits: {
    "୦": "0",
    "୧": "1",
    "୨": "2",
    "୩": "3",
    "୪": "4",
    "୫": "5",
    "୬": "6",
    "୭": "7",
    "୮": "8",
    "୯": "9",
  },
  virama: "୍",
  nukta: "଼",
  nuktaConsonants: {
    ଡ: "r",
    ଢ: "rh",
  },
  inherentVowel: "a",
  finalSchwaDeletion: true,
};

const Tamil: ScriptTable = {
  ranges: [[0x0b80, 0x0bff]],
  independentVowels: {
    அ: "a",
    ஆ: "aa",
    இ: "i",
    ஈ: "ii",
    உ: "u",
    ஊ: "uu",
    எ: "e",
    ஏ: "e",
    ஐ: "ai",
    ஒ: "o",
    ஓ: "o",
    ஔ: "au",
  },
  vowelSigns: {
    "ா": "aa",
    "ி": "i",
    "ீ": "ii",
    "ு": "u",
    "ூ": "uu",
    "ெ": "e",
    "ே": "e",
    "ை": "ai",
    "ொ": "o",
    "ோ": "o",
    "ௌ": "au",
  },
  vowelSignCombinations: {
    "\u0bc6\u0bbe": "o",
    "\u0bc7\u0bbe": "o",
    "\u0bc6\u0bd7": "au",
  },
  consonants: {
    க: "k",
    ங: "ng",
    ச: "ch",
    ஞ: "ny",
    ட: "t",
    ண: "n",
    த: "th",
    ந: "n",
    ப: "p",
    ம: "m",
    ய: "y",
    ர: "r",
    ல: "l",
    வ: "v",
    ழ: "zh",
    ள: "l",
    ற: "r",
    ன: "n",
    ஜ: "j",
    ஷ: "sh",
    ஸ: "s",
    ஹ: "h",
    ஶ: "sh",
  },
  marks: { "ஂ": "n", ஃ: "h", "்": "", ௐ: "om", "ௗ": "" },
  digits: {
    "௦": "0",
    "௧": "1",
    "௨": "2",
    "௩": "3",
    "௪": "4",
    "௫": "5",
    "௬": "6",
    "௭": "7",
    "௮": "8",
    "௯": "9",
  },
  virama: "்",
  inherentVowel: "a",
};

const Telugu: ScriptTable = {
  ranges: [[0x0c00, 0x0c7f]],
  independentVowels: {
    అ: "a",
    ఆ: "aa",
    ఇ: "i",
    ఈ: "ii",
    ఉ: "u",
    ఊ: "uu",
    ఋ: "ri",
    ఎ: "e",
    ఏ: "e",
    ఐ: "ai",
    ఒ: "o",
    ఓ: "o",
    ఔ: "au",
  },
  vowelSigns: {
    "ా": "aa",
    "ి": "i",
    "ీ": "i",
    "ు": "u",
    "ూ": "u",
    "ృ": "ri",
    "ె": "e",
    "ే": "e",
    "ై": "ai",
    "ొ": "o",
    "ో": "o",
    "ౌ": "au",
  },
  vowelSignCombinations: {
    "\u0c46\u0c56": "ai",
  },
  consonants: {
    క: "k",
    ఖ: "kh",
    గ: "g",
    ఘ: "gh",
    ఙ: "ng",
    చ: "ch",
    ఛ: "chh",
    జ: "j",
    ఝ: "jh",
    ఞ: "ny",
    ట: "t",
    ఠ: "th",
    డ: "d",
    ఢ: "dh",
    ణ: "n",
    త: "t",
    థ: "th",
    ద: "d",
    ధ: "dh",
    న: "n",
    ప: "p",
    ఫ: "ph",
    బ: "b",
    భ: "bh",
    మ: "m",
    య: "y",
    ర: "r",
    ల: "l",
    వ: "v",
    శ: "sh",
    ష: "sh",
    స: "s",
    హ: "h",
    ళ: "l",
    ఱ: "r",
    ఴ: "l",
    "\u0c58": "ts",
    "\u0c59": "dz",
  },
  marks: { "ం": "n", "ఁ": "n", "ః": "h", "్": "", ఽ: "" },
  digits: {
    "౦": "0",
    "౧": "1",
    "౨": "2",
    "౩": "3",
    "౪": "4",
    "౫": "5",
    "౬": "6",
    "౭": "7",
    "౮": "8",
    "౯": "9",
  },
  virama: "్",
  inherentVowel: "a",
  finalAnusvaraM: true,
};

const Kannada: ScriptTable = {
  ranges: [[0x0c80, 0x0cff]],
  independentVowels: {
    ಅ: "a",
    ಆ: "aa",
    ಇ: "i",
    ಈ: "ii",
    ಉ: "u",
    ಊ: "uu",
    ಋ: "ri",
    ಎ: "e",
    ಏ: "e",
    ಐ: "ai",
    ಒ: "o",
    ಓ: "o",
    ಔ: "au",
  },
  vowelSigns: {
    "ಾ": "aa",
    "ಿ": "i",
    "ೀ": "i",
    "ು": "u",
    "ೂ": "u",
    "ೃ": "ri",
    "ೆ": "e",
    "ೇ": "e",
    "ೈ": "ai",
    "ೊ": "o",
    "ೋ": "o",
    "ೌ": "au",
  },
  vowelSignCombinations: {
    "\u0cbf\u0cd5": "ii",
    "\u0cc6\u0cd5": "ee",
    "\u0cc6\u0cd6": "ai",
    "\u0cc6\u0cc2": "o",
  },
  consonants: {
    ಕ: "k",
    ಖ: "kh",
    ಗ: "g",
    ಘ: "gh",
    ಙ: "ng",
    ಚ: "ch",
    ಛ: "chh",
    ಜ: "j",
    ಝ: "jh",
    ಞ: "ny",
    ಟ: "t",
    ಠ: "th",
    ಡ: "d",
    ಢ: "dh",
    ಣ: "n",
    ತ: "t",
    ಥ: "th",
    ದ: "d",
    ಧ: "dh",
    ನ: "n",
    ಪ: "p",
    ಫ: "ph",
    ಬ: "b",
    ಭ: "bh",
    ಮ: "m",
    ಯ: "y",
    ರ: "r",
    ಲ: "l",
    ವ: "v",
    ಶ: "sh",
    ಷ: "sh",
    ಸ: "s",
    ಹ: "h",
    ಳ: "l",
    ಱ: "r",
    ೞ: "l",
  },
  marks: { "ಂ": "n", "ಁ": "n", "ಃ": "h", "್": "", "ೕ": "", "ೖ": "" },
  digits: {
    "೦": "0",
    "೧": "1",
    "೨": "2",
    "೩": "3",
    "೪": "4",
    "೫": "5",
    "೬": "6",
    "೭": "7",
    "೮": "8",
    "೯": "9",
  },
  virama: "್",
  inherentVowel: "a",
  finalAnusvaraM: true,
};

const Malayalam: ScriptTable = {
  ranges: [[0x0d00, 0x0d7f]],
  independentVowels: {
    അ: "a",
    ആ: "aa",
    ഇ: "i",
    ഈ: "ii",
    ഉ: "u",
    ഊ: "uu",
    ഋ: "ri",
    എ: "e",
    ഏ: "e",
    ഐ: "ai",
    ഒ: "o",
    ഓ: "o",
    ഔ: "au",
  },
  vowelSigns: {
    "ാ": "aa",
    "ി": "i",
    "ീ": "i",
    "ു": "u",
    "ൂ": "u",
    "ൃ": "ri",
    "െ": "e",
    "േ": "e",
    "ൈ": "ai",
    "ൊ": "o",
    "ോ": "o",
    "ൌ": "au",
  },
  vowelSignCombinations: {
    "\u0d46\u0d3e": "o",
    "\u0d47\u0d3e": "o",
    "\u0d46\u0d57": "au",
  },
  consonants: {
    ക: "k",
    ഖ: "kh",
    ഗ: "g",
    ഘ: "gh",
    ങ: "ng",
    ച: "ch",
    ഛ: "chh",
    ജ: "j",
    ഝ: "jh",
    ഞ: "ny",
    ട: "t",
    ഠ: "th",
    ഡ: "d",
    ഢ: "dh",
    ണ: "n",
    ത: "t",
    ഥ: "th",
    ദ: "d",
    ധ: "dh",
    ന: "n",
    പ: "p",
    ഫ: "ph",
    ബ: "b",
    ഭ: "bh",
    മ: "m",
    യ: "y",
    ര: "r",
    ല: "l",
    വ: "v",
    ശ: "sh",
    ഷ: "sh",
    സ: "s",
    ഹ: "h",
    ള: "l",
    ഴ: "zh",
    റ: "r",
    ൺ: "n",
    ൻ: "n",
    ർ: "r",
    ൽ: "l",
    ൾ: "l",
    ൿ: "k",
  },
  marks: { "ം": "m", "ഃ": "h", "ഁ": "n", "്": "", "ൗ": "au" },
  digits: {
    "൦": "0",
    "൧": "1",
    "൨": "2",
    "൩": "3",
    "൪": "4",
    "൫": "5",
    "൬": "6",
    "൭": "7",
    "൮": "8",
    "൯": "9",
  },
  virama: "്",
  inherentVowel: "a",
};

const Arabic: ScriptTable = {
  ranges: [
    [0x0600, 0x06ff],
    [0x0750, 0x077f],
  ],
  independentVowels: {
    ا: "a",
    أ: "a",
    إ: "i",
    آ: "aa",
    ى: "a",
    و: "u",
    ي: "i",
    ئ: "i",
    ؤ: "u",
  },
  vowelSigns: {
    "َ": "a",
    "ِ": "i",
    "ُ": "u",
    "ً": "an",
    "ٍ": "in",
    "ٌ": "un",
    "ٰ": "aa",
  },
  consonants: {
    ب: "b",
    ت: "t",
    ٹ: "t",
    ث: "s",
    ج: "j",
    ح: "h",
    خ: "kh",
    د: "d",
    ڈ: "d",
    ذ: "z",
    ر: "r",
    ڑ: "r",
    ز: "z",
    ژ: "zh",
    س: "s",
    ش: "sh",
    ص: "s",
    ض: "z",
    ط: "t",
    ظ: "z",
    ع: "",
    غ: "gh",
    ف: "f",
    ق: "q",
    ك: "k",
    ک: "k",
    ل: "l",
    م: "m",
    ن: "n",
    ں: "n",
    ه: "h",
    ہ: "h",
    ھ: "h",
    ة: "a",
    ۃ: "a",
    ۂ: "a",
    ء: "'",
    چ: "ch",
    پ: "p",
    گ: "g",
    ی: "y",
    ے: "e",
    ۓ: "e",
    ۀ: "e",
    "\u067b": "b",
    "\u0680": "bh",
    "\u067f": "th",
    "\u067d": "t",
    "\u067a": "th",
    "\u0684": "j",
    "\u0683": "ny",
    "\u0687": "chh",
    "\u068a": "d",
    "\u068c": "dh",
    "\u068f": "d",
    "\u0699": "r",
    "\u06a6": "ph",
    "\u06aa": "k",
    "\u06b3": "g",
    "\u06b1": "ng",
    "\u06bb": "n",
  },
  marks: {
    "ْ": "",
    "ّ": "",
    ـ: "",
    "ٔ": "",
    "ٕ": "",
    "؟": "?",
    "،": ",",
    "؛": ";",
    "۔": ".",
    "\u06fe": "men",
    "\u06fd": "ain",
  },
  digits: {
    "٠": "0",
    "١": "1",
    "٢": "2",
    "٣": "3",
    "٤": "4",
    "٥": "5",
    "٦": "6",
    "٧": "7",
    "٨": "8",
    "٩": "9",
    "۰": "0",
    "۱": "1",
    "۲": "2",
    "۳": "3",
    "۴": "4",
    "۵": "5",
    "۶": "6",
    "۷": "7",
    "۸": "8",
    "۹": "9",
  },
  inherentVowel: "",
};

function alphabetTable(
  ranges: Array<[number, number]>,
  letters: Record<string, string>,
  extras?: Partial<ScriptTable>,
): ScriptTable {
  const consonants: Record<string, string> = {};
  for (const [char, roman] of Object.entries(letters)) {
    consonants[char] = roman;
    const upper = char.toUpperCase();
    if (upper !== char) {
      consonants[upper] =
        roman.length > 0 ? roman[0]!.toUpperCase() + roman.slice(1) : "";
    }
  }
  return {
    ranges,
    independentVowels: {},
    vowelSigns: {},
    consonants,
    marks: {},
    inherentVowel: "",
    ...extras,
  };
}

const Cyrillic = alphabetTable([[0x0400, 0x052f]], {
  а: "a",
  б: "b",
  в: "v",
  г: "g",
  д: "d",
  е: "e",
  ё: "yo",
  ж: "zh",
  з: "z",
  и: "i",
  й: "y",
  к: "k",
  л: "l",
  м: "m",
  н: "n",
  о: "o",
  п: "p",
  р: "r",
  с: "s",
  т: "t",
  у: "u",
  ф: "f",
  х: "kh",
  ц: "ts",
  ч: "ch",
  ш: "sh",
  щ: "shch",
  ъ: "",
  ы: "y",
  ь: "",
  э: "e",
  ю: "yu",
  я: "ya",
  і: "i",
  ї: "yi",
  є: "ye",
  ґ: "g",
  ў: "w",
  ј: "j",
  љ: "lj",
  њ: "nj",
  ћ: "ch",
  ђ: "dj",
  џ: "dzh",
  ѕ: "dz",
  ѓ: "gj",
  ќ: "kj",
});

const Greek = alphabetTable([[0x0370, 0x03ff]], {
  α: "a",
  β: "v",
  γ: "g",
  δ: "d",
  ε: "e",
  ζ: "z",
  η: "i",
  θ: "th",
  ι: "i",
  κ: "k",
  λ: "l",
  μ: "m",
  ν: "n",
  ξ: "x",
  ο: "o",
  π: "p",
  ρ: "r",
  σ: "s",
  ς: "s",
  τ: "t",
  υ: "y",
  φ: "f",
  χ: "ch",
  ψ: "ps",
  ω: "o",
  ά: "a",
  έ: "e",
  ή: "i",
  ί: "i",
  ό: "o",
  ύ: "y",
  ώ: "o",
  ϊ: "i",
  ϋ: "y",
  ΐ: "i",
  ΰ: "y",
});

const Hebrew = alphabetTable(
  [[0x0590, 0x05ff]],
  {
    א: "'",
    ב: "b",
    ג: "g",
    ד: "d",
    ה: "h",
    ו: "v",
    ז: "z",
    ח: "ch",
    ט: "t",
    י: "y",
    כ: "k",
    ך: "k",
    ל: "l",
    מ: "m",
    ם: "m",
    נ: "n",
    ן: "n",
    ס: "s",
    ע: "'",
    פ: "p",
    ף: "f",
    צ: "ts",
    ץ: "ts",
    ק: "k",
    ר: "r",
    ש: "sh",
    ת: "t",
  },
  {
    marks: {
      "\u05b0": "e",
      "\u05b1": "e",
      "\u05b2": "a",
      "\u05b3": "o",
      "\u05b4": "i",
      "\u05b5": "e",
      "\u05b6": "e",
      "\u05b7": "a",
      "\u05b8": "a",
      "\u05b9": "o",
      "\u05bb": "u",
      "\u05bc": "",
      "\u05bf": "",
      "\u05c1": "",
      "\u05c2": "",
      "\u05c7": "o",
      "\u05be": "-",
      "\u05f3": "'",
      "\u05f4": '"',
    },
  },
);

const HiraganaRomanization: Record<string, string> = {
  あ: "a",
  い: "i",
  う: "u",
  え: "e",
  お: "o",
  か: "ka",
  き: "ki",
  く: "ku",
  け: "ke",
  こ: "ko",
  さ: "sa",
  し: "shi",
  す: "su",
  せ: "se",
  そ: "so",
  た: "ta",
  ち: "chi",
  つ: "tsu",
  て: "te",
  と: "to",
  な: "na",
  に: "ni",
  ぬ: "nu",
  ね: "ne",
  の: "no",
  は: "ha",
  ひ: "hi",
  ふ: "fu",
  へ: "he",
  ほ: "ho",
  ま: "ma",
  み: "mi",
  む: "mu",
  め: "me",
  も: "mo",
  や: "ya",
  ゆ: "yu",
  よ: "yo",
  ら: "ra",
  り: "ri",
  る: "ru",
  れ: "re",
  ろ: "ro",
  わ: "wa",
  ゐ: "i",
  ゑ: "e",
  を: "o",
  ん: "n",
  が: "ga",
  ぎ: "gi",
  ぐ: "gu",
  げ: "ge",
  ご: "go",
  ざ: "za",
  じ: "ji",
  ず: "zu",
  ぜ: "ze",
  ぞ: "zo",
  だ: "da",
  ぢ: "ji",
  づ: "zu",
  で: "de",
  ど: "do",
  ば: "ba",
  び: "bi",
  ぶ: "bu",
  べ: "be",
  ぼ: "bo",
  ぱ: "pa",
  ぴ: "pi",
  ぷ: "pu",
  ぺ: "pe",
  ぽ: "po",
  ゔ: "vu",
  ぁ: "a",
  ぃ: "i",
  ぅ: "u",
  ぇ: "e",
  ぉ: "o",
  ゃ: "ya",
  ゅ: "yu",
  ょ: "yo",
  ゎ: "wa",
  ゕ: "ka",
  ゖ: "ke",
};

const KanaCombinations: Record<string, string> = {
  きゃ: "kya",
  きゅ: "kyu",
  きょ: "kyo",
  しゃ: "sha",
  しゅ: "shu",
  しょ: "sho",
  しぇ: "she",
  ちゃ: "cha",
  ちゅ: "chu",
  ちょ: "cho",
  ちぇ: "che",
  にゃ: "nya",
  にゅ: "nyu",
  にょ: "nyo",
  ひゃ: "hya",
  ひゅ: "hyu",
  ひょ: "hyo",
  みゃ: "mya",
  みゅ: "myu",
  みょ: "myo",
  りゃ: "rya",
  りゅ: "ryu",
  りょ: "ryo",
  ぎゃ: "gya",
  ぎゅ: "gyu",
  ぎょ: "gyo",
  じゃ: "ja",
  じゅ: "ju",
  じょ: "jo",
  じぇ: "je",
  びゃ: "bya",
  びゅ: "byu",
  びょ: "byo",
  ぴゃ: "pya",
  ぴゅ: "pyu",
  ぴょ: "pyo",
  てぃ: "ti",
  でぃ: "di",
  とぅ: "tu",
  どぅ: "du",
  ふぁ: "fa",
  ふぃ: "fi",
  ふぇ: "fe",
  ふぉ: "fo",
  うぃ: "wi",
  うぇ: "we",
  うぉ: "wo",
  ゔぁ: "va",
  ゔぃ: "vi",
  ゔぇ: "ve",
  ゔぉ: "vo",
};

function toHiraganaChar(char: string) {
  const codePoint = char.codePointAt(0) ?? 0;
  if (codePoint >= 0x30a1 && codePoint <= 0x30f6) {
    return String.fromCodePoint(codePoint - 0x60);
  }
  return char;
}

function isKanaCodePoint(codePoint: number) {
  return (
    (codePoint >= 0x3041 && codePoint <= 0x3096) ||
    (codePoint >= 0x30a1 && codePoint <= 0x30fa) ||
    codePoint === 0x30fc
  );
}

const ScriptTables: ScriptTable[] = [
  Devanagari,
  Bengali,
  Gurmukhi,
  Gujarati,
  Odia,
  Tamil,
  Telugu,
  Kannada,
  Malayalam,
  Arabic,
  Cyrillic,
  Greek,
  Hebrew,
];

const NativeScriptRegex =
  /[\u0370-\u03ff\u0400-\u052f\u0590-\u05ff\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff\u0900-\u097f\u0980-\u09ff\u0a00-\u0a7f\u0a80-\u0aff\u0b00-\u0b7f\u0b80-\u0bff\u0c00-\u0c7f\u0c80-\u0cff\u0d00-\u0d7f\ua8e0-\ua8ff\u3041-\u3096\u30a1-\u30fa\u30fc\uac00-\ud7a3]/;
const KanaRegex = /[\u3041-\u3096\u30a1-\u30fa\u30fc]/;
const HanRegex =
  /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]|[\ud840-\ud87f][\udc00-\udfff]/;
const HangulRegex = /[\uac00-\ud7a3]/;
const HanCharRegex =
  /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]|[\ud840-\ud87f][\udc00-\udfff]/;
const HangulCharRegex = /[\uac00-\ud7a3]/;

function tableFor(codePoint: number) {
  return ScriptTables.find((table) =>
    table.ranges.some(([start, end]) => codePoint >= start && codePoint <= end),
  );
}

//#region Japanese / Chinese / Korean engines

/** Compose base hiragana with a voicing/semi-voicing mark without `normalize`. */
const KanaVoicing: Record<string, string> = {
  "か\u3099": "が",
  "き\u3099": "ぎ",
  "く\u3099": "ぐ",
  "け\u3099": "げ",
  "こ\u3099": "ご",
  "さ\u3099": "ざ",
  "し\u3099": "じ",
  "す\u3099": "ず",
  "せ\u3099": "ぜ",
  "そ\u3099": "ぞ",
  "た\u3099": "だ",
  "ち\u3099": "ぢ",
  "つ\u3099": "づ",
  "て\u3099": "で",
  "と\u3099": "ど",
  "は\u3099": "ば",
  "ひ\u3099": "び",
  "ふ\u3099": "ぶ",
  "へ\u3099": "べ",
  "ほ\u3099": "ぼ",
  "は\u309a": "ぱ",
  "ひ\u309a": "ぴ",
  "ふ\u309a": "ぷ",
  "へ\u309a": "ぺ",
  "ほ\u309a": "ぽ",
  "う\u3099": "ゔ",
  "ウ\u3099": "ヴ",
};

const MAX_JAPANESE_KEY = 6;

/** Lazily parsed JMdict/KANJIDIC reading tables. */
type JapaneseTables = {
  words: Map<string, string>;
  stems: Map<string, Array<{ kind: string; suffix: string; reading: string }>>;
  on: Map<string, string>;
  kun: Map<string, string>;
  okuri: Map<string, Array<{ suffix: string; stem: string }>>;
};

let JapaneseTablesCache: JapaneseTables | null = null;

function parseTabRows(data: string) {
  const map = new Map<string, string>();
  for (const line of data.split("\n")) {
    const tab = line.indexOf("\t");
    if (tab > 0) map.set(line.slice(0, tab), line.slice(tab + 1));
  }
  return map;
}

function japaneseTables(): JapaneseTables {
  if (!JapaneseTablesCache) {
    const stems = new Map<
      string,
      Array<{ kind: string; suffix: string; reading: string }>
    >();
    for (const [prefix, raw] of parseTabRows(JapaneseStemData)) {
      const entries = raw.split(",").flatMap((entry) => {
        const eq = entry.indexOf("=");
        if (eq < 1) return [];
        return [
          {
            kind: entry[0]!,
            suffix: entry.slice(1, eq),
            reading: entry.slice(eq + 1),
          },
        ];
      });
      if (entries.length > 0) stems.set(prefix, entries);
    }
    const okuri = new Map<string, Array<{ suffix: string; stem: string }>>();
    for (const [kanji, raw] of parseTabRows(JapaneseOkuriganaData)) {
      okuri.set(
        kanji,
        raw.split(",").flatMap((entry) => {
          const eq = entry.indexOf("=");
          if (eq < 1) return [];
          return [{ suffix: entry.slice(0, eq), stem: entry.slice(eq + 1) }];
        }),
      );
    }
    JapaneseTablesCache = {
      words: parseTabRows(JapaneseWordData),
      stems,
      on: parseTabRows(JapaneseOnData),
      kun: parseTabRows(JapaneseKunData),
      okuri,
    };
  }
  return JapaneseTablesCache;
}

/** Godan verb endings: dictionary-form kana -> stem-vowel kana row. */
const JapaneseGodanRows: Record<string, string> = {
  う: "あいうえお",
  く: "かきくけこ",
  ぐ: "がぎぐげご",
  す: "さしすせそ",
  つ: "たちつてと",
  ぬ: "なぬねの",
  ぶ: "ばびぶべぼ",
  む: "まみむめも",
  る: "らりるれろ",
};
const JapaneseIchidanStems =
  "いきぎしじちぢにひびぴみりえけげせぜてでねへべぺめれ";

function isKanaChar(char: string) {
  const code = char.codePointAt(0) ?? 0;
  return (
    (code >= 0x3041 && code <= 0x3096) || (code >= 0x30a1 && code <= 0x30fa)
  );
}

/** Whether `kana` can be the first character after an inflected stem. */
function stemAllows(kind: string, suffix: string, kana: string) {
  if (kind === "s") return suffix === "する" && "しさすせそ".includes(kana);
  if (kind === "g") {
    const row = JapaneseGodanRows[suffix] ?? "";
    return row.includes(kana) || kana === "っ";
  }
  if (kind === "a") return "いくかけさっ".includes(kana);
  return JapaneseIchidanStems.includes(kana);
}

/**
 * Resolve kanji in a Japanese line to hiragana using JMdict common words
 * (longest match) and inflected verb/adjective stems, with a KANJIDIC
 * jouyou-kanji fallback (okurigana-aware kun reading, else on reading).
 * Returns `null` only when a kanji has no reading at all, so the line stays
 * intact instead of being half-romanized.
 */
function resolveJapaneseKanji(text: string): string | null {
  const { words, stems, on, kun, okuri } = japaneseTables();
  const chars = [...text];
  let out = "";
  let index = 0;
  const len = chars.length;

  outer: while (index < len) {
    const char = chars[index]!;
    if (!HanCharRegex.test(char)) {
      out += char;
      index++;
      continue;
    }

    // 1. Longest dictionary word match (multi-kanji words only).
    for (
      let size = Math.min(MAX_JAPANESE_KEY, len - index);
      size >= 2;
      size--
    ) {
      const key = chars.slice(index, index + size).join("");
      const reading = words.get(key);
      if (reading) {
        out += reading;
        index += size;
        continue outer;
      }
    }

    // 2. Inflected verb/adjective stem: kanji prefix + stem-vowel kana.
    for (let psize = Math.min(4, len - index - 1); psize >= 1; psize--) {
      const prefix = chars.slice(index, index + psize).join("");
      const entries = stems.get(prefix);
      if (!entries) continue;
      const next = chars[index + psize]!;
      if (!isKanaChar(next)) continue;
      const hit = entries.find((entry) =>
        stemAllows(entry.kind, entry.suffix, next),
      );
      if (!hit) continue;
      let end = index + psize;
      while (end < len && (isKanaChar(chars[end]!) || chars[end] === "ー")) {
        end++;
      }
      out += hit.reading + chars.slice(index + psize, end).join("");
      index = end;
      continue outer;
    }

    // 3. Okurigana-aware single kanji: 古びた -> ふるびた, 帰れない -> かえれない.
    const next = chars[index + 1];
    if (next && isKanaChar(next)) {
      let end = index + 1;
      while (end < len && (isKanaChar(chars[end]!) || chars[end] === "ー")) {
        end++;
      }
      const run = chars.slice(index + 1, end).join("");
      const okurigana = okuri.get(char);
      if (okurigana) {
        const exact = okurigana.find((entry) => entry.suffix === run);
        const prefixed = okurigana.find((entry) =>
          entry.suffix.startsWith(run[0] ?? "\u0000"),
        );
        const hit = exact ?? prefixed;
        if (hit) {
          const overlap = hit.stem.endsWith(hit.suffix) ? hit.suffix : null;
          out +=
            (overlap
              ? hit.stem.slice(0, hit.stem.length - overlap.length)
              : hit.stem) + run;
          index = end;
          continue;
        }
        const kunReading = kun.get(char);
        if (kunReading) {
          out += kunReading + run;
          index = end;
          continue;
        }
      } else {
        const wordReading = words.get(char);
        if (wordReading) {
          out += wordReading + run;
          index = end;
          continue;
        }
        const kunReading = kun.get(char);
        if (kunReading) {
          out += kunReading + run;
          index = end;
          continue;
        }
      }
    } else {
      // 3b. Single-kanji noun words (姿=すがた, 光=ひかり, 夜=よる) only at a
      //     word boundary so okurigana readings win.
      const singleWord = words.get(char);
      if (singleWord) {
        out += singleWord;
        index++;
        continue;
      }
    }

    // 4. Single kanji: jouyou on reading, then kun reading.
    const fallback = on.get(char) ?? kun.get(char);
    if (fallback) {
      out += fallback;
      index++;
      continue;
    }
    return null;
  }
  return out;
}

/** Convert Han runs to Hanyu Pinyin while preserving other characters. */
function romanizeHanRuns(text: string): string {
  const runs = text.match(
    /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]+|[\ud840-\ud87f][\udc00-\udfff]+|[^\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\ud840-\ud87f\udc00-\udfff]+/g,
  );
  if (!runs) return text;
  return runs
    .map((run) => {
      if (!HanCharRegex.test(run)) return run;
      try {
        return pinyin(run, {
          toneType: "none",
          type: "string",
          separator: " ",
        });
      } catch {
        return run;
      }
    })
    .join("");
}

/** Convert Hangul runs with aromanize (pronunciation-aware rules). */
function romanizeHangulRuns(text: string): string {
  const runs = text.match(/[\uac00-\ud7a3]+|[^\uac00-\ud7a3]+/g);
  if (!runs) return text;
  return runs
    .map((run) => {
      if (!HangulCharRegex.test(run)) return run;
      try {
        return aromanize.romanize(run);
      } catch {
        return run;
      }
    })
    .join("");
}

//#endregion

function isBoundary(char: string | undefined) {
  if (char === undefined) return true;
  if (/\s/.test(char)) return true;
  if (/[.,!?;:()\[\]{}'"“”‘’\-–—/\\|…]/.test(char)) return true;
  if ("।॥؟،؛۔".includes(char)) return true;
  return false;
}

function matchLexiconWord(chars: string[], index: number, table: ScriptTable) {
  if (!table.lexicon) return undefined;
  if (index > 0 && !isBoundary(chars[index - 1])) return undefined;
  for (const [native, roman] of Object.entries(table.lexicon)) {
    const wordChars = [...native];
    if (wordChars.length === 0) continue;
    if (!wordChars.every((c, offset) => chars[index + offset] === c)) continue;
    if (!isBoundary(chars[index + wordChars.length])) continue;
    return { roman, length: wordChars.length };
  }
  return undefined;
}

const ArabicScriptRegex = /[\u0600-\u06ff\u0750-\u077f]/;

/** True when the consonant at `index` starts a word (not a suffix/cluster). */
function isWordInitial(chars: string[], index: number) {
  if (index <= 0) return true;
  // Skip nukta so a nukta does not make a consonant look non-initial.
  let prev = chars[index - 1];
  if (prev === "\u093c" && index >= 2) prev = chars[index - 2];
  return isBoundary(prev);
}

/**
 * Hindi schwa syncope: a bare non-initial consonant loses its inherent "a"
 * when the next consonant carries a vowel sign (मुझको -> mujhko, इतना -> itna,
 * कजरा -> kajra). Clusters (virama) and word-initial syllables keep the "a".
 */
function hasFollowingCV(chars: string[], index: number, table: ScriptTable) {
  let j = index + 1;
  if (chars[j] === table.nukta || chars[j] === "\u093c") j++;
  const nextConsonant = chars[j];
  if (!nextConsonant || table.consonants[nextConsonant] === undefined)
    return false;
  let k = j + 1;
  if (chars[k] === table.nukta || chars[k] === "\u093c") k++;
  const sign = chars[k];
  return sign !== undefined && table.vowelSigns[sign] !== undefined;
}

/** Common Urdu/Persian function words and short forms not derived letter-wise. */
const UrduWordLexicon: Record<string, string> = {
  ا: "a",
  آ: "aa",
  افریں: "afreen",
  آنکھوں: "aankhon",
  سوا: "siwa",
  على: "ala",
  إلى: "ila",
  عني: "anni",
  ولا: "wala",
  ولو: "walaw",
  میں: "mein",
  ہے: "hai",
  ہیں: "hain",
  ہوں: "hun",
  تھا: "tha",
  تھی: "thi",
  تھے: "the",
  کہ: "ke",
  یہ: "yeh",
  وہ: "wo",
  نہ: "na",
  ہی: "hi",
  بھی: "bhi",
  کی: "ki",
  کا: "ka",
  کے: "ke",
  کو: "ko",
  سے: "se",
  پر: "par",
  اور: "aur",
  کیا: "kya",
  نہیں: "nahin",
  کچھ: "kuch",
  بہت: "bahut",
  ایک: "ek",
  ہم: "hum",
  آپ: "aap",
  تو: "tu",
  کوئی: "koi",
  کبھی: "kabhi",
  دل: "dil",
  تم: "tum",
  گھر: "ghar",
  سب: "sab",
  اب: "ab",
  جب: "jab",
  تب: "tab",
  بس: "bas",
  من: "man",
  تن: "tan",
  جاں: "jaan",
  جان: "jaan",
  پیا: "piya",
  سجن: "sajan",
  ماہی: "maahi",
  نظر: "nazar",
  خود: "khud",
  کیوں: "kyun",
  کہاں: "kahan",
  یہاں: "yahan",
  وہاں: "wahan",
  پھر: "phir",
  صرف: "sirf",
  شام: "shaam",
  رات: "raat",
  دن: "din",
  بات: "baat",
  یاد: "yaad",
  زندگی: "zindagi",
  محبت: "mohabbat",
  دوست: "dost",
  دنیا: "duniya",
  آسمان: "aasmaan",
  زمین: "zameen",
  ہوا: "hawa",
  پانی: "paani",
  آگ: "aag",
  چاند: "chaand",
  تارے: "taare",
  خواب: "khwaab",
  آنکھیں: "aankhein",
  آنکھ: "aankh",
  پتا: "pata",
  رستہ: "rasta",
  سفر: "safar",
  سپنا: "sapna",
  سچ: "sach",
  جھوٹ: "jhooth",
  آج: "aaj",
  کل: "kal",
  پھول: "phool",
  درد: "dard",
  خوشی: "khushi",
  غم: "gham",
  عشق: "ishq",
  وفا: "wafa",
  دعا: "dua",
  خدا: "khuda",
  یا: "ya",
  موقع: "mauqa",
  وقت: "waqt",
  لمحہ: "lamha",
  لمحے: "lamhe",
  یادوں: "yaadon",
  خوابوں: "khwaabon",
  لیے: "liye",
  لیا: "liya",
  دیا: "diya",
  گیا: "gaya",
  گی: "gayi",
  رہا: "raha",
  رہی: "rahi",
  رہے: "rahe",
  تمہیں: "tumhein",
  کیسے: "kaise",
  بتاؤں: "bataun",
  دیکھا: "dekha",
  نے: "ne",
  ہوئی: "hui",
  ہوئے: "hue",
  تیرے: "tere",
  میرے: "mere",
  سارے: "saare",
  تیرا: "tera",
  میرا: "mera",
  سانسوں: "saanson",
  دھڑکن: "dhadkan",
  صدا: "sada",
  دور: "door",
  پاس: "paas",
  پیار: "pyaar",
  تیری: "teri",
  یادیں: "yaadein",
  ساری: "saari",
  باتیں: "baatein",
  تجھ: "tujh",
  تجھے: "tujhe",
  مجھ: "mujh",
  مجھے: "mujhe",
  کس: "kis",
  بے: "be",
  بتا: "bata",
  طرح: "tarah",
  ٹوٹا: "toota",
  چاہا: "chaaha",
  پوجا: "pooja",
  جیا: "jiya",
  بسایا: "basaya",
  گنوایا: "ganwaaya",
  پایا: "paaya",
  کہوں: "kahoon",
  بھلاؤں: "bhulaoon",
  ہائے: "haye",
};

const ArabicDiacritics = /[\u0640\u064b-\u065f\u0670]/g;
const ArabicVowelLetters = new Set([
  "ا",
  "آ",
  "أ",
  "إ",
  "ى",
  "و",
  "ی",
  "ي",
  "ے",
  "ۓ",
  "ۀ",
  "ة",
  "ۃ",
  "ۂ",
  "ؤ",
  "ئ",
]);

/**
 * Urdu/Arabic-script romanization: dictionary words first (function words,
 * common nouns), then letter-by-letter. Arabic script omits short vowels, so
 * a naive table gives consonant clusters (دل کی بات -> dl ky bat). Inserting a
 * default "a" vowel between consonants, treating ھ as an aspirate digraph and
 * ی before ا/آ/و as consonant y keeps the output readable without claiming to
 * be a full Urdu lexicon.
 */
function transliterateArabic(text: string, lexicon: Record<string, string>) {
  const words = text.split(/(\s+)/);
  return words
    .map((token) => {
      if (!token || /^\s+$/.test(token)) return token;
      // Preserve leading/trailing punctuation.
      // Arabic punctuation (،؛؟۔) lives in the same Unicode block as the
      // letters, so exclude it from the "core" word before lexicon lookup.
      const match = token.match(
        /^([^\u0600-\u06ff\u0750-\u077f]*)((?:(?![،؛؟۔])[\u0600-\u06ff\u0750-\u077f])+)(.*)$/,
      );
      if (!match) return token;
      const [, prefix, rawCore, suffix] = match;
      const core = rawCore!.replace(ArabicDiacritics, "");
      const known = lexicon[core];
      if (known) return `${prefix}${known}${suffix}`;
      // Letter-by-letter with a default vowel between consonants to avoid
      // unpronounceable clusters (e.g. دل -> dil, بات -> baat).
      const letters = [...core].filter((ch) => ch !== "\u0621"); // standalone hamza
      const yAsConsonant = (index: number, prevConsonant: boolean) => {
        if (letters[index] !== "ی" && letters[index] !== "ي") return false;
        if (!prevConsonant) return true;
        const after = letters[index + 1];
        return after === "ا" || after === "آ" || after === "و";
      };
      let out = "";
      let prevConsonant = false;
      const consonants = Arabic.consonants;
      for (let i = 0; i < letters.length; i++) {
        const ch = letters[i]!;
        const next = letters[i + 1];
        if (ch === "ی" || ch === "ي") {
          if (yAsConsonant(i, prevConsonant)) {
            out += "y";
            prevConsonant = true;
            if (
              next !== undefined &&
              !ArabicVowelLetters.has(next) &&
              next !== "ھ" &&
              consonants[next] !== undefined
            ) {
              out += "a";
            }
          } else if (prevConsonant) {
            out += "i";
            prevConsonant = false;
          } else {
            out += "y";
            prevConsonant = true;
          }
          continue;
        }
        if (
          ch === "ا" ||
          ch === "آ" ||
          ch === "أ" ||
          ch === "إ" ||
          ch === "ى"
        ) {
          if (ch === "إ") out += "i";
          else if (ch === "أ") out += "a";
          else if (ch === "ا") {
            const before = letters[i - 1];
            out += i === 0 || before === "ع" || before === "ء" ? "a" : "aa";
          } else out += "aa";
          prevConsonant = false;
          continue;
        }
        if (ch === "ے" || ch === "ۓ" || ch === "ۀ") {
          out += "e";
          prevConsonant = false;
          continue;
        }
        if (ch === "و") {
          out += prevConsonant ? "u" : "w";
          prevConsonant = false;
          continue;
        }
        if (ch === "ؤ") {
          out += "o";
          prevConsonant = false;
          continue;
        }
        if (ch === "ئ") {
          if (next !== undefined && ArabicVowelLetters.has(next)) {
            out += "y";
            prevConsonant = true;
          } else {
            out += "i";
            prevConsonant = false;
          }
          continue;
        }
        if (ch === "ھ") {
          out += "h";
          prevConsonant = true;
          continue;
        }
        const consonant = consonants[ch];
        if (consonant === undefined) {
          out += ch;
          prevConsonant = false;
          continue;
        }
        out += consonant;
        const nextNext = letters[i + 2];
        const nextIsConsonantalY =
          (next === "ی" || next === "ي") &&
          (nextNext === "ا" || nextNext === "آ" || nextNext === "و");
        if (next === "ھ") {
          // Aspirated digraph: بھ -> bh, جھ -> jh, کھ -> kh, ...
          out += "h";
          i++;
          const after = letters[i + 1];
          if (
            after !== undefined &&
            !ArabicVowelLetters.has(after) &&
            after !== "ھ" &&
            consonants[after] !== undefined
          ) {
            out += "a";
          }
        } else if (nextIsConsonantalY) {
          // ح ي ا ت ي -> hayaati (the yeh is a consonant, so keep the vowel before it).
          if (consonant !== "") out += "a";
        } else if (
          consonant !== "" &&
          next !== undefined &&
          !ArabicVowelLetters.has(next) &&
          next !== "ھ" &&
          consonants[next] !== undefined
        ) {
          // Arabic script omits short vowels: insert a default "a" between
          // two consonants (دل -> dil handled by lexicon; بات -> baat by alif).
          out += "a";
        }
        prevConsonant = true;
      }
      return `${prefix}${out}${suffix}`;
    })
    .join("")
    .replaceAll("؟", "?")
    .replaceAll("،", ",")
    .replaceAll("؛", ";")
    .replaceAll("۔", ".");
}

function transliterate(text: string): string {
  // Japanese: kanji lines resolve through the curated reading dictionary;
  // unknown kanji leave the whole line untouched instead of half-romanizing.
  if (HanRegex.test(text)) {
    if (KanaRegex.test(text)) {
      const resolved = resolveJapaneseKanji(text);
      return resolved === null ? text : transliterate(resolved);
    }
    return romanizeHanRuns(text);
  }
  if (HangulRegex.test(text)) return romanizeHangulRuns(text);
  if (!NativeScriptRegex.test(text)) return text;

  // No `String.prototype.normalize` dependency: Android JS engines may omit it.
  // Arabic-script (Urdu) text: dictionary words first, then letter rules.
  if (ArabicScriptRegex.test(text)) {
    return transliterateArabic(text, UrduWordLexicon);
  }
  const chars = [...text];
  let output = "";
  let geminate = false;
  let pendingGeminate = false;

  for (let index = 0; index < chars.length; index++) {
    const char = chars[index]!;
    const codePoint = char.codePointAt(0) ?? 0;

    // Zero-width/format characters.
    if (
      codePoint === 0x200c ||
      codePoint === 0x200d ||
      (codePoint >= 0xfe00 && codePoint <= 0xfe0f) ||
      codePoint === 0xfeff
    ) {
      continue;
    }

    // Kana voicing marks compose with the previous kana.
    if (codePoint === 0x3099 || codePoint === 0x309a) {
      const prev = chars[index - 1];
      if (prev && KanaVoicing[prev + char]) {
        // Already handled when the previous kana was read; ignore here.
        continue;
      }
      continue;
    }

    // Combining marks: handle decomposed Cyrillic pairs, otherwise drop only
    // when attached to a non-Latin base (Latin-only text returns early).
    if (codePoint >= 0x0300 && codePoint <= 0x036f) {
      const prev = chars[index - 1];
      if (prev === "е" && codePoint === 0x0308) {
        output = output.slice(0, -1) + "yo";
      } else if (prev === "Е" && codePoint === 0x0308) {
        output = output.slice(0, -1) + "Yo";
      } else if (prev === "и" && codePoint === 0x0306) {
        output = output.slice(0, -1) + "y";
      } else if (prev === "И" && codePoint === 0x0306) {
        output = output.slice(0, -1) + "Y";
      } else if (prev && /[A-Za-z]/.test(prev)) {
        output += char;
      }
      continue;
    }

    // Compose decomposed kana (e.g. か + U+3099) by peeking at the next char.
    if (isKanaCodePoint(codePoint)) {
      const nextMark = chars[index + 1];
      if (
        nextMark &&
        (nextMark.codePointAt(0) === 0x3099 ||
          nextMark.codePointAt(0) === 0x309a)
      ) {
        const lower = toHiraganaChar(char);
        const upper = char;
        const voiced =
          KanaVoicing[lower + nextMark] ?? KanaVoicing[upper + nextMark];
        if (voiced) {
          // Re-run the loop with the composed kana by replacing in place.
          chars[index] = voiced;
          chars.splice(index + 1, 1);
          index--;
          continue;
        }
      }
    }
    // Similarly compose decomposed Cyrillic base+mark before translation.
    if (
      (char === "е" || char === "Е" || char === "и" || char === "И") &&
      chars[index + 1] &&
      chars[index + 1]!.codePointAt(0) === 0x0308
    ) {
      output += char === "е" ? "yo" : "Yo";
      index++;
      continue;
    }
    if (
      (char === "и" || char === "И") &&
      chars[index + 1] &&
      chars[index + 1]!.codePointAt(0) === 0x0306
    ) {
      output += char === "и" ? "y" : "Y";
      index++;
      continue;
    }

    if (codePoint === 0x30fc) {
      const last = output.slice(-1).toLowerCase();
      if ("aeiou".includes(last)) output += last;
      geminate = false;
      continue;
    }

    if (isKanaCodePoint(codePoint)) {
      const hiragana = toHiraganaChar(char);
      if (hiragana === "っ") {
        geminate = true;
        continue;
      }
      let romaji: string | undefined;
      const next = chars[index + 1];
      if (next) {
        const combo = KanaCombinations[hiragana + toHiraganaChar(next)];
        if (combo) {
          romaji = combo;
          index++;
        }
      }
      romaji ??= HiraganaRomanization[hiragana];
      if (romaji === undefined) {
        output += char;
        geminate = false;
        continue;
      }
      if (geminate) {
        const first = romaji.match(/^[a-z]/)?.[0];
        if (first) romaji = first + romaji;
        geminate = false;
      }
      output += romaji;
      continue;
    }

    if (geminate) {
      output += "tsu";
      geminate = false;
    }

    const table = tableFor(codePoint);
    if (!table) {
      output += char;
      continue;
    }

    const lexiconWord = matchLexiconWord(chars, index, table);
    if (lexiconWord) {
      output += lexiconWord.roman;
      index += lexiconWord.length - 1;
      continue;
    }

    if (table.geminationMark && char === table.geminationMark) {
      pendingGeminate = true;
      continue;
    }

    if (table.consonants[char] !== undefined) {
      let nextIndex = index + 1;
      const hasNukta = table.nukta && chars[nextIndex] === table.nukta;
      if (hasNukta) nextIndex++;
      const afterNukta = chars[nextIndex];

      let consonant =
        hasNukta && table.nuktaConsonants?.[char] !== undefined
          ? table.nuktaConsonants[char]!
          : table.consonants[char]!;
      if (pendingGeminate) {
        const first = consonant.match(/^[a-z]/)?.[0];
        if (first) consonant = first + consonant;
        pendingGeminate = false;
      }
      // Palatal nasal in a conjunct is "n" (চঞ্চল -> chanchal), not "ny".
      if (afterNukta === table.virama && consonant === "ny") consonant = "n";
      // Malayalam ന്റ -> nte and റ്റ -> tta (alveolar stop, not "r").
      if (table === Malayalam && afterNukta === table.virama) {
        const nextConsonant = chars[nextIndex + 1];
        if (char === "ന" && nextConsonant === "റ") {
          output += "nt";
          index = nextIndex + 1;
          continue;
        }
        if (char === "റ" && nextConsonant === "റ") {
          output += "tt";
          index = nextIndex + 1;
          continue;
        }
      }
      output += consonant;

      // Two-sign decomposed vowels (e.g. Bengali ে + া).
      const comboKey =
        afterNukta && chars[nextIndex + 1] !== undefined
          ? afterNukta + chars[nextIndex + 1]
          : undefined;
      const comboValue = comboKey && table.vowelSignCombinations?.[comboKey];

      if (afterNukta === table.virama) {
        index = nextIndex;
      } else if (comboValue !== undefined) {
        output += comboValue;
        index = nextIndex + 1;
      } else if (afterNukta && table.vowelSigns[afterNukta] !== undefined) {
        let signValue = table.vowelSigns[afterNukta]!;
        const afterSign = chars[nextIndex + 1];
        const afterAfterSign = chars[nextIndex + 2];
        const isNasal =
          afterSign === "ं" || afterSign === "ँ" || afterSign === "ఁ";
        const isFinalSign =
          nextIndex === chars.length - 1 ||
          isBoundary(afterSign) ||
          (isNasal && isBoundary(afterAfterSign));
        if (
          table.finalLongAShortening &&
          afterNukta &&
          table.vowelSigns[afterNukta] === "aa" &&
          isFinalSign
        ) {
          signValue = "a";
        } else if (
          table.finalLongAShortening &&
          afterNukta === "े" &&
          afterSign === "ं"
        ) {
          // में -> mein (e + anusvara).
          signValue = "ein";
          index = nextIndex + 1;
        }
        output += signValue;
        if (index !== nextIndex + 1) index = nextIndex;
      } else if ("ൺൻർൽൾൿ".includes(char)) {
        // Malayalam chillus are pure consonants; no inherent vowel.
      } else if (table.finalSchwaDeletion && isBoundary(afterNukta)) {
        // Silent word-final schwa (e.g. आज -> "aaj", रात -> "raat").
        if (hasNukta) index = nextIndex - 1;
      } else if (
        table.internalSchwaDeletion &&
        !isWordInitial(chars, index) &&
        chars[index - 1] !== table.virama &&
        hasFollowingCV(chars, index, table)
      ) {
        // Hindi schwa syncope (मुझको -> mujhko, कजरा -> kajra).
        if (hasNukta) index = nextIndex - 1;
      } else {
        output += table.inherentVowel ?? "";
        if (hasNukta) index = nextIndex - 1;
      }
      continue;
    }

    if (table.independentVowels[char] !== undefined) {
      let vowel = table.independentVowels[char]!;
      const prev = chars[index - 1];
      const prevIsVowel =
        prev !== undefined &&
        (table.vowelSigns[prev] !== undefined ||
          table.independentVowels[prev] !== undefined);
      // Word-final independent long ī shortens (कोई -> koi, ગઈ -> gai).
      if (
        vowel === "ii" &&
        (index === chars.length - 1 || isBoundary(chars[index + 1]))
      ) {
        vowel = "i";
      } else if (
        table.vowelGlide &&
        prevIsVowel &&
        (vowel === "e" || vowel === "ai")
      ) {
        // ਵਾਲ਼ੀਏ -> vaaliye, ਆਏ -> aaye.
        vowel = `y${vowel}`;
      } else if (
        table.vowelGlide &&
        prevIsVowel &&
        (vowel === "o" || vowel === "au")
      ) {
        vowel = `v${vowel}`;
      } else if (
        table.finalLongAShortening &&
        char === "आ" &&
        (index === chars.length - 1 || isBoundary(chars[index + 1]))
      ) {
        // हुआ -> hua, दुआ -> dua.
        vowel = "a";
      } else if (
        table.finalLongAShortening &&
        prevIsVowel &&
        (char === "ए" || char === "ऐ")
      ) {
        // बताए -> bataye, लगाए -> lagaye, गए -> gaye.
        vowel = `y${vowel}`;
      } else if (
        table.finalLongAShortening &&
        prevIsVowel &&
        (char === "ओ" || char === "औ")
      ) {
        vowel = `v${vowel}`;
      }
      output += vowel;
    } else if (table.vowelSigns[char] !== undefined) {
      const next = chars[index + 1];
      const comboValue =
        next !== undefined
          ? table.vowelSignCombinations?.[char + next]
          : undefined;
      if (comboValue !== undefined) {
        output += comboValue;
        index++;
      } else if (
        table.finalLongAShortening &&
        table.vowelSigns[char] === "aa" &&
        (index === chars.length - 1 || isBoundary(next))
      ) {
        // Word-final long ā shortens in Hindi (तेरा -> tera, पिया -> piya,
        // स्टोरियाँ -> storiyan).
        output += "a";
      } else if (char === "े" && next === "ं" && table.finalLongAShortening) {
        // में -> mein (e + anusvara).
        output += "ein";
        index++;
      } else {
        output += table.vowelSigns[char];
      }
    } else if (table.marks?.[char] !== undefined) {
      let mark = table.marks[char]!;
      if (mark === "n") {
        const nextChar = chars[index + 1];
        const nextRoman = nextChar ? table.consonants[nextChar] : undefined;
        if (
          nextRoman === "p" ||
          nextRoman === "ph" ||
          nextRoman === "b" ||
          nextRoman === "bh" ||
          nextRoman === "m"
        ) {
          mark = "m";
        } else if (table.finalAnusvaraM && isBoundary(nextChar)) {
          mark = "m";
        }
      }
      output += mark;
    } else if (table.digits?.[char] !== undefined) {
      output += table.digits[char];
    } else if (char === table.virama) {
      continue;
    } else if (
      table.ranges.some(
        ([start, end]) => codePoint >= start && codePoint <= end,
      )
    ) {
      // Unknown native glyph: preserve it rather than silently deleting text.
      output += char;
    } else {
      output += char;
    }
  }

  return output;
}

/** Convert a single string to Latin script; Latin-only text is untouched. */
export function romanizeText(text: string) {
  return transliterate(text);
}

/** Romanize parsed lyrics while preserving every line/word timestamp. */
export function romanizeLyrics(
  lyrics: string | SynchronizedLine[],
): string | SynchronizedLine[] {
  if (Array.isArray(lyrics)) {
    return lyrics.map((line) => {
      const joined = line.words.map((word) => word.word).join("");
      // Do not half-romanize a Japanese line whose kanji can't be resolved.
      if (
        KanaRegex.test(joined) &&
        HanRegex.test(joined) &&
        resolveJapaneseKanji(joined) === null
      ) {
        return line;
      }
      return {
        ...line,
        words: line.words.map((word) => ({
          ...word,
          word: romanizeText(word.word),
        })),
      };
    });
  }
  return romanizeText(lyrics);
}
