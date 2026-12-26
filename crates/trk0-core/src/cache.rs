//! Local SQLite cache for search/home responses and resolved stream URLs.

use std::path::Path;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use rusqlite::{params, Connection, OptionalExtension};
use serde::de::DeserializeOwned;
use serde::Serialize;

use crate::error::{CoreError, CoreResult};
use crate::models::StreamInfo;

/// SQLite-backed engine cache.
pub struct Cache {
    conn: Mutex<Connection>,
}

impl Cache {
    /// Opens (or creates) the cache database at `path`.
    pub fn open(path: &Path) -> CoreResult<Self> {
        if let Some(parent) = path.parent() {
            if !parent.as_os_str().is_empty() {
                std::fs::create_dir_all(parent).map_err(|e| {
                    CoreError::Cache(format!("failed to create cache directory: {e}"))
                })?;
            }
        }

        let conn = Connection::open(path)
            .map_err(|e| CoreError::Cache(format!("failed to open cache: {e}")))?;
        conn.busy_timeout(std::time::Duration::from_secs(5))
            .map_err(|e| CoreError::Cache(format!("failed to set busy timeout: {e}")))?;
        conn.pragma_update(None, "journal_mode", "WAL")
            .map_err(|e| CoreError::Cache(format!("failed to enable WAL: {e}")))?;
        conn.pragma_update(None, "synchronous", "NORMAL")
            .map_err(|e| CoreError::Cache(format!("failed to set synchronous: {e}")))?;
        conn.execute_batch(
            r#"
            CREATE TABLE IF NOT EXISTS kv_cache (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL,
                expires_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS stream_cache (
                track_id TEXT PRIMARY KEY,
                url TEXT NOT NULL,
                mime_type TEXT NOT NULL,
                bitrate_kbps INTEGER,
                expires_in_seconds INTEGER,
                source TEXT NOT NULL,
                expires_at INTEGER NOT NULL
            );
            "#,
        )
        .map_err(|e| CoreError::Cache(format!("failed to initialize cache schema: {e}")))?;

        // Tolerate older development databases created before these columns
        // existed; new installs get the full schema above.
        ensure_column(&conn, "stream_cache", "expires_in_seconds", "INTEGER")?;
        ensure_column(&conn, "stream_cache", "source", "TEXT NOT NULL DEFAULT 'innertube'")?;

        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    /// Reads a JSON value from the key/value cache if it has not expired.
    pub fn get_json<T: DeserializeOwned>(&self, key: &str) -> CoreResult<Option<T>> {
        let now = now_secs();
        let conn = self.lock()?;
        let row: Option<(String, i64)> = conn
            .query_row(
                "SELECT value, expires_at FROM kv_cache WHERE key = ?1",
                params![key],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()
            .map_err(|e| CoreError::Cache(format!("cache read failed: {e}")))?;

        let Some((value, expires_at)) = row else {
            return Ok(None);
        };
        if expires_at <= now {
            conn.execute("DELETE FROM kv_cache WHERE key = ?1", params![key])
                .map_err(|e| CoreError::Cache(format!("cache eviction failed: {e}")))?;
            return Ok(None);
        }

        serde_json::from_str(&value)
            .map(Some)
            .map_err(|e| CoreError::Cache(format!("cached JSON is corrupt: {e}")))
    }

    /// Stores a JSON value in the key/value cache with a TTL in seconds.
    pub fn put_json<T: Serialize>(&self, key: &str, value: &T, ttl_secs: i64) -> CoreResult<()> {
        let encoded = serde_json::to_string(value)
            .map_err(|e| CoreError::Cache(format!("failed to encode cached value: {e}")))?;
        let expires_at = now_secs().saturating_add(ttl_secs.max(0));
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO kv_cache (key, value, expires_at) VALUES (?1, ?2, ?3)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value, expires_at = excluded.expires_at",
            params![key, encoded, expires_at],
        )
        .map_err(|e| CoreError::Cache(format!("cache write failed: {e}")))?;
        Ok(())
    }

    /// Reads a cached stream URL if it has not expired.
    pub fn get_stream(&self, track_id: &str) -> CoreResult<Option<StreamInfo>> {
        let now = now_secs();
        let conn = self.lock()?;
        let row: Option<(String, String, Option<i64>, Option<i64>, String, i64)> = conn
            .query_row(
                "SELECT url, mime_type, bitrate_kbps, expires_in_seconds, source, expires_at
                 FROM stream_cache WHERE track_id = ?1",
                params![track_id],
                |row| {
                    Ok((
                        row.get(0)?,
                        row.get(1)?,
                        row.get(2)?,
                        row.get(3)?,
                        row.get(4)?,
                        row.get(5)?,
                    ))
                },
            )
            .optional()
            .map_err(|e| CoreError::Cache(format!("stream cache read failed: {e}")))?;

        let Some((url, mime_type, bitrate_kbps, _expires_in_seconds, source, expires_at)) = row
        else {
            return Ok(None);
        };
        if expires_at <= now {
            conn.execute(
                "DELETE FROM stream_cache WHERE track_id = ?1",
                params![track_id],
            )
            .map_err(|e| CoreError::Cache(format!("stream cache eviction failed: {e}")))?;
            return Ok(None);
        }

        let remaining = expires_at.saturating_sub(now);
        Ok(Some(StreamInfo {
            track_id: track_id.to_string(),
            url,
            mime_type,
            bitrate_kbps,
            expires_in_seconds: Some(remaining),
            source,
            genre: None,
        }))
    }

    /// Caches a resolved stream URL with a conservative expiry.
    pub fn put_stream(&self, stream: &StreamInfo, ttl_secs: i64) -> CoreResult<()> {
        let now = now_secs();
        let expires_at = now.saturating_add(ttl_secs.max(0));
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO stream_cache
               (track_id, url, mime_type, bitrate_kbps, expires_in_seconds, source, expires_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(track_id) DO UPDATE SET
               url = excluded.url,
               mime_type = excluded.mime_type,
               bitrate_kbps = excluded.bitrate_kbps,
               expires_in_seconds = excluded.expires_in_seconds,
               source = excluded.source,
               expires_at = excluded.expires_at",
            params![
                stream.track_id,
                stream.url,
                stream.mime_type,
                stream.bitrate_kbps,
                stream.expires_in_seconds,
                stream.source,
                expires_at
            ],
        )
        .map_err(|e| CoreError::Cache(format!("stream cache write failed: {e}")))?;
        Ok(())
    }

    /// Removes cached JSON entries whose key matches a SQL LIKE pattern.
    pub fn delete_json_like(&self, pattern: &str) -> CoreResult<()> {
        let conn = self.lock()?;
        conn.execute(
            "DELETE FROM kv_cache WHERE key LIKE ?1 ESCAPE '\\'",
            params![pattern],
        )
        .map_err(|e| CoreError::Cache(format!("kv cache delete failed: {e}")))?;
        Ok(())
    }

    /// Removes a cached stream entry.
    pub fn delete_stream(&self, track_id: &str) -> CoreResult<()> {
        let conn = self.lock()?;
        conn.execute(
            "DELETE FROM stream_cache WHERE track_id = ?1",
            params![track_id],
        )
        .map_err(|e| CoreError::Cache(format!("stream cache delete failed: {e}")))?;
        Ok(())
    }

    /// Removes expired rows from both cache tables.
    pub fn prune_expired(&self) -> CoreResult<()> {
        let now = now_secs();
        let conn = self.lock()?;
        conn.execute("DELETE FROM kv_cache WHERE expires_at <= ?1", params![now])
            .map_err(|e| CoreError::Cache(format!("kv cache prune failed: {e}")))?;
        conn.execute(
            "DELETE FROM stream_cache WHERE expires_at <= ?1",
            params![now],
        )
        .map_err(|e| CoreError::Cache(format!("stream cache prune failed: {e}")))?;
        Ok(())
    }

    /// Removes all cached entries.
    pub fn clear(&self) -> CoreResult<()> {
        let conn = self.lock()?;
        conn.execute("DELETE FROM kv_cache", [])
            .map_err(|e| CoreError::Cache(format!("kv cache clear failed: {e}")))?;
        conn.execute("DELETE FROM stream_cache", [])
            .map_err(|e| CoreError::Cache(format!("stream cache clear failed: {e}")))?;
        Ok(())
    }

    fn lock(&self) -> CoreResult<std::sync::MutexGuard<'_, Connection>> {
        self.conn
            .lock()
            .map_err(|_| CoreError::Cache("cache lock poisoned".into()))
    }
}

fn ensure_column(conn: &Connection, table: &str, column: &str, definition: &str) -> CoreResult<()> {
    let mut stmt = conn
        .prepare(&format!("PRAGMA table_info({table})"))
        .map_err(|e| CoreError::Cache(format!("failed to inspect cache schema: {e}")))?;
    let existing: Vec<String> = stmt
        .query_map([], |row| row.get::<_, String>(1))
        .map_err(|e| CoreError::Cache(format!("failed to inspect cache schema: {e}")))?
        .filter_map(Result::ok)
        .collect();
    if existing.iter().any(|name| name == column) {
        return Ok(());
    }
    conn.execute_batch(&format!(
        "ALTER TABLE {table} ADD COLUMN {column} {definition}"
    ))
    .map_err(|e| CoreError::Cache(format!("failed to migrate cache schema: {e}")))?;
    Ok(())
}

fn now_secs() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::StreamInfo;

