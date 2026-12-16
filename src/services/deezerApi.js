// Centralized Deezer API client (Vite Proxy + JSONP fallback for 100% CORS-free real photos & charts)

export async function fetchDeezer(endpoint) {
  const clean = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  const baseUrl = typeof window !== 'undefined' ? '' : 'http://localhost:5173';

  // 1. Fast local Vite dev proxy
  try {
    const res = await fetch(`${baseUrl}/api/deezer${clean}`);
    if (res.ok) {
      return await res.json();
    }
  } catch {
    // Continue
  }

  // 2. Direct fetch (works in Node.js or environments with CORS disabled)
  if (typeof window === 'undefined') {
    try {
      const direct = await fetch(`https://api.deezer.com${clean}`);
      if (direct.ok) return await direct.json();
    } catch {}
  }

  // 3. Browser JSONP (Bypasses CORS restrictions in all browsers)
  return new Promise((resolve, reject) => {
    if (typeof document === 'undefined') {
      return reject(new Error('Browser document required for JSONP'));
    }

    const cbName = 'dz_cb_' + Math.random().toString(36).substring(2, 9);
    const script = document.createElement('script');
    const separator = clean.includes('?') ? '&' : '?';
    script.src = `https://api.deezer.com${clean}${separator}output=jsonp&callback=${cbName}`;

    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('Deezer request timed out'));
    }, 8000);

    function cleanup() {
      clearTimeout(timer);
      delete window[cbName];
      if (script.parentNode) script.parentNode.removeChild(script);
    }

    window[cbName] = (data) => {
      cleanup();
      resolve(data);
    };

    script.onerror = () => {
      cleanup();
      reject(new Error('Deezer JSONP script load failed'));
    };

    document.head.appendChild(script);
  });
}
