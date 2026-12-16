import crypto from 'crypto';
import { Readable } from 'stream';

const AUDIOMACK_CONSUMER_KEY = 'audiomack-web';
const AUDIOMACK_CONSUMER_SECRET = 'bd8a07e9f23fbe9d808646b730f89b8e';
const AUDIOMACK_API_BASE = 'https://api.audiomack.com/v1';

// In-memory cache for resolved Audiomack tracks and streams (expires after 1 hour)
const audiomackCache = new Map();

/**
 * Generate OAuth 1.0a Authorization header for Audiomack API
 */
export function generateAudiomackOAuthHeader(method, url, extraParams = {}) {
  const nonce = crypto.randomBytes(16).toString('hex');
  const timestamp = Math.floor(Date.now() / 1000).toString();

  const oauthParams = {
    oauth_consumer_key: AUDIOMACK_CONSUMER_KEY,
    oauth_nonce: nonce,
    oauth_signature_method: 'HMAC-SHA1',
    oauth_timestamp: timestamp,
    oauth_version: '1.0',
    ...extraParams,
  };

  const paramKeys = Object.keys(oauthParams).sort();
  const paramString = paramKeys
    .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(oauthParams[k])}`)
    .join('&');

  const baseString = `${method.toUpperCase()}&${encodeURIComponent(url)}&${encodeURIComponent(paramString)}`;
  const signingKey = `${encodeURIComponent(AUDIOMACK_CONSUMER_SECRET)}&`;
  const signature = crypto.createHmac('sha1', signingKey).update(baseString).digest('base64');

  const headerParams = { ...oauthParams, oauth_signature: signature };

  return (
    'OAuth ' +
    Object.keys(headerParams)
      .filter((k) => k.startsWith('oauth_'))
      .sort()
      .map((k) => `${encodeURIComponent(k)}="${encodeURIComponent(headerParams[k])}"`)
      .join(', ')
  );
}

/**
 * Parse ISO 8601 duration (e.g. "PT2M29S" -> 149 seconds)
 */
function parseDurationSec(iso) {
  if (!iso || typeof iso !== 'string') return 180;
  const m = iso.match(/PT(?:(\d+)M)?(?:(\d+)S)?/i);
  if (!m) return 180;
  const mins = parseInt(m[1] || '0', 10);
  const secs = parseInt(m[2] || '0', 10);
  return mins * 60 + secs || 180;
}

/**
 * Format seconds into mm:ss
 */
function formatTime(seconds) {
  if (!seconds || isNaN(seconds)) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

/**
 * Resolve direct Audiomack URL to full playable Vynity track
 */
export async function resolveAudiomackTrack(rawUrl) {
  const cleanUrl = (rawUrl || '').trim();
  if (audiomackCache.has(cleanUrl)) {
    const cached = audiomackCache.get(cleanUrl);
    if (Date.now() - cached.timestamp < 3600 * 1000) {
      return cached.track;
    }
  }

  // Support patterns:
  // https://audiomack.com/:artist/song/:songSlug
  // https://audiomack.com/embed/:artist/song/:songSlug
  const slugMatch = cleanUrl.match(/audiomack\.com\/(?:embed\/)?([^/]+)\/song\/([^/?#]+)/i);
  if (!slugMatch) return null;

  const [_, artistSlug, songSlug] = slugMatch;
  const embedUrl = `https://audiomack.com/embed/${artistSlug}/song/${songSlug}`;

  try {
    const res = await fetch(embedUrl, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
    });

    if (!res.ok) {
      console.warn(`[Audiomack] Embed page returned status ${res.status} for ${embedUrl}`);
      return null;
    }

    const html = await res.text();

    // Extract metadata from Next.js payload or OpenGraph/schema tags
    const id = (html.match(/\\"id\\":\\"(\d+)\\"/) || html.match(/"id":"(\d+)"/))?.[1];
    let title = (html.match(/\\"title\\":\\"([^"\\]+)\\"/) || html.match(/"title":"([^"\\]+)"/))?.[1];
    let artist = (html.match(/\\"artistName\\":\\"([^"\\]+)\\"/) || html.match(/"artistName":"([^"\\]+)"/))?.[1];
    let image = (html.match(/\\"image\\":\\"([^"\\]+)\\"/) || html.match(/"image":"([^"\\]+)"/))?.[1];

    // Fallbacks from HTML OpenGraph / Schema
    if (!title) {
      const ogTitle = html.match(/property="og:title"\s+content="([^"]+)"/i) || html.match(/content="([^"]+)"\s+property="og:title"/i);
      if (ogTitle) {
        // e.g. "Shut down by ·༻𐫱༺· YkRy? ·༻𐫱༺·: Listen on Audiomack"
        const parts = ogTitle[1].split(' by ');
        if (parts.length >= 2) {
          title = parts[0].trim();
          artist = artist || parts[1].split(':')[0].trim();
        } else {
          title = ogTitle[1].replace(/: Listen on Audiomack/i, '').trim();
        }
      }
    }

    if (!artist) {
      const byArtistMatch = html.match(/"byArtist":\{"@type":"MusicGroup","name":"([^"]+)"/);
      if (byArtistMatch) {
        artist = byArtistMatch[1];
      } else {
        artist = artistSlug.replace(/[-_]+/g, ' ');
      }
    }

    if (!image) {
      const ogImage = html.match(/property="og:image"\s+content="([^"]+)"/i) || html.match(/content="([^"]+)"\s+property="og:image"/i);
      if (ogImage) image = ogImage[1];
    }

    const durationIso = html.match(/"duration":"(PT[^"]+)"/)?.[1];
    const duration = parseDurationSec(durationIso);

    if (!id) {
      console.warn(`[Audiomack] Could not find music ID for ${cleanUrl}`);
      return null;
    }

    // Call Play endpoint with OAuth 1.0a to get direct audio stream URL
    const playUrl = `${AUDIOMACK_API_BASE}/music/${id}/play`;
    const authHeader = generateAudiomackOAuthHeader('POST', playUrl);
    const playRes = await fetch(playUrl, {
      method: 'POST',
      headers: {
        Authorization: authHeader,
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
        Accept: 'application/json',
      },
    });

    if (!playRes.ok) {
      console.warn(`[Audiomack] Play API returned ${playRes.status}`);
      return null;
    }

    const rawStreamUrl = await playRes.json();
    if (!rawStreamUrl || typeof rawStreamUrl !== 'string') {
      console.warn(`[Audiomack] Invalid stream URL response:`, rawStreamUrl);
      return null;
    }

    const proxyStreamUrl = `/api/search/audiomack-stream?id=${id}&url=${encodeURIComponent(rawStreamUrl)}`;

    const track = {
      id: `audiomack-${id}`,
      audiomackId: id,
      title: title || songSlug.replace(/[-_]+/g, ' '),
      artist: artist || artistSlug,
      album: 'Audiomack Release',
      cover: image || null,
      duration,
      formattedDuration: formatTime(duration),
      source: 'audiomack',
      streamUrl: proxyStreamUrl,
      rawStreamUrl,
      sourceUrl: `https://audiomack.com/${artistSlug}/song/${songSlug}`,
      audioSource: 'Audiomack Master Stream',
      isFullLength: true,
      quality: 'High Definition AAC',
    };

    audiomackCache.set(cleanUrl, { track, timestamp: Date.now() });
    audiomackCache.set(`id:${id}`, { track, timestamp: Date.now() });

    return track;
  } catch (err) {
    console.error(`[Audiomack] Error resolving track:`, err);
    return null;
  }
}

