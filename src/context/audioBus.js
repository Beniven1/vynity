/**
 * High-performance audio progress event bus
 * Allows 60/120fps frame-accurate synchronization without triggering React re-renders
 */

const progressListeners = new Set();
let latestProgress = { currentTime: 0, duration: 0, isSeeking: false, timestamp: 0 };

export const getAudioProgress = () => latestProgress;

export const subscribeAudioProgress = (callback) => {
  progressListeners.add(callback);
  // Immediately provide current audio progress on frame 0 so subscribers don't start with 0
  if (latestProgress.currentTime > 0) {
    try {
      callback(latestProgress.currentTime, latestProgress.duration, latestProgress.isSeeking);
    } catch {}
  }
  return () => {
    progressListeners.delete(callback);
  };
};

export const emitAudioProgress = (currentTime, duration, isSeeking = false) => {
  latestProgress = {
    currentTime: typeof currentTime === 'number' && !isNaN(currentTime) ? currentTime : 0,
    duration: typeof duration === 'number' && !isNaN(duration) ? duration : 0,
    isSeeking: Boolean(isSeeking),
    timestamp: typeof performance !== 'undefined' ? performance.now() : Date.now(),
  };
  progressListeners.forEach((fn) => {
    try {
      fn(latestProgress.currentTime, latestProgress.duration, latestProgress.isSeeking);
    } catch (e) {
      console.warn('[audioBus] listener error:', e);
    }
  });
};
