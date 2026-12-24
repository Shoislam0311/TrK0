import { NativeModule, requireNativeModule } from "expo";

export type Trk0Track = {
  id: string;
  title: string;
  artist: string;
  album: string | null;
  durationMs: number | null;
  thumbnailUrl: string | null;
  artistId: string | null;
  albumId: string | null;
  genre: string | null;
};

export type Trk0Album = {
  id: string;
  title: string;
  artist: string;
  year: string | null;
  thumbnailUrl: string | null;
};

export type Trk0Artist = {
  id: string;
  name: string;
  subtitle: string | null;
  thumbnailUrl: string | null;
};

export type Trk0Playlist = {
  id: string;
  title: string;
  author: string | null;
  trackCount: number | null;
  thumbnailUrl: string | null;
};

export type Trk0SearchResults = {
  query: string;
  filter: string;
  tracks: Trk0Track[];
  albums: Trk0Album[];
  artists: Trk0Artist[];
  playlists: Trk0Playlist[];
};

export type Trk0HomeItem = {
  id: string;
  title: string;
  subtitle: string;
  thumbnailUrl: string | null;
  kind: string;
  browseId: string | null;
};

export type Trk0HomeSection = {
  title: string;
  items: Trk0HomeItem[];
};

export type Trk0HomeFeed = {
  sections: Trk0HomeSection[];
};

export type Trk0OnlineCollection = {
  id: string;
  title: string;
  subtitle: string;
  thumbnailUrl: string | null;
  tracks: Trk0Track[];
  sections: Trk0HomeSection[];
};

export type Trk0StreamInfo = {
  trackId: string;
  url: string;
  mimeType: string;
  bitrateKbps: number | null;
  expiresInSeconds: number | null;
  source: string;
  genre: string | null;
};

export type Trk0DownloadInfo = {
  trackId: string;
  path: string;
  bytes: number;
  source: string;
};

export type Trk0EngineInfo = {
  dataDir: string;
  engineVersion: string;
  clientVersion: string;
};

export type Trk0SourceHealth = {
  name: string;
  /** `"320kbps"` for JioSaavn, `"lossless"` for lossless providers. */
  kind: string;
  available: boolean;
  failures: number;
  lastError: string | null;
};

export type Trk0SearchFilter =
  "all" | "songs" | "albums" | "artists" | "playlists";

declare class Trk0CoreModule extends NativeModule {
  /** Bridge smoke-test: returns the Rust engine's echo response. */
  echo(input: string): string;
  /** Returns the Rust engine crate version. */
  engineVersion(): string;
  /** Whether initialize() has succeeded in this process. */
  isInitialized(): boolean;
  initialize(
    dataDir: string | null,
    language: string | null,
    region: string | null,
  ): Promise<Trk0EngineInfo>;
  clientVersion(): Promise<string>;
  search(
    query: string,
    filter: Trk0SearchFilter | null,
    limit: number | null,
  ): Promise<Trk0SearchResults>;
  home(
    maxSections: number | null,
    maxItems: number | null,
  ): Promise<Trk0HomeFeed>;
  browse(browseId: string, limit: number | null): Promise<Trk0OnlineCollection>;
  resolveStream(trackId: string): Promise<Trk0StreamInfo>;
  resolveBestStream(
    trackId: string,
    title: string,
    artist: string,
    durationMs: number | null,
    preferLossless: boolean,
    prefer320: boolean,
  ): Promise<Trk0StreamInfo>;
  resolveDownloadStream(
    trackId: string,
    title: string,
    artist: string,
    durationMs: number | null,
    preferLossless: boolean,
    prefer320: boolean,
  ): Promise<Trk0StreamInfo>;
  embedLyrics(path: string, lyrics: string): Promise<void>;
  sourceHealth(): Promise<Trk0SourceHealth[]>;
  relatedTracks(videoId: string, limit: number | null): Promise<Trk0Track[]>;
  downloadTrack(trackId: string, destPath: string): Promise<Trk0DownloadInfo>;
  downloadBestTrack(
    trackId: string,
    title: string,
    artist: string,
    durationMs: number | null,
    preferLossless: boolean,
    prefer320: boolean,
    destPath: string,
  ): Promise<Trk0DownloadInfo>;
  clearCache(): Promise<void>;
  pruneCache(): Promise<void>;
}

let nativeModule: Trk0CoreModule | null = null;

function getNativeModule() {
  if (!nativeModule) {
    nativeModule = requireNativeModule<Trk0CoreModule>("Trk0Core");
  }
  return nativeModule;
}