    fn temp_db_path(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "trk0-cache-test-{}-{}",
            name,
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        dir.join("cache.sqlite3")
    }

    #[test]
    fn stores_and_reads_json_with_expiry() {
        let path = temp_db_path("json");
        let cache = Cache::open(&path).unwrap();
        cache
            .put_json("k", &serde_json::json!({"a": 1}), 60)
            .unwrap();
        let value: Option<serde_json::Value> = cache.get_json("k").unwrap();
        assert_eq!(value, Some(serde_json::json!({"a": 1})));

        cache.put_json("expired", &serde_json::json!(1), 0).unwrap();
        let expired: Option<serde_json::Value> = cache.get_json("expired").unwrap();
        assert!(expired.is_none());
        let _ = std::fs::remove_dir_all(path.parent().unwrap());
    }

    #[test]
    fn stores_and_reads_stream_metadata() {
        let path = temp_db_path("stream");
        let cache = Cache::open(&path).unwrap();
        let stream = StreamInfo {
            track_id: "abc".into(),
            url: "https://example.test/audio".into(),
            mime_type: "audio/webm".into(),
            bitrate_kbps: Some(160),
            expires_in_seconds: Some(3600),
            source: "jiosaavn".into(),
            genre: None,
        };
        cache.put_stream(&stream, 600).unwrap();
        let cached = cache.get_stream("abc").unwrap().unwrap();
        assert_eq!(cached.url, stream.url);
        assert_eq!(cached.source, "jiosaavn");
        assert_eq!(cached.bitrate_kbps, Some(160));
        assert!(cached.expires_in_seconds.unwrap() > 0);

        cache.clear().unwrap();
        assert!(cache.get_stream("abc").unwrap().is_none());
        let _ = std::fs::remove_dir_all(path.parent().unwrap());
    }
}
