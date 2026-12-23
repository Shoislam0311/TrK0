//! Audio file tag helpers (embedding lyrics into downloaded tracks).

use std::path::Path;

use lofty::config::WriteOptions;
use lofty::file::{AudioFile, TaggedFileExt};
use lofty::tag::{ItemKey, Tag};

use crate::error::{CoreError, CoreResult};

/// Embeds `lyrics` in the audio file's primary lyrics tag.
///
/// Supports the containers used by downloads (MP3/ID3v2 USLT, MP4/M4A `©lyr`,
/// FLAC/Ogg/Opus Vorbis `LYRICS`). Returns an error for unsupported containers
/// such as WebM so callers can keep the downloaded file and log the failure.
pub fn embed_lyrics(path: &str, lyrics: &str) -> CoreResult<()> {
    let lyrics = lyrics.trim();
    if lyrics.is_empty() {
        return Ok(());
    }
    let path = Path::new(path);
    if !path.is_file() {
        return Err(CoreError::NotFound(format!(
            "audio file `{}` does not exist",
            path.display()
        )));
    }

    let mut tagged_file = lofty::read_from_path(path)
        .map_err(|e| CoreError::Io(format!("could not read audio tags: {e}")))?;
    let tag_type = tagged_file.primary_tag_type();
    if tagged_file.primary_tag_mut().is_none() {
        tagged_file.insert_tag(Tag::new(tag_type));
    }
    let tag = tagged_file
        .primary_tag_mut()
        .ok_or_else(|| CoreError::Io("audio file has no writable tag".into()))?;
    if !tag.insert_text(ItemKey::Lyrics, lyrics.to_string()) {
        return Err(CoreError::InvalidInput(
            "lyrics tag is not supported by this audio format".into(),
        ));
    }
    tagged_file
        .save_to_path(path, WriteOptions::default())
        .map_err(|e| CoreError::Io(format!("could not write audio tags: {e}")))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use lofty::tag::ItemKey;

    #[test]
    fn embeds_lyrics_in_mp3_like_id3_containers() {
        // Minimal valid WAV (8 kHz, 8-bit mono PCM) uses ID3v2 as primary tag.
        let dir = std::env::temp_dir().join(format!("trk0-tags-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("sample.wav");
        let mut wav = Vec::new();
        wav.extend_from_slice(b"RIFF");
        wav.extend_from_slice(&38u32.to_le_bytes());
        wav.extend_from_slice(b"WAVEfmt ");
        wav.extend_from_slice(&16u32.to_le_bytes());
        wav.extend_from_slice(&1u16.to_le_bytes());
        wav.extend_from_slice(&1u16.to_le_bytes());
        wav.extend_from_slice(&8000u32.to_le_bytes());
        wav.extend_from_slice(&8000u32.to_le_bytes());
        wav.extend_from_slice(&1u16.to_le_bytes());
        wav.extend_from_slice(&8u16.to_le_bytes());
        wav.extend_from_slice(b"data");
        wav.extend_from_slice(&1u32.to_le_bytes());
        wav.push(0x80);
        wav.push(0);
        std::fs::write(&path, &wav).unwrap();

        embed_lyrics(path.to_str().unwrap(), "[00:01.00]hello").unwrap();
        let tagged = lofty::read_from_path(&path).unwrap();
        let tag = tagged.primary_tag().unwrap();
        assert_eq!(tag.get_string(&ItemKey::Lyrics), Some("[00:01.00]hello"));

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn ignores_empty_lyrics_and_missing_files() {
        assert!(embed_lyrics("/does/not/exist.mp3", "  ").is_ok());
        assert!(embed_lyrics("/does/not/exist.mp3", "lyrics").is_err());
    }
}