/** Calls into the shared Rust engine to verify the bridge is alive. */
export function echo(input: string): string {
  return getNativeModule().echo(input);
}

/** Returns the version string reported by `trk0-core`. */
export function engineVersion(): string {
  return getNativeModule().engineVersion();
}

export function isInitialized(): boolean {
  return getNativeModule().isInitialized();
}

let initPromise: Promise<Trk0EngineInfo> | null = null;

/** Opens the Rust engine once per process with a persistent cache directory. */
export function initializeEngine(options?: {
  dataDir?: string;
  language?: string;
  region?: string;
}): Promise<Trk0EngineInfo> {
  if (!initPromise) {
    initPromise = getNativeModule()
      .initialize(
        options?.dataDir ?? null,
        options?.language ?? null,
        options?.region ?? null,
      )
      .catch((error) => {
        initPromise = null;
        throw error;
      });
  }
  return initPromise;
}

export async function clientVersion(): Promise<string> {
  await initializeEngine();
  return getNativeModule().clientVersion();
}

export async function searchMusic(
  query: string,
  filter: Trk0SearchFilter = "songs",
  limit = 20,
): Promise<Trk0SearchResults> {
  await initializeEngine();
  return getNativeModule().search(query, filter, limit);
}

export async function getHomeFeed(
  maxSections = 12,
  maxItems = 12,
): Promise<Trk0HomeFeed> {
  await initializeEngine();
  return getNativeModule().home(maxSections, maxItems);
}

export async function browseCollection(
  browseId: string,
  limit = 100,
): Promise<Trk0OnlineCollection> {
  await initializeEngine();
  return getNativeModule().browse(browseId, limit);
}

export async function resolveStream(trackId: string): Promise<Trk0StreamInfo> {
  await initializeEngine();
  return getNativeModule().resolveStream(trackId);
}

/**
 * Resolves the best available stream for an online track, honouring the
 * lossless / 320kbps preferences before falling back to InnerTube.
 */
export async function resolveBestStream(
  trackId: string,
  title: string,
  artist: string,
  durationMs: number | null = null,
  preferLossless = false,
  prefer320 = false,
): Promise<Trk0StreamInfo> {
  await initializeEngine();
  return getNativeModule().resolveBestStream(
    trackId,
    title,
    artist,
    durationMs,
    preferLossless,
    prefer320,
  );
}

/** Like `resolveBestStream`, but prefers MP4/AAC for downloadable files. */
export async function resolveDownloadStream(
  trackId: string,
  title: string,
  artist: string,
  durationMs: number | null = null,
  preferLossless = false,
  prefer320 = false,
): Promise<Trk0StreamInfo> {
  await initializeEngine();
  return getNativeModule().resolveDownloadStream(
    trackId,
    title,
    artist,
    durationMs,
    preferLossless,
    prefer320,
  );
}

/** Embeds lyrics in a downloaded audio file's primary lyrics tag. */
export async function embedLyrics(path: string, lyrics: string): Promise<void> {
  await initializeEngine();
  return getNativeModule().embedLyrics(path, lyrics);
}

/** Health snapshot for every built-in source provider. */
export async function sourceHealth(): Promise<Trk0SourceHealth[]> {
  await initializeEngine();
  return getNativeModule().sourceHealth();
}

/** Tracks related to `videoId`, used by Flow autoplay. */
export async function relatedTracks(
  videoId: string,
  limit: number | null = null,
): Promise<Trk0Track[]> {
  await initializeEngine();
  return getNativeModule().relatedTracks(videoId, limit);
}

export async function downloadTrack(
  trackId: string,
  destPath: string,
): Promise<Trk0DownloadInfo> {
  await initializeEngine();
  return getNativeModule().downloadTrack(trackId, destPath);
}

export async function downloadBestTrack(
  trackId: string,
  title: string,
  artist: string,
  durationMs: number | null,
  preferLossless: boolean,
  prefer320: boolean,
  destPath: string,
): Promise<Trk0DownloadInfo> {
  await initializeEngine();
  return getNativeModule().downloadBestTrack(
    trackId,
    title,
    artist,
    durationMs,
    preferLossless,
    prefer320,
    destPath,
  );
}

export async function clearEngineCache(): Promise<void> {
  await initializeEngine();
  return getNativeModule().clearCache();
}

export async function pruneEngineCache(): Promise<void> {
  await initializeEngine();
  return getNativeModule().pruneCache();
}
