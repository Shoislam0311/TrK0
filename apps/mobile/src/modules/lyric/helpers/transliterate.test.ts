// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { romanizeLyrics, romanizeText } from "./transliterate";

describe("romanizeText — Indian languages", () => {
  it("transliterates Hindi with word-final schwa deletion", () => {
    expect(romanizeText("आज की रात")).toBe("aaj ki raat");
    expect(romanizeText("आज।")).toBe("aaj.");
  });

  it("handles composed and decomposed nukta consonants without skipping letters", () => {
    expect(romanizeText("\u0915\u093c\u093e\u0932\u093e")).toBe("qaala");
    expect(romanizeText("\u0958\u093e\u0932\u093e")).toBe("qaala");
    expect(romanizeText("क़लम")).toBe("qalam");
    expect(romanizeText("पढ़ना")).toBe("parhna");
    expect(romanizeText("सड़क")).toBe("sarak");
    expect(romanizeText("लड़का")).toBe("larka");
    expect(romanizeText("क़, रात")).toBe("q, raat");
  });

  it("transliterates Bengali and Assamese letters", () => {
    expect(romanizeText("আমার")).toBe("amar");
    expect(romanizeText("নিটোল পায়ে রিনিক-ঝিনিক")).toBe(
      "nitol paye rinik-jhinik",
    );
    expect(romanizeText("শুকনো পাতার নূপুর পায়ে")).toBe("shukno patar nupur paye");
    expect(romanizeText("চঞ্চল ঝরনার জল")).toBe("chanchal jharanar jal");
    expect(romanizeText("বকুল-চাঁপার কলি")).toBe("bakul-champar kali");
    expect(romanizeText("ঝিলমিল-ঝিলমিল")).toBe("jhilmil-jhilmil");
    expect(romanizeText("উড়নী গায়")).toBe("urni gay");
    expect(romanizeText("\u09a1\u09bc")).toBe("r");
    expect(romanizeText("\u09dc")).toBe("r");
    expect(romanizeText("ৰ")).toBe("r");
    expect(romanizeText("ৱ")).toBe("w");
  });

  it("transliterates Gujarati long-ī and candra vowels", () => {
    expect(romanizeText("ગુજરાતી")).toBe("gujaraati");
    expect(romanizeText("ગીત")).toBe("git");
    expect(romanizeText("નદી")).toBe("nadi");
    expect(romanizeText("ઑફિસ")).toBe("ophis");
    expect(romanizeText("ગઈ")).toBe("gai");
    expect(romanizeText("જાઓ")).toBe("jaao");
  });

  it("handles Gurmukhi addak gemination", () => {
    expect(romanizeText("\u0a16\u0a3c")).toBe("kh");
    expect(romanizeText("\u0a38\u0a3c\u0a3e")).toBe("shaa");
    expect(romanizeText("ਪੱਕਾ")).toBe("pakkaa");
    expect(romanizeText("ਸਿੱਖ")).toBe("sikkh");
  });

  it("transliterates Gurmukhi vowel signs and vowel glides", () => {
    expect(romanizeText("ਨੀ")).toBe("ni");
    expect(romanizeText("ਵਾਲ਼ੀਏ")).toBe("vaaliye");
    expect(romanizeText("ਆਏ")).toBe("aaye");
    expect(romanizeText("ਕੋਈ")).toBe("koi");
  });

  it("fixes Hindi conjuncts, schwa syncope, nasals and punctuation", () => {
    expect(romanizeText("कोई?")).toBe("koi?");
    expect(romanizeText("प्रभा")).toBe("prabha");
    expect(romanizeText("अप्सरा")).toBe("apsara");
    expect(romanizeText("संभव")).toBe("sambhav");
    expect(romanizeText("वाऱ्याची")).toBe("vaaryaachi");
  });

  it("romanizes Tamil, Telugu, Kannada and Malayalam vowels and nasals", () => {
    expect(romanizeText("கோலி சோடாவே")).toBe("koli chotaave");
    expect(romanizeText("సరుకేరో")).toBe("sarukero");
    expect(romanizeText("హృదయం")).toBe("hridayam");
    expect(romanizeText("ప్రపంచం")).toBe("prapancham");
    expect(romanizeText("ನಿನ್ನಿಂದಲೇ")).toBe("ninnindale");
    expect(romanizeText("ಬೇಕಂತಲೇ")).toBe("bekantale");
    expect(romanizeText("നേരം")).toBe("neram");
    expect(romanizeText("നിന്റെ കണ്ണിൽ എന്റെ ലോകം")).toBe(
      "ninte kannil ente lokam",
    );
    expect(romanizeText("കാറ്റും")).toBe("kaattum");
    expect(romanizeText("പറ്റി")).toBe("patti");
    expect(romanizeText("വിലസിടും")).toBe("vilasitum");
  });

  it("handles Odia nukta and rare letters", () => {
    expect(romanizeText("\u0b21\u0b3c")).toBe("r");
    expect(romanizeText("\u0b5c")).toBe("r");
    expect(romanizeText("ୟ")).toBe("y");
  });

  it("handles Malayalam chillus", () => {
    expect(romanizeText("അവൾ")).toBe("aval");
    expect(romanizeText("ചന്ദ്രൻ")).toBe("chandran");
    expect(romanizeText("പകൽ")).toBe("pakal");
  });

  it("combines decomposed two-part vowel signs", () => {
    expect(romanizeText("ক\u09c7\u09be")).toBe("ko");
    expect(romanizeText("କ\u0b47\u0b3e")).toBe("ko");
    expect(romanizeText("க\u0bc6\u0bbe")).toBe("ko");
    expect(romanizeText("ക\u0d46\u0d3e")).toBe("ko");
    expect(romanizeText("క\u0c46\u0c56")).toBe("kai");
  });

  it("transliterates Urdu retroflex letters and punctuation", () => {
    expect(romanizeText("ٹوٹ")).toBe("tut");
    expect(romanizeText("تم؟")).toBe("tum?");
    expect(romanizeText("دل،")).toBe("dil,");
  });

  it("handles Urdu aspirates, consonant y, hamza and diacritics", () => {
    expect(romanizeText("تیرے پیار میں")).toBe("tere pyaar mein");
    expect(romanizeText("دل ہار کے")).toBe("dil haar ke");
    expect(romanizeText("تجھ کو چاہا، تجھ کو پوجا")).toBe(
      "tujh ko chaaha, tujh ko pooja",
    );
    expect(romanizeText("تُو ہی بتا، کیسے بھلاؤں")).toBe(
      "tu hi bata, kaise bhulaoon",
    );
    expect(romanizeText("ہائے، تیری یادیں")).toBe("haye, teri yaadein");
    expect(romanizeText("کیسے جیا، کیا کیا کِیا")).toBe(
      "kaise jiya, kya kya kya",
    );
    expect(romanizeText("کیا گنوایا")).toBe("kya ganwaaya");
    expect(romanizeText("کِیا")).toBe("kya");
  });

  it("handles Arabic yeh, ta marbuta, ayn and mixed Latin lines", () => {
    expect(romanizeText("قلبي")).toBe("qalabi");
    expect(romanizeText("بعيد")).toBe("baid");
    expect(romanizeText("عالبحر")).toBe("alabahar");
    expect(romanizeText("حكاية")).toBe("hakaaya");
    expect(romanizeText("حياتي")).toBe("hayaati");
    expect(romanizeText("في عيونك حكاية")).toBe("fi yunak hakaaya");
    expect(romanizeText("افریں افریں")).toBe("afreen afreen");
    expect(romanizeText("تیری آنکھوں کے سوا")).toBe("teri aankhon ke siwa");
    expect(romanizeText("3 دقات")).toBe("3 daqaat");
  });
});

