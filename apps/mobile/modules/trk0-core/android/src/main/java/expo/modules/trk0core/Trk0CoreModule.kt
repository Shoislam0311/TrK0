package expo.modules.trk0core

import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import uniffi.trk0_uniffi.Album as RustAlbum
import uniffi.trk0_uniffi.Artist as RustArtist
import uniffi.trk0_uniffi.DownloadInfo as RustDownloadInfo
import uniffi.trk0_uniffi.Engine as RustEngine
import uniffi.trk0_uniffi.HomeFeed as RustHomeFeed
import uniffi.trk0_uniffi.HomeItem as RustHomeItem
import uniffi.trk0_uniffi.HomeSection as RustHomeSection
import uniffi.trk0_uniffi.OnlineCollection as RustOnlineCollection
import uniffi.trk0_uniffi.Playlist as RustPlaylist
import uniffi.trk0_uniffi.SearchResults as RustSearchResults
import uniffi.trk0_uniffi.SourceHealth as RustSourceHealth
import uniffi.trk0_uniffi.StreamInfo as RustStreamInfo
import uniffi.trk0_uniffi.Track as RustTrack
import uniffi.trk0_uniffi.echo as rustEcho
import uniffi.trk0_uniffi.embedLyrics as rustEmbedLyrics
import uniffi.trk0_uniffi.engineVersion as rustEngineVersion

/**
 * Thin Expo module around the UniFFI-generated Kotlin bindings for the TrK0
 * Rust engine. Blocking Rust calls run on `Dispatchers.IO` inside coroutine
 * functions so the JS and module queues are never blocked.
 */
class Trk0CoreModule : Module() {
  @Volatile
  private var engine: RustEngine? = null

  private fun requireEngine(): RustEngine =
    engine ?: throw IllegalStateException("Trk0Core engine is not initialized. Call initialize() first.")

