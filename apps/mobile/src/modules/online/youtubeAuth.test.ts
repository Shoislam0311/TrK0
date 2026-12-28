// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

const mockGetItem = jest.fn();
const mockSetItem = jest.fn();
const mockRemoveItem = jest.fn();
jest.mock("expo-sqlite/kv-store", () => ({
  getItem: (...args: unknown[]) => mockGetItem(...args),
  setItem: (...args: unknown[]) => mockSetItem(...args),
  removeItem: (...args: unknown[]) => mockRemoveItem(...args),
}));

jest.mock("expo-file-system", () => ({
  Paths: {
    document: "/doc",
    join: (...parts: string[]) => parts.join("/"),
  },
  Directory: class {
    exists = true;
    create() {}
  },
  File: Object.assign(
    class {
      exists = false;
      delete() {}
    },
    { downloadFileAsync: jest.fn() },
  ),
}));

const mockSetYoutubeSession = jest.fn();
const mockClearYoutubeSession = jest.fn();
const mockYoutubeAccount = jest.fn();
const mockGetWebViewCookies = jest.fn();
const mockClearWebViewCookies = jest.fn();
jest.mock("@trk0/core", () => ({
  setYoutubeSession: (...args: unknown[]) => mockSetYoutubeSession(...args),
  clearYoutubeSession: (...args: unknown[]) => mockClearYoutubeSession(...args),
  youtubeAccount: (...args: unknown[]) => mockYoutubeAccount(...args),
  getWebViewCookies: (...args: unknown[]) => mockGetWebViewCookies(...args),
  clearWebViewCookies: (...args: unknown[]) => mockClearWebViewCookies(...args),
}));

const mockToastError = jest.fn();
jest.mock("@missingcore/ui/toast", () => ({
  toast: {
    tError: (...args: unknown[]) => mockToastError(...args),
    t: jest.fn(),
  },
}));

jest.mock("~/lib/react-query", () => ({
  clearAllQueries: jest.fn(),
}));

import { youtubeAuthStore } from "./youtubeAuth";

const storedSession = JSON.stringify({
  cookie: "SID=abc; SAPISID=xyz",
  visitorData: null,
  dataSyncId: null,
  source: "webview",
  profile: { name: "Test", handle: "@test", avatarPath: null },
});

describe("youtubeAuthStore session lifecycle", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    youtubeAuthStore.setState({ session: null });
    mockGetItem.mockResolvedValue(storedSession);
    mockRemoveItem.mockResolvedValue(undefined);
    mockSetItem.mockResolvedValue(undefined);
    mockSetYoutubeSession.mockResolvedValue(undefined);
    mockClearYoutubeSession.mockResolvedValue(undefined);
    mockClearWebViewCookies.mockResolvedValue(undefined);
  });

  it("clears an expired stored session using Echo Music-style cleanup", async () => {
    // WebView cookie jar has no newer cookie; account reports logged out.
    mockGetWebViewCookies.mockResolvedValue(null);
    mockYoutubeAccount.mockRejectedValue(
      new Error("not found: YouTube session expired"),
    );

    await youtubeAuthStore.getState().hydrate();
    await youtubeAuthStore.getState().validateSession(true);

    expect(mockRemoveItem).toHaveBeenCalled();
    expect(mockClearYoutubeSession).toHaveBeenCalled();
    expect(mockClearWebViewCookies).toHaveBeenCalled();
    expect(youtubeAuthStore.getState().session).toBeNull();
    expect(mockToastError).toHaveBeenCalledWith(
      "feat.online.youtubeSessionExpired",
    );
  });

  it("refreshes rotated WebView cookies before validating", async () => {
    mockGetWebViewCookies.mockResolvedValue("SID=abc; SAPISID=rotated");
    mockYoutubeAccount.mockResolvedValue({
      name: "Test",
      handle: "@test",
      avatarUrl: null,
    });

    await youtubeAuthStore.getState().hydrate();
    await youtubeAuthStore.getState().validateSession(true);

    expect(mockSetYoutubeSession).toHaveBeenLastCalledWith(
      "SID=abc; SAPISID=rotated",
      null,
      null,
    );
    expect(youtubeAuthStore.getState().session?.cookie).toBe(
      "SID=abc; SAPISID=rotated",
    );
    expect(mockClearYoutubeSession).not.toHaveBeenCalled();
  });

  it("rejects an expired pasted cookie instead of showing signed in", async () => {
    mockYoutubeAccount.mockRejectedValue(
      new Error("not found: YouTube session expired"),
    );

    await expect(
      youtubeAuthStore.getState().setSession({
        cookie: "SID=abc; SAPISID=old",
        visitorData: null,
        dataSyncId: null,
      }),
    ).rejects.toThrow(/session expired/i);
    expect(youtubeAuthStore.getState().session).toBeNull();
    expect(mockClearYoutubeSession).toHaveBeenCalled();
    expect(mockSetItem).not.toHaveBeenCalled();
  });
});
