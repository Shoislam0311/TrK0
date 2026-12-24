// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { pinyin } from "pinyin-pro";
import aromanize from "aromanize";

import type { SynchronizedLine } from "./parser/utils";
import { JapaneseReadings } from "./japaneseReadings";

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
    "ી": "i",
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
    ஏ: "ee",
    ஐ: "ai",
    ஒ: "o",
    ஓ: "oo",
    ஔ: "au",
  },
  vowelSigns: {
    "ா": "aa",
    "ி": "i",
    "ீ": "ii",
    "ு": "u",
    "ூ": "uu",
    "ெ": "e",
    "ே": "ee",
    "ை": "ai",
    "ொ": "o",
    "ோ": "oo",
    "ௌ": "au",
  },
  vowelSignCombinations: {
    "\u0bc6\u0bbe": "o",
    "\u0bc7\u0bbe": "oo",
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
    ఏ: "ee",
    ఐ: "ai",
    ఒ: "o",
    ఓ: "oo",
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
    "ే": "ee",
    "ై": "ai",
    "ొ": "o",
    "ో": "oo",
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
    ಏ: "ee",
    ಐ: "ai",
    ಒ: "o",
    ಓ: "oo",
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
    "ೇ": "ee",
    "ೈ": "ai",
    "ೊ": "o",
    "ೋ": "oo",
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
    ഏ: "ee",
    ഐ: "ai",
    ഒ: "o",
    ഓ: "oo",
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
    "േ": "ee",
    "ൈ": "ai",
    "ൊ": "o",
    "ോ": "oo",
    "ൌ": "au",
  },
  vowelSignCombinations: {
    "\u0d46\u0d3e": "o",
    "\u0d47\u0d3e": "oo",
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
  marks: { "ം": "n", "ഃ": "h", "ഁ": "n", "്": "", "ൗ": "au" },
  finalSchwaDeletion: true,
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
    ع: "a",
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
    ة: "h",
    ۃ: "h",
    ۂ: "h",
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

/**
 * Resolve kanji in a Japanese line to hiragana using the curated dictionary.
 * Returns `null` when any kanji is unknown so the line is preserved intact
 * instead of being half-romanized.
 */
function resolveJapaneseKanji(text: string): string | null {
  const chars = [...text];
  let out = "";
  let index = 0;
  while (index < chars.length) {
    const char = chars[index]!;
    if (!HanCharRegex.test(char)) {
      out += char;
      index++;
      continue;
    }
    let matched = false;
    const max = Math.min(MAX_JAPANESE_KEY, chars.length - index);
    for (let len = max; len >= 1; len--) {
      const key = chars.slice(index, index + len).join("");
      const reading = JapaneseReadings[key];
      if (reading) {
        out += reading;
        index += len;
        matched = true;
        break;
      }
    }
    if (!matched) return null;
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
        output += table.vowelSigns[afterNukta];
        index = nextIndex;
      } else if (table.finalSchwaDeletion && isBoundary(afterNukta)) {
        // Silent word-final schwa (e.g. आज -> "aaj", रात -> "raat").
        if (hasNukta) index = nextIndex - 1;
      } else {
        output += table.inherentVowel ?? "";
        if (hasNukta) index = nextIndex - 1;
      }
      continue;
    }

    if (table.independentVowels[char] !== undefined) {
      output += table.independentVowels[char];
    } else if (table.vowelSigns[char] !== undefined) {
      const next = chars[index + 1];
      const comboValue =
        next !== undefined
          ? table.vowelSignCombinations?.[char + next]
          : undefined;
      if (comboValue !== undefined) {
        output += comboValue;
        index++;
      } else {
        output += table.vowelSigns[char];
      }
    } else if (table.marks?.[char] !== undefined) {
      output += table.marks[char];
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