/**
 * Search Audiomack for tracks
 */
export async function searchAudiomackTracks(query, limit = 15) {
  const cleanQ = (query || '').trim();
  if (!cleanQ) return [];

  const searchUrl = `${AUDIOMACK_API_BASE}/search`;
  const params = {
    q: cleanQ,
    show: 'songs',
    limit: String(limit),
  };

  try {
    const authHeader = generateAudiomackOAuthHeader('GET', searchUrl, params);
    const fullUrl = `${searchUrl}?q=${encodeURIComponent(cleanQ)}&show=songs&limit=${limit}`;

    const res = await fetch(fullUrl, {
      headers: {
        Authorization: authHeader,
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
        Accept: 'application/json',
      },
    });

    if (!res.ok) return [];
    const data = await res.json();
    if (!data.results || !Array.isArray(data.results)) return [];

    return data.results.map((item) => {
      const durSec = item.duration || 180;
      const trackId = `audiomack-${item.id}`;
      return {
        id: trackId,
        audiomackId: item.id,
        title: item.title,
        artist: item.artist || item.uploader?.name || 'Artist',
        album: item.album_title || 'Audiomack Release',
        cover: item.image || item.image_small || null,
        duration: durSec,
        formattedDuration: formatTime(durSec),
        source: 'audiomack',
        streamUrl: `/api/search/audiomack-play?id=${item.id}`,
        sourceUrl: item.url || `https://audiomack.com/song/${item.id}`,
        audioSource: 'Audiomack Master Stream',
        isFullLength: true,
      };
    });
  } catch (err) {
    console.warn(`[Audiomack] Search error:`, err.message);
    return [];
  }
}

