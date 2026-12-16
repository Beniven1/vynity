/**
 * Audio Identification Service (Tap-to-Shazam / Microphone Recognition)
 * Captures live microphone audio using the Web Audio API / MediaRecorder,
 * and identifies the track against the Shazam fingerprint database via /api/identify-audio.
 */

let activeStream = null;

export async function identifySurroundingAudio(onStatus) {
  try {
    if (onStatus) onStatus('listening', 'Listening to music around you...');

    // Request microphone access
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        sampleRate: 44100,
        echoCancellation: false,
        noiseSuppression: false,
      },
    });
    activeStream = stream;

    const mimeType = MediaRecorder.isTypeSupported('audio/webm')
      ? 'audio/webm'
      : MediaRecorder.isTypeSupported('audio/ogg')
      ? 'audio/ogg'
      : '';

    const mediaRecorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    const chunks = [];

    mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) {
        chunks.push(e.data);
      }
    };

    return await new Promise((resolve) => {
      mediaRecorder.onstop = async () => {
        // Immediately release the microphone indicator in browser
        stream.getTracks().forEach((track) => track.stop());
        activeStream = null;

        if (chunks.length === 0) {
          if (onStatus) onStatus('error', 'No audio was recorded.');
          return resolve(null);
        }

        if (onStatus) onStatus('analyzing', 'Matching audio fingerprint...');

        try {
          const blob = new Blob(chunks, { type: mediaRecorder.mimeType || 'audio/webm' });
          const res = await fetch('/api/identify-audio', {
            method: 'POST',
            body: blob,
            headers: { 'Content-Type': blob.type },
          });

          if (res.ok) {
            const data = await res.json();
            if (data?.found && data?.track) {
              if (onStatus) onStatus('success', `Found: ${data.track.artist} - ${data.track.title}`, data.track);
              return resolve(data.track);
            }
          }
          if (onStatus) onStatus('no_match', 'No match found. Try playing louder or closer to the mic.');
          resolve(null);
        } catch (err) {
          console.warn('[AudioIdentify] Recognition request failed:', err);
          if (onStatus) onStatus('error', 'Connection error while identifying audio.');
          resolve(null);
        }
      };

      mediaRecorder.start();

      // Record for 4.5 seconds for high accuracy
      setTimeout(() => {
        if (mediaRecorder.state === 'recording') {
          mediaRecorder.stop();
        }
      }, 4500);
    });
  } catch (err) {
    if (activeStream) {
      activeStream.getTracks().forEach((t) => t.stop());
      activeStream = null;
    }
    console.warn('[AudioIdentify] Microphone access error:', err);
    if (onStatus) onStatus('denied', 'Microphone permission denied or unavailable.');
    return null;
  }
}

export function cancelAudioIdentification() {
  if (activeStream) {
    activeStream.getTracks().forEach((t) => t.stop());
    activeStream = null;
  }
}
