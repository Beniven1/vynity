/**
 * Offline Audio & Lyrics Download Engine
 * Stores authentic audio Blobs in IndexedDB and full millisecond-accurate lyrics
 * in persistent storage for complete 100% offline playback.
 */

import { fetchLyrics } from './lyricsService.js';
import { getDB, AUDIO_STORE, LYRICS_STORE, saveLyricsToDB, getLyricsFromDB } from './db.js';

export { saveLyricsToDB, getLyricsFromDB };

/**
 * Save audio blob to IndexedDB
 */
export async function saveOfflineAudio(trackId, audioBlob, metadata = {}) {
  try {
    const db = await getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction([AUDIO_STORE], 'readwrite');
      const store = tx.objectStore(AUDIO_STORE);
      const record = {
        id: trackId,
        blob: audioBlob,
        size: audioBlob.size,
        type: audioBlob.type || 'audio/mp4',
        downloadedAt: Date.now(),
        ...metadata,
      };
      const req = store.put(record);
      req.onsuccess = () => resolve(true);
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    console.warn('[downloadService] saveOfflineAudio error:', err);
    return false;
  }
}

/**
 * Get offline audio blob from IndexedDB
 */
export async function getOfflineAudioBlob(trackId) {
  if (!trackId) return null;
  try {
    const db = await getDB();
    return new Promise((resolve) => {
      const tx = db.transaction([AUDIO_STORE], 'readonly');
      const store = tx.objectStore(AUDIO_STORE);
      const req = store.get(trackId);
      req.onsuccess = () => {
        if (req.result && req.result.blob) {
          // Strict full-song requirement: authentic songs are > 500,000 bytes.
          // Automatically purge any stale legacy 30s preview snippets (< 500 KB) from IndexedDB!
          if (req.result.blob.size > 500000) {
            resolve(req.result.blob);
          } else {
            try {
              const delTx = db.transaction([AUDIO_STORE], 'readwrite');
              delTx.objectStore(AUDIO_STORE).delete(trackId);
            } catch {}
            resolve(null);
          }
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

/**
 * Check if a single track is downloaded to IndexedDB
 */
export async function isTrackDownloaded(trackId) {
  if (!trackId) return false;
  try {
    const blob = await getOfflineAudioBlob(trackId);
    return !!blob;
  } catch {
    return false;
  }
}


/**
 * Check if all tracks of a playlist are verified in IndexedDB
 */
export async function isPlaylistDownloaded(playlistId, tracks = []) {
  if (!playlistId || !tracks || tracks.length === 0) return false;

  try {
    const db = await getDB();
    const results = await Promise.all(
      tracks.map(
        (track) =>
          new Promise((resolve) => {
            if (!track?.id) return resolve(false);
            const tx = db.transaction([AUDIO_STORE], 'readonly');
            const store = tx.objectStore(AUDIO_STORE);
            const req = store.get(track.id);
            req.onsuccess = () => {
              if (req.result && req.result.blob && req.result.blob.size > 500000) {
                resolve(true);
              } else {
                resolve(false);
              }
            };
            req.onerror = () => resolve(false);
          })
      )
    );

    // Only considered downloaded if every single track exists on disk
    return results.every(Boolean);
  } catch {
    return false;
  }
}

/**
 * Download a single track's full audio + lyrics
 */
export async function downloadTrackAudioAndLyrics(track) {
  if (!track) return false;

  try {
    // 1. Download & cache Lyrics first
    try {
      const lyrics = await fetchLyrics(track.artist, track.title, track.duration, track.videoId);
      if (lyrics) {
        await saveLyricsToDB(track.artist, track.title, lyrics);
      }
    } catch (e) {
      console.warn('[downloadService] Lyrics download warning:', e);
    }

    // 2. Download High-Speed Full Audio Stream
    let audioBlob = null;
    if (track.url && (track.url.startsWith('/audio/') || track.url.startsWith('blob:'))) {
      const res = await fetch(track.url);
      if (res.ok) {
        audioBlob = await res.blob();
      }
    }

    // Server full audio stream download via yt-dlp & SSD disk cache
    if (!audioBlob && (track.videoId || track.scUrl || (track.artist && track.title))) {
      let vid = track.videoId;
      if (!vid && track.artist && track.title) {
        try {
          const sRes = await fetch(`/api/yt-search?q=${encodeURIComponent(`${track.artist} ${track.title}`)}&limit=1`);
          if (sRes.ok) {
            const sData = await sRes.json();
            if (sData.tracks && sData.tracks.length > 0) {
              vid = sData.tracks[0].videoId;
            }
          }
        } catch {}
      }

      const query = new URLSearchParams();
      if (vid) query.set('videoId', vid);
      if (track.scUrl) query.set('scUrl', track.scUrl);
      if (track.artist) query.set('artist', track.artist);
      if (track.title) query.set('title', track.title);

      try {
        const res = await fetch(`/api/download-audio?${query.toString()}`);
        if (res.ok) {
          const blob = await res.blob();
          // Full song verification: authentic songs are > 500 KB (previews are < 500KB, full tracks are 2MB+)
          if (blob && blob.size > 500000) {
            audioBlob = blob;
          }
        }
      } catch (err) {
        console.warn(`[downloadService] Stream download failed for "${track.title}":`, err.message);
      }
    }

    // Authentic Full Track Offline Verification:
    // Strictly require a complete audio stream (> 500 KB) — NEVER save 30-second Deezer preview snippets!
    if (audioBlob && audioBlob.size > 500000) {
      await saveOfflineAudio(track.id, audioBlob, {
        title: track.title,
        artist: track.artist,
        duration: track.duration,
      });

      // Also index by videoId if present for dual-lookup offline support
      if (track.videoId && track.videoId !== track.id) {
        await saveOfflineAudio(track.videoId, audioBlob, {
          title: track.title,
          artist: track.artist,
          duration: track.duration,
        });
      }

      // Mark track in downloaded set
      try {
        const stored = JSON.parse(localStorage.getItem('vynity_downloaded_track_ids') || '[]');
        if (!stored.includes(track.id)) {
          stored.push(track.id);
          localStorage.setItem('vynity_downloaded_track_ids', JSON.stringify(stored));
        }
      } catch {}

      return true;
    }

    return false;
  } catch (err) {
    console.warn(`[downloadService] Failed downloading "${track.title}":`, err);
    return false;
  }
}

/**
 * Pre-cache lyrics for an array of tracks in the background
 */
export function preCachePlaylistLyrics(tracks = []) {
  if (!tracks || !tracks.length) return;

  // Background fetch in non-blocking batches of 4
  const queue = [...tracks];
  const runBatch = async () => {
    const batch = queue.splice(0, 4);
    if (!batch.length) return;

    await Promise.all(
      batch.map(async (track) => {
        if (!track?.artist || !track?.title) return;
        try {
          const l = await fetchLyrics(track.artist, track.title, track.duration, track.videoId);
          if (l) {
            await saveLyricsToDB(track.artist, track.title, l);
          }
        } catch {}
      })
    );

    if (queue.length > 0) {
      setTimeout(runBatch, 250);
    }
  };

  setTimeout(runBatch, 100);
}

/**
 * Download an entire playlist: downloads all audio tracks and lyrics sequentially with progress callbacks
 * ONLY succeeds and marks downloaded when 100% of tracks are stored.
 */
export async function downloadPlaylistTracks(playlist, tracks, onProgress) {
  if (!playlist || !tracks || !tracks.length) return false;

  const total = tracks.length;
  let successful = 0;

  for (let i = 0; i < tracks.length; i++) {
    const track = tracks[i];
    if (!track) continue;

    if (onProgress) {
      onProgress({
        current: i + 1,
        total,
        percentage: Math.round(((i + 1) / total) * 100),
        trackTitle: track.title,
      });
    }

    const ok = await downloadTrackAudioAndLyrics(track);
    if (ok) successful++;
  }

  // Strictly verify in IndexedDB that all tracks were stored
  const isFullySaved = await isPlaylistDownloaded(playlist.id, tracks);

  if (isFullySaved || successful === total) {
    try {
      localStorage.setItem(`vynity_dl_${playlist.id}`, 'true');
    } catch {}
    return { success: true, count: successful, total };
  }

  return { success: false, count: successful, total };
}

/**
 * Remove an offline playlist download
 */
export async function removeOfflinePlaylist(playlistId, tracks = []) {
  try {
    localStorage.removeItem(`vynity_dl_${playlistId}`);
    const db = await getDB();
    const tx = db.transaction([AUDIO_STORE], 'readwrite');
    const store = tx.objectStore(AUDIO_STORE);

    for (const track of tracks) {
      if (track?.id) {
        store.delete(track.id);
      }
    }
  } catch (err) {
    console.warn('[downloadService] Remove error:', err);
  }
}
