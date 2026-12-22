// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { md5 } from "../md5";

describe("md5", () => {
  it("hashes the RFC 1321 test vector", () => {
    expect(md5("abc")).toBe("900150983cd24fb0d6963f7d28e17f72");
  });

  it("hashes the empty string", () => {
    expect(md5("")).toBe("d41d8cd98f00b204e9800998ecf8427e");
  });

  it("hashes non-ASCII input as UTF-8", () => {
    expect(md5("Ünïcödé ☃ 漢")).toBe("754d8d07892c0240341ae8d2c0c6608f");
  });
});
