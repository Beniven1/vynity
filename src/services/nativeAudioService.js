/**
 * Native Android Background Audio Service Controller
 * Interfaces with Capacitor BackgroundAudio plugin so audio continues
 * uninterrupted when Android screen turns off.
 */

export function startNativeBackgroundAudio() {
  try {
    if (typeof window !== 'undefined' && window.Capacitor?.isNativePlatform?.()) {
      const plugin = window.Capacitor.Plugins?.BackgroundAudio;
      if (plugin && typeof plugin.start === 'function') {
        plugin.start().catch((err) => console.warn('[NativeAudio] Failed starting background service:', err));
      }
    }
  } catch {}
}

export function stopNativeBackgroundAudio() {
  try {
    if (typeof window !== 'undefined' && window.Capacitor?.isNativePlatform?.()) {
      const plugin = window.Capacitor.Plugins?.BackgroundAudio;
      if (plugin && typeof plugin.stop === 'function') {
        plugin.stop().catch((err) => console.warn('[NativeAudio] Failed stopping background service:', err));
      }
    }
  } catch {}
}