  override fun definition() = ModuleDefinition {
    Name("Trk0Core")

    Function("echo") { input: String ->
      rustEcho(input)
    }

    Function("engineVersion") {
      rustEngineVersion()
    }

    Function("isInitialized") {
      engine != null
    }

    AsyncFunction("initialize") Coroutine {
        dataDir: String?,
        language: String?,
        region: String?,
      ->
      withContext(Dispatchers.IO) {
        val resolvedDir = dataDir?.takeIf { it.isNotBlank() }
          ?: "${appContext.applicationContext.filesDir.absolutePath}/trk0"
        val opened = RustEngine(resolvedDir, language, region)
        synchronized(this@Trk0CoreModule) {
          engine?.close()
          engine = opened
        }
        mapOf(
          "dataDir" to resolvedDir,
          "engineVersion" to rustEngineVersion(),
          "clientVersion" to opened.clientVersion(),
        )
      }
    }

    AsyncFunction("clientVersion") Coroutine { ->
      withContext(Dispatchers.IO) { requireEngine().clientVersion() }
    }

    AsyncFunction("search") Coroutine {
        query: String,
        filter: String?,
        limit: Int?,
      ->
      withContext(Dispatchers.IO) {
        val results = requireEngine().search(
          query,
          filter,
          limit?.takeIf { it > 0 }?.toUInt(),
        )
        searchResultsToMap(results)
      }
    }

    AsyncFunction("home") Coroutine {
        maxSections: Int?,
        maxItems: Int?,
      ->
      withContext(Dispatchers.IO) {
        val feed = requireEngine().home(
          maxSections?.takeIf { it > 0 }?.toUInt(),
          maxItems?.takeIf { it > 0 }?.toUInt(),
        )
        homeFeedToMap(feed)
      }
    }

    AsyncFunction("browse") Coroutine {
        browseId: String,
        limit: Int?,
      ->
      withContext(Dispatchers.IO) {
        val collection = requireEngine().browse(
          browseId,
          limit?.takeIf { it > 0 }?.toUInt(),
        )
        onlineCollectionToMap(collection)
      }
    }

    AsyncFunction("resolveBestStream") Coroutine {
        trackId: String,
        title: String,
        artist: String,
        durationMs: Long?,
        preferLossless: Boolean,
        prefer320: Boolean,
      ->
      withContext(Dispatchers.IO) {
        streamInfoToMap(
          requireEngine().resolveBestStream(
            trackId,
            title,
            artist,
            durationMs?.toLong(),
            preferLossless,
            prefer320,
          ),
        )
      }
    }

    AsyncFunction("resolveDownloadStream") Coroutine {
        trackId: String,
        title: String,
        artist: String,
        durationMs: Long?,
        preferLossless: Boolean,
        prefer320: Boolean,
      ->
      withContext(Dispatchers.IO) {
        streamInfoToMap(
          requireEngine().resolveDownloadStream(
            trackId,
            title,
            artist,
            durationMs?.toLong(),
            preferLossless,
            prefer320,
          ),
        )
      }
    }

    AsyncFunction("embedLyrics") Coroutine { path: String, lyrics: String ->
      withContext(Dispatchers.IO) {
        rustEmbedLyrics(path, lyrics)
      }
    }

    AsyncFunction("sourceHealth") Coroutine { ->
      withContext(Dispatchers.IO) {
        requireEngine().sourceHealth().map(::sourceHealthToMap)
      }
    }

    AsyncFunction("relatedTracks") Coroutine {
        trackId: String,
        title: String,
        artist: String,
        language: String?,
        limit: Int?,
      ->
      withContext(Dispatchers.IO) {
        requireEngine().relatedTracks(
          trackId,
          title,
          artist,
          language,
          limit?.takeIf { it > 0 }?.toUInt(),
        ).map(::trackToMap)
      }
    }

    AsyncFunction("setYoutubeSession") Coroutine {
        cookie: String,
        visitorData: String?,
        dataSyncId: String?,
      ->
      withContext(Dispatchers.IO) {
        requireEngine().setYoutubeSession(cookie, visitorData, dataSyncId)
      }
    }

    AsyncFunction("clearYoutubeSession") Coroutine { ->
      withContext(Dispatchers.IO) { requireEngine().clearYoutubeSession() }
    }

    AsyncFunction("hasYoutubeSession") Coroutine { ->
      withContext(Dispatchers.IO) { requireEngine().hasYoutubeSession() }
    }

    AsyncFunction("youtubeLyrics") Coroutine { videoId: String ->
      withContext(Dispatchers.IO) { requireEngine().youtubeLyrics(videoId) }
    }

    AsyncFunction("youtubeAccount") Coroutine { ->
      withContext(Dispatchers.IO) {
        val account = requireEngine().youtubeAccount()
        mapOf(
          "name" to account.name,
          "handle" to account.handle,
          "avatarUrl" to account.avatarUrl,
        )
      }
    }

    AsyncFunction("setEnabledSources") Coroutine { sources: List<String> ->
      withContext(Dispatchers.IO) { requireEngine().setEnabledSources(sources) }
    }

    AsyncFunction("enabledSources") Coroutine { ->
      withContext(Dispatchers.IO) { requireEngine().enabledSources() }
    }

    AsyncFunction("setPreferredSource") Coroutine { source: String? ->
      withContext(Dispatchers.IO) { requireEngine().setPreferredSource(source) }
    }

    AsyncFunction("preferredSource") Coroutine { ->
      withContext(Dispatchers.IO) { requireEngine().preferredSource() }
    }

    AsyncFunction("resolveBestStreamWithSource") Coroutine {
        trackId: String,
        title: String,
        artist: String,
        durationMs: Long?,
        preferLossless: Boolean,
        prefer320: Boolean,
        source: String?,
      ->
      withContext(Dispatchers.IO) {
        streamInfoToMap(
          requireEngine().resolveBestStreamWithSource(
            trackId,
            title,
            artist,
            durationMs?.toLong(),
            preferLossless,
            prefer320,
            source,
          ),
        )
      }
    }

    AsyncFunction("resolveDownloadStreamWithSource") Coroutine {
        trackId: String,
        title: String,
        artist: String,
        durationMs: Long?,
        preferLossless: Boolean,
        prefer320: Boolean,
        source: String?,
      ->
      withContext(Dispatchers.IO) {
        streamInfoToMap(
          requireEngine().resolveDownloadStreamWithSource(
            trackId,
            title,
            artist,
            durationMs?.toLong(),
            preferLossless,
            prefer320,
            source,
          ),
        )
      }
    }

    AsyncFunction("downloadBestTrackWithSource") Coroutine {
        trackId: String,
        title: String,
        artist: String,
        durationMs: Long?,
        preferLossless: Boolean,
        prefer320: Boolean,
        destPath: String,
        source: String?,
      ->
      withContext(Dispatchers.IO) {
        downloadInfoToMap(
          requireEngine().downloadBestTrackWithSource(
            trackId,
            title,
            artist,
            durationMs?.toLong(),
            preferLossless,
            prefer320,
            destPath,
            source,
          ),
        )
      }
    }

    AsyncFunction("getWebViewCookies") Coroutine { url: String ->
      withContext(Dispatchers.Main) {
        android.webkit.CookieManager.getInstance().getCookie(url)
      }
    }

    AsyncFunction("clearWebViewCookies") Coroutine { ->
      withContext(Dispatchers.Main) {
        // Mirror Echo Music's WebAuthSessionCleaner: clear WebView storage,
        // saved form/password data and both session + persistent cookies.
        try {
          val appContext = appContext.applicationContext
          android.webkit.WebStorage.getInstance().deleteAllData()
          val db = android.webkit.WebViewDatabase.getInstance(appContext)
          db.clearFormData()
          db.clearHttpAuthUsernamePassword()
          db.clearUsernamePassword()
        } catch (e: Throwable) {
          // Best-effort cleanup of WebView storage.
        }
        val cookies = android.webkit.CookieManager.getInstance()
        cookies.removeSessionCookies(null)
        cookies.removeAllCookies(null)
        cookies.flush()
      }
    }

    AsyncFunction("invalidateStreamCache") Coroutine { trackId: String ->
      withContext(Dispatchers.IO) {
        requireEngine().invalidateStreamCache(trackId)
      }
    }

    AsyncFunction("downloadBestTrack") Coroutine {
        trackId: String,
        title: String,
        artist: String,
        durationMs: Long?,
        preferLossless: Boolean,
        prefer320: Boolean,
        destPath: String,
      ->
      withContext(Dispatchers.IO) {
        downloadInfoToMap(
          requireEngine().downloadBestTrack(
            trackId,
            title,
            artist,
            durationMs?.toLong(),
            preferLossless,
            prefer320,
            destPath,
          ),
        )
      }
    }

    AsyncFunction("clearCache") Coroutine { ->
      withContext(Dispatchers.IO) { requireEngine().clearCache() }
    }

    AsyncFunction("pruneCache") Coroutine { ->
      withContext(Dispatchers.IO) { requireEngine().pruneCache() }
    }
  }

