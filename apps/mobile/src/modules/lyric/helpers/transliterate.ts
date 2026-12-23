// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import type { SynchronizedLine } from "./parser/utils";

/**
 * Offline rule-based romanization for Indic and Arabic-script lyrics.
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
    क़: "q",
    ख़: "kh",
    ग़: "gh",
    ज़: "z",
    ड़: "r",
    ढ़: "rh",
    फ़: "f",
    य़: "y",
  },
  marks: { "ं": "n", "ँ": "n", "ः": "h", "़": "", "्": "", ॐ: "om", "।": "." },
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
    ড়: "r",
    ঢ়: "rh",
    য়: "y",
    ৎ: "t",
  },
  marks: { "ং": "ng", "ঁ": "n", "ঃ": "h", "্": "" },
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
  },
  marks: { "ਂ": "n", "ੰ": "n", "ਃ": "h", ੴ: "ik onkar", "੍": "" },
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
  },
  vowelSigns: {
    "ા": "aa",
    "િ": "i",
    "ੀ": "i",
    "ુ": "u",
    "ૂ": "u",
    "ૃ": "ri",
    "ે": "e",
    "ૈ": "ai",
    "ો": "o",
    "ૌ": "au",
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
  marks: { "ં": "n", "ઁ": "n", "ઃ": "h", "્": "" },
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
  },
  marks: { "ଂ": "n", "ଁ": "n", "ଃ": "h", "୍": "" },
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
  },
  marks: { "ஂ": "n", ஃ: "h", "்": "" },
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
  },
  marks: { "ం": "n", "ఁ": "n", "ః": "h", "్": "" },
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
  },
  marks: { "ಂ": "n", "ಁ": "n", "ಃ": "h", "್": "" },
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
  },
  marks: { "ം": "n", "ഃ": "h", "ഁ": "n", "്": "" },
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
    [0xfb50, 0xfdff],
    [0xfe70, 0xfeff],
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
    ث: "th",
    ج: "j",
    ح: "h",
    خ: "kh",
    د: "d",
    ذ: "dh",
    ر: "r",
    ز: "z",
    س: "s",
    ش: "sh",
    ص: "s",
    ض: "d",
    ط: "t",
    ظ: "z",
    ع: "a",
    غ: "gh",
    ف: "f",
    ق: "q",
    ك: "k",
    ل: "l",
    م: "m",
    ن: "n",
    ه: "h",
    ة: "h",
    ء: "'",
    ژ: "zh",
    چ: "ch",
    پ: "p",
    گ: "g",
    ک: "k",
    ی: "y",
    ے: "e",
    ں: "n",
    ھ: "h",
    ۃ: "h",
  },
  marks: { "ْ": "", "ّ": "", ـ: "", "ٔ": "", "ٕ": "" },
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
];

const NativeScriptRegex =
  /[\u0600-\u06ff\u0750-\u077f\u0900-\u097f\u0980-\u09ff\u0a00-\u0a7f\u0a80-\u0aff\u0b00-\u0b7f\u0b80-\u0bff\u0c00-\u0c7f\u0c80-\u0cff\u0d00-\u0d7f\u0fb50-\ufdff\ufe70-\ufeff]/;
/** Any non-Latin script supported by the online transliteration API. */
const NonLatinScriptRegex =
  /[\u0370-\u052f\u0530-\u058f\u0590-\u08ff\u0900-\u0dff\u0e00-\u0eff\u0f00-\u0fff\u1000-\u109f\u10a0-\u10ff\u1100-\u11ff\u1200-\u139f\u1780-\u17ff\u19e0-\u19ff\u3040-\u30ff\u3130-\u318f\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af\uf900-\ufaff\ufb50-\ufdff\ufe70-\ufeff\uff66-\uff9f\uffa0-\uffdc]/;

function tableFor(codePoint: number) {
  return ScriptTables.find((table) =>
    table.ranges.some(([start, end]) => codePoint >= start && codePoint <= end),
  );
}