describe("romanizeText — other scripts", () => {
  it("leaves Latin and punctuation untouched, including combining accents", () => {
    expect(romanizeText("Hello, world!")).toBe("Hello, world!");
    expect(romanizeText("cafe\u0301")).toBe("cafe\u0301");
  });

  it("transliterates Cyrillic, Greek, Hebrew and kana offline", () => {
    expect(romanizeText("Привет, мир")).toBe("Privet, mir");
    expect(romanizeText("Γεια")).toBe("Geia");
    expect(romanizeText("שלום")).toBe("shlvm");
    expect(romanizeText("レモン")).toBe("remon");
    expect(romanizeText("がっこう")).toBe("gakkou");
    expect(romanizeText("きょう")).toBe("kyou");
  });

  it("composes decomposed voiced kana and Cyrillic marks", () => {
    expect(romanizeText("か\u3099")).toBe("ga");
    expect(romanizeText("は\u309a")).toBe("pa");
    expect(romanizeText("Привет е\u0308")).toBe("Privet yo");
  });

  it("romanizes Chinese with contextual pinyin", () => {
    expect(romanizeText("月亮代表我的心")).toBe("yue liang dai biao wo de xin");
    expect(romanizeText("重庆")).toBe("chong qing");
  });

  it("romanizes Korean with pronunciation rules", () => {
    expect(romanizeText("사랑해")).toBe("saranghae");
    expect(romanizeText("좋아요")).toBe("johayo");
    expect(romanizeText("신라")).toBe("silla");
  });

  it("romanizes Japanese kanji lines via the curated reading dictionary", () => {
    expect(romanizeText("夢ならばどれほどよかったでしょう")).toBe(
      "yumenarabadorehodoyokattadeshou",
    );
    expect(romanizeText("レモン")).toBe("remon");
  });

  it("romanizes rare kanji via KANJIDIC and keeps truly unknown kanji intact", () => {
    expect(romanizeText("鬱ならば")).toBe("utsunaraba");
    expect(romanizeText("㐀ならば")).toBe("㐀ならば");
  });

  it("works when String.prototype.normalize is unavailable", () => {
    const originalNormalize = String.prototype.normalize;
    try {
      // eslint-disable-next-line no-extend-native
      Object.defineProperty(String.prototype, "normalize", {
        value: undefined,
        configurable: true,
        writable: true,
      });
      expect(romanizeText("आज की रात")).toBe("aaj ki raat");
      expect(romanizeText("\u0915\u093c\u093e\u0932\u093e")).toBe("qaala");
    } finally {
      // eslint-disable-next-line no-extend-native
      Object.defineProperty(String.prototype, "normalize", {
        value: originalNormalize,
        configurable: true,
        writable: true,
      });
    }
  });
});

describe("romanizeLyrics", () => {
  it("preserves word and line timings", () => {
    const result = romanizeLyrics([
      {
        timeMS: 1000,
        words: [
          { timeMS: 1000, word: "आज" },
          { timeMS: 1400, word: " रात" },
        ],
      },
    ]);

    expect(result).toEqual([
      {
        timeMS: 1000,
        words: [
          { timeMS: 1000, word: "aaj" },
          { timeMS: 1400, word: " raat" },
        ],
      },
    ]);
  });

  it("does not half-romanize Japanese lines with unknown kanji", () => {
    const lines = [
      {
        timeMS: 0,
        words: [
          { timeMS: 0, word: "㐀" },
          { timeMS: 200, word: "ならば" },
        ],
      },
    ];
    expect(romanizeLyrics(lines)).toEqual(lines);
  });
});