  private fun trackToMap(track: RustTrack): Map<String, Any?> = mapOf(
    "id" to track.id,
    "title" to track.title,
    "artist" to track.artist,
    "album" to track.album,
    "durationMs" to track.durationMs,
    "thumbnailUrl" to track.thumbnailUrl,
    "artistId" to track.artistId,
    "albumId" to track.albumId,
    "genre" to track.genre,
  )

  private fun albumToMap(album: RustAlbum): Map<String, Any?> = mapOf(
    "id" to album.id,
    "title" to album.title,
    "artist" to album.artist,
    "year" to album.year,
    "thumbnailUrl" to album.thumbnailUrl,
  )

  private fun artistToMap(artist: RustArtist): Map<String, Any?> = mapOf(
    "id" to artist.id,
    "name" to artist.name,
    "subtitle" to artist.subtitle,
    "thumbnailUrl" to artist.thumbnailUrl,
  )

  private fun playlistToMap(playlist: RustPlaylist): Map<String, Any?> = mapOf(
    "id" to playlist.id,
    "title" to playlist.title,
    "author" to playlist.author,
    "trackCount" to playlist.trackCount,
    "thumbnailUrl" to playlist.thumbnailUrl,
  )

  private fun searchResultsToMap(results: RustSearchResults): Map<String, Any?> = mapOf(
    "query" to results.query,
    "filter" to results.filter,
    "tracks" to results.tracks.map(::trackToMap),
    "albums" to results.albums.map(::albumToMap),
    "artists" to results.artists.map(::artistToMap),
    "playlists" to results.playlists.map(::playlistToMap),
  )

  private fun homeItemToMap(item: RustHomeItem): Map<String, Any?> = mapOf(
    "id" to item.id,
    "title" to item.title,
    "subtitle" to item.subtitle,
    "thumbnailUrl" to item.thumbnailUrl,
    "kind" to item.kind,
    "browseId" to item.browseId,
  )

  private fun homeSectionToMap(section: RustHomeSection): Map<String, Any?> = mapOf(
    "title" to section.title,
    "items" to section.items.map(::homeItemToMap),
  )

  private fun homeFeedToMap(feed: RustHomeFeed): Map<String, Any?> = mapOf(
    "sections" to feed.sections.map(::homeSectionToMap),
  )

  private fun onlineCollectionToMap(collection: RustOnlineCollection): Map<String, Any?> = mapOf(
    "id" to collection.id,
    "title" to collection.title,
    "subtitle" to collection.subtitle,
    "thumbnailUrl" to collection.thumbnailUrl,
    "tracks" to collection.tracks.map(::trackToMap),
    "sections" to collection.sections.map(::homeSectionToMap),
  )

  private fun streamInfoToMap(stream: RustStreamInfo): Map<String, Any?> = mapOf(
    "trackId" to stream.trackId,
    "url" to stream.url,
    "mimeType" to stream.mimeType,
    "bitrateKbps" to stream.bitrateKbps,
    "expiresInSeconds" to stream.expiresInSeconds,
    "source" to stream.source,
    "genre" to stream.genre,
  )

  private fun sourceHealthToMap(health: RustSourceHealth): Map<String, Any?> = mapOf(
    "name" to health.name,
    "kind" to health.kind,
    "available" to health.available,
    "failures" to health.failures,
    "lastError" to health.lastError,
  )

  private fun downloadInfoToMap(info: RustDownloadInfo): Map<String, Any?> = mapOf(
    "trackId" to info.trackId,
    "path" to info.path,
    "bytes" to info.bytes,
    "source" to info.source,
  )
}
