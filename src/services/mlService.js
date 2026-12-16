/**
 * Local Machine Learning Transcription Service
 * Transcribes any local audio file (MP3, WAV, M4A, FLAC) using local Whisper ML model
 * and returns millisecond-precise line and word timestamps.
 */

import { computeLineBoundaries } from './boundaryService.js';

export async function transcribeLocalAudio(audioFileOrBlob) {
  if (!audioFileOrBlob) {
    return { isSynced: false, syncedLines: [], plainLyrics: null };
  }

  try {
    const baseUrl = typeof window !== 'undefined' ? '' : 'http://localhost:5173';
    const res = await fetch(`${baseUrl}/api/ml-transcribe`, {
      method: 'POST',
      body: audioFileOrBlob,
    });

    if (!res.ok) {
      throw new Error(`ML Transcribe failed with status ${res.status}`);
    }

    const data = await res.json();
    if (data.isSynced && Array.isArray(data.syncedLines) && data.syncedLines.length > 0) {
      const processed = computeLineBoundaries(data.syncedLines);
      return {
        isSynced: true,
        syncedLines: processed,
        plainLyrics: data.plainLyrics || processed.map((l) => l.text).join('\n'),
        source: 'local-whisper-ml',
      };
    }

    return { isSynced: false, syncedLines: [], plainLyrics: null };
  } catch (err) {
    console.warn('[mlService] Local ML Transcription error:', err);
    return { isSynced: false, syncedLines: [], plainLyrics: null };
  }
}
