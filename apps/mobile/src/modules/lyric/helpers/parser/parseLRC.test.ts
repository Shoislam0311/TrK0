// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { parseLRC } from "./parseLRC";

describe("parseLRC", () => {
  it("drops provider credit lines", () => {
    const result = parseLRC(
      [
        "[00:00.000] 作词 : Amitabh Bhattacharya",
        "[00:01.000] 作曲 : Sachin-Jigar",
        "[00:02.000] Aaj ki raat",
      ].join("\n"),
    );

    expect(result).toEqual([
      {
        timeMS: 2000,
        words: [{ timeMS: 2000, word: "Aaj ki raat" }],
      },
    ]);
  });
});
