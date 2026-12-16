/**
 * Global API Routing Configuration
 * Ensures relative /api/ endpoints connect to the host server when running
 * in a native Android APK / Capacitor wrapper, and allows testing against
 * a custom LAN IP (e.g. http://192.168.1.198:3001) during local mobile testing.
 */

export function getApiBaseUrl() {
  if (typeof window === 'undefined') return '';

  // 1. First priority: Explicit custom server host (e.g. PC LAN IP: http://192.168.1.198:3001)
  try {
    const customHost = localStorage.getItem('vynity_server_host');
    if (customHost && customHost.trim()) {
      let trimmed = customHost.trim();
      if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) {
        trimmed = `http://${trimmed}`;
      }
      return trimmed.replace(/\/+$/, '');
    }
  } catch {}

  // 2. Second priority: Capacitor Native Android / iOS wrapper
  const isCapacitorNative = Boolean(
    window.Capacitor?.isNativePlatform?.() ||
    window.location.protocol === 'capacitor:' ||
    (window.location.protocol === 'http:' && window.location.hostname === 'localhost' && window.location.port === '')
  );

  if (isCapacitorNative) {
    // Default production backend for native mobile builds
    return 'https://vynity.app';
  }

  // 3. Web browser development or web production: use relative /api paths
  return '';
}

export function toApiUrl(path) {
  if (!path) return '';
  if (path.startsWith('http://') || path.startsWith('https://') || path.startsWith('blob:') || path.startsWith('data:')) {
    return path;
  }
  const base = getApiBaseUrl();
  if (base && path.startsWith('/')) {
    return `${base}${path}`;
  }
  return path;
}

export function patchGlobalFetch() {
  if (typeof window === 'undefined') return;

  const originalFetch = window.fetch;
  window.fetch = function (input, init) {
    if (typeof input === 'string') {
      if (input.startsWith('/api/') || input.startsWith('/offline-stream/')) {
        const base = getApiBaseUrl();
        if (base && input.startsWith('/api/')) {
          input = `${base}${input}`;
        }
      }
    } else if (input instanceof Request && input.url) {
      const base = getApiBaseUrl();
      if (base) {
        try {
          const u = new URL(input.url, window.location.href);
          if (u.pathname.startsWith('/api/')) {
            const rewritten = `${base}${u.pathname}${u.search}`;
            return originalFetch.call(this, new Request(rewritten, input), init);
          }
        } catch {}
      }
    }
    return originalFetch.call(this, input, init);
  };
}