function transliterate(text: string) {
  if (!NativeScriptRegex.test(text)) return text;

  const chars = [...text.normalize("NFC")];
  let output = "";

  for (let index = 0; index < chars.length; index++) {
    const char = chars[index]!;
    const codePoint = char.codePointAt(0) ?? 0;
    const table = tableFor(codePoint);

    if (!table) {
      output += char;
      continue;
    }

    if (table.consonants[char] !== undefined) {
      let nextIndex = index + 1;
      const hasNukta = table.nukta && chars[nextIndex] === table.nukta;
      if (hasNukta) nextIndex++;
      const afterNukta = chars[nextIndex];

      output += table.consonants[char];
      if (afterNukta === table.virama) {
        index = nextIndex;
      } else if (afterNukta && table.vowelSigns[afterNukta] !== undefined) {
        output += table.vowelSigns[afterNukta];
        index = nextIndex;
      } else if (
        table.finalSchwaDeletion &&
        (afterNukta === undefined ||
          /[\s.,!?;:()\[\]{}'"“”‘’\-–—/\\|]/.test(afterNukta))
      ) {
        // Silent word-final schwa (e.g. आज -> "aaj", रात -> "raat").
        if (hasNukta) index = nextIndex;
      } else {
        output += table.inherentVowel ?? "";
        if (hasNukta) index = nextIndex;
      }
      continue;
    }

    if (table.independentVowels[char] !== undefined) {
      output += table.independentVowels[char];
    } else if (table.vowelSigns[char] !== undefined) {
      output += table.vowelSigns[char];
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
      // Unknown native glyph: drop rather than emit raw script into Latin text.
      continue;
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
    return lyrics.map((line) => ({
      ...line,
      words: line.words.map((word) => ({
        ...word,
        word: romanizeText(word.word),
      })),
    }));
  }
  return romanizeText(lyrics);
}

//#region Online transliteration (Google Translate romanization field)
/** Extract the romanization field from Google Translate's `dt=rm` response. */
export function parseGoogleTransliteration(payload: unknown): string | null {
  if (!Array.isArray(payload) || !Array.isArray(payload[0])) return null;
  const parts: string[] = [];
  for (const item of payload[0]) {
    if (Array.isArray(item) && typeof item[3] === "string" && item[3].trim()) {
      parts.push(item[3]);
    }
  }
  return parts.length > 0 ? parts.join("") : null;
}

/** Keep each GET URL safely below Google's request URL limit. */
const MAX_CHUNK_ENCODED_CHARS = 12000;

/** Delimiter used when Google merges newline-separated lines (e.g. Japanese). */
const LINE_DELIMITER = "|||";
const LINE_DELIMITER_REGEX = /\s*\|\s*\|\s*\|\s*/;

/** Group lines into chunks without splitting a line in half. */
export function chunkLinesByEncodedLength(
  lines: string[],
  maxEncodedChars = MAX_CHUNK_ENCODED_CHARS,
) {
  const chunks: string[][] = [];
  let current: string[] = [];
  let currentLength = 0;

  for (const line of lines) {
    // Reserve room for the worst-case encoded delimiter between lines.
    const lineLength = encodeURIComponent(line).length + 15;
    if (current.length > 0 && currentLength + lineLength > maxEncodedChars) {
      chunks.push(current);
      current = [];
      currentLength = 0;
    }
    current.push(line);
    currentLength += lineLength;
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

async function fetchGoogleTransliteration(text: string, signal?: AbortSignal) {
  const url =
    "https://translate.googleapis.com/translate_a/single" +
    `?client=gtx&sl=auto&tl=en&dt=t&dt=rm&q=${encodeURIComponent(text)}`;
  const response = await fetch(url, {
    headers: { "User-Agent": "TrK0" },
    signal,
  });
  if (!response.ok) return null;
  return parseGoogleTransliteration(await response.json());
}

/**
 * Romanize lines through Google in bounded chunks. Lines whose chunk failed or
 * returned an unexpected line count get `null` so callers fall back offline.
 */
async function fetchGoogleTransliterationLines(
  lines: string[],
  signal?: AbortSignal,
) {
  const results: Array<string | null> = [];
  for (const chunk of chunkLinesByEncodedLength(lines)) {
    if (signal?.aborted) {
      results.push(...chunk.map(() => null));
      continue;
    }
    try {
      const result = await fetchGoogleTransliteration(chunk.join("\n"), signal);
      let translated: string[] | null = null;
      if (result) {
        const split = result.split("\n");
        if (split.length === chunk.length) {
          translated = split;
        } else if (chunk.length > 1) {
          // Google merges newline-separated Japanese lines into one; retry
          // with a sentinel it keeps (surfacing either as `|||` or `| | |`).
          const delimited = await fetchGoogleTransliteration(
            chunk.join(`\n${LINE_DELIMITER}\n`),
            signal,
          );
          const delimitedSplit = delimited?.split(LINE_DELIMITER_REGEX);
          if (delimitedSplit?.length === chunk.length) {
            translated = delimitedSplit;
          }
        }
      }
      if (translated) results.push(...translated);
      else results.push(...chunk.map(() => null));
    } catch {
      results.push(...chunk.map(() => null));
    }
  }
  return results;
}

/** Convert text using Google's transliteration API, falling back to offline. */
export async function romanizeTextOnline(text: string, signal?: AbortSignal) {
  if (!NonLatinScriptRegex.test(text)) return text;
  const lines = text.split("\n");
  const translated = await fetchGoogleTransliterationLines(lines, signal);
  return lines
    .map((line, index) => translated[index] ?? romanizeText(line))
    .join("\n");
}

function romanizeLineOffline(line: SynchronizedLine): SynchronizedLine {
  return {
    ...line,
    words: line.words.map((word) => ({
      ...word,
      word: romanizeText(word.word),
    })),
  };
}

/**
 * Romanize parsed lyrics online while preserving timestamps. Falls back to
 * the offline transliteration engine for any line that can't be mapped.
 */
export async function romanizeLyricsOnline(
  lyrics: string | SynchronizedLine[],
  signal?: AbortSignal,
): Promise<string | SynchronizedLine[]> {
  if (!Array.isArray(lyrics)) {
    return romanizeTextOnline(lyrics, signal);
  }
  if (
    lyrics.every(
      (line) =>
        !NonLatinScriptRegex.test(line.words.map((w) => w.word).join("")),
    )
  ) {
    return lyrics;
  }

  const lineTexts = lyrics.map((line) =>
    line.words.map((word) => word.word).join(""),
  );
  const translatedLines = await fetchGoogleTransliterationLines(
    lineTexts,
    signal,
  );

  return lyrics.map((line, lineIndex) => {
    const translated = translatedLines[lineIndex];
    if (!translated?.trim()) return romanizeLineOffline(line);

    const tokens = translated.trim().split(/\s+/).filter(Boolean);
    if (tokens.length !== line.words.length) {
      const offline = romanizeLineOffline(line);
      // CJK scripts aren't covered offline, so keep the online line as a
      // single untimed-word line instead of showing the original script.
      if (NonLatinScriptRegex.test(offline.words.map((w) => w.word).join(""))) {
        return {
          ...line,
          words: [
            {
              timeMS: line.words[0]?.timeMS ?? line.timeMS,
              word: translated.trim(),
            },
          ],
        };
      }
      return offline;
    }

    return {
      ...line,
      words: line.words.map((word, wordIndex) => {
        const leading = word.word.match(/^\s*/)?.[0] ?? "";
        const rest = word.word.slice(leading.length);
        const trailing = rest.match(/\s*$/)?.[0] ?? "";
        return {
          ...word,
          word: `${leading}${tokens[wordIndex]}${trailing}`,
        };
      }),
    };
  });
}
//#endregion