/**
 * Resolve direct stream URL by Audiomack song ID
 */
export async function getAudiomackStreamById(id) {
  if (!id) return null;
  const playUrl = `${AUDIOMACK_API_BASE}/music/${id}/play`;
  const authHeader = generateAudiomackOAuthHeader('POST', playUrl);
  const res = await fetch(playUrl, {
    method: 'POST',
    headers: {
      Authorization: authHeader,
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
      Accept: 'application/json',
    },
  });

  if (!res.ok) return null;
  return await res.json();
}

/**
 * High-speed proxy for Audiomack audio stream with full HTTP 206 Partial Content & Range support
 */
export async function handleAudiomackStreamRequest(req, res) {
  try {
    const url = new URL(req.url, 'http://localhost');
    let targetStreamUrl = url.searchParams.get('url');
    const songId = url.searchParams.get('id');

    if (!targetStreamUrl && songId) {
      targetStreamUrl = await getAudiomackStreamById(songId);
    }

    if (!targetStreamUrl) {
      res.statusCode = 400;
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Access-Control-Allow-Origin', '*');
      return res.end(JSON.stringify({ error: 'Missing or invalid stream URL' }));
    }

    const rangeHeader = req.headers.range;
    const fetchHeaders = {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    };
    if (rangeHeader) fetchHeaders.Range = rangeHeader;

    let proxyRes = await fetch(targetStreamUrl, { headers: fetchHeaders });

    // If stream URL expired (CloudFront 403), re-fetch fresh stream URL if songId exists
    if (proxyRes.status === 403 && songId) {
      console.log(`[Audiomack] Stream URL expired for ${songId}, renewing signed URL...`);
      const renewedUrl = await getAudiomackStreamById(songId);
      if (renewedUrl && renewedUrl !== targetStreamUrl) {
        targetStreamUrl = renewedUrl;
        proxyRes = await fetch(targetStreamUrl, { headers: fetchHeaders });
      }
    }

    res.statusCode = proxyRes.status;
    res.setHeader('Content-Type', proxyRes.headers.get('content-type') || 'audio/mp4');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'public, max-age=3600');

    if (proxyRes.headers.get('content-range')) {
      res.setHeader('Content-Range', proxyRes.headers.get('content-range'));
    }
    if (proxyRes.headers.get('content-length')) {
      res.setHeader('Content-Length', proxyRes.headers.get('content-length'));
    }

    if (req.method.toUpperCase() === 'HEAD') {
      return res.end();
    }

    const nodeStream = Readable.fromWeb(proxyRes.body);
    nodeStream.on('error', () => {
      // Absorb client disconnect
    });
    nodeStream.pipe(res);
    req.on('close', () => {
      nodeStream.destroy?.();
    });
  } catch (err) {
    console.warn('[Audiomack Stream] Error:', err.message);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.end(JSON.stringify({ error: err.message }));
    }
  }
}
