import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { spawn } from 'child_process';
import { Ytdl } from '@distube/ytdl-core';
import {
  db,
  getCachedTrackSource,
  saveCachedTrackSource,
  getCachedResolvedStream,
  saveCachedResolvedStream,
} from './db.js';

// ── In-Memory Resolution Stats ──
let cacheStats = {
  hits: 0,
  misses: 0,
};

// Client for fast-path ytdl
const ytdlClient = new Ytdl();

function getYtDlpCommand() {
  const customBin = process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp';
  const customPath = path.resolve(process.cwd(), 'bin', customBin);
  const linuxBin = '/home/ben/vynity/bin/yt-dlp';
  try {
    if (fs.existsSync(customPath)) {
      return { cmd: customPath, prefixArgs: [] };
    }
    if (fs.existsSync(linuxBin)) {
      return { cmd: linuxBin, prefixArgs: [] };
    }
  } catch {}
  return { cmd: process.platform === 'win32' ? 'python' : 'python3', prefixArgs: ['-m', 'yt_dlp'] };
}

function getEnvWithDeno() {
  const env = { ...process.env };
  const customBin = path.resolve(process.cwd(), 'bin');
  const remoteBin = '/home/ben/vynity/bin';
  const denoDir = path.resolve(process.env.HOME || '/home/ben', '.deno', 'bin');
  env.PATH = `${customBin}:${remoteBin}:${denoDir}:${env.PATH || ''}`;
  return env;
}

/**
 * Compute unique, safe cache key
 */
export function getTrackCacheKey({ videoId, scUrl, artist, title }) {
  if (videoId && !videoId.startsWith('sc-')) {
    const cleanId = videoId.replace(/[^a-zA-Z0-9_-]/g, '_');
    return `yt_${cleanId}`;
  }
  if (scUrl) {
    const hash = crypto.createHash('md5').update(scUrl).digest('hex').slice(0, 16);
    return `sc_${hash}`;
  }
  if (videoId && videoId.startsWith('sc-')) {
    const clean = videoId.slice(3).replace(/[^a-zA-Z0-9_-]/g, '_');
    return `sc_${clean}`;
  }
  if (artist || title) {
    const raw = `${(artist || '').trim().toLowerCase()}:::${(title || '').trim().toLowerCase()}`;
    const hash = crypto.createHash('md5').update(raw).digest('hex').slice(0, 16);
    return `track_${hash}`;
  }
  return null;
}

/**
 * Direct check in SQLite resolved_track_sources
 */
export function getCachedTrack(cacheKey) {
  if (!cacheKey) return null;
  const cached = getCachedResolvedStream(cacheKey);
  if (!cached || !cached.streams || cached.streams.length === 0) return null;
  return {
    key: cacheKey,
    streamUrl: cached.primaryStreamUrl,
    streams: cached.streams,
    source: cached.source,
    expiresAt: cached.expiresAt,
  };
}

/**
 * Step 1: YouTube Direct Audio Resolver (Node ytdl-core fast path -> yt-dlp)
 * Resolves direct googlevideo CDN stream URL + expiration
 */
export async function resolveYouTubeAudio(videoId) {
  if (!videoId || videoId.startsWith('sc-')) return null;

  // 1A. Fast path: Node @distube/ytdl-core (~800-1200ms) with timeout
  try {
    const ytdlPromise = (async () => {
      const info = await ytdlClient.getInfo(videoId);
      const format = info.formats
        .filter((f) => f.hasAudio && !f.hasVideo && f.url)
        .sort((a, b) => (b.audioBitrate || 0) - (a.audioBitrate || 0))[0];

      if (format?.url) {
        let expiresAt = Date.now() + 5 * 3600 * 1000;
        try {
          const u = new URL(format.url);
          const exp = parseInt(u.searchParams.get('expire'), 10);
          if (exp && !isNaN(exp)) {
            expiresAt = exp * 1000;
          }
        } catch {}

        return {
          url: format.url,
          streamUrl: format.url,
          source: 'youtube',
          mimeType: 'audio/mp4',
          expiresAt,
        };
      }
      return null;
    })();

    const timeoutPromise = new Promise((resolve) => setTimeout(() => resolve(null), 2500));
    const fastUrl = await Promise.race([ytdlPromise, timeoutPromise]);
    if (fastUrl) return fastUrl;
  } catch {
    // Falls through to yt-dlp
  }

  // 1B. Fallback: yt-dlp with TV / standard client and optimal audio format selection
  return new Promise((resolve) => {
    const { cmd, prefixArgs } = getYtDlpCommand();
    const args = [
      ...prefixArgs,
      '-g',
      '-f',
      'ba/140/251/bestaudio',
      `https://www.youtube.com/watch?v=${videoId}`,
    ];

    const py = spawn(cmd, args, { env: getEnvWithDeno() });
    let stdout = '';
    py.stdout.on('data', (d) => { stdout += d.toString(); });
    py.on('close', (code) => {
      const urls = stdout.split('\n').map((s) => s.trim()).filter((s) => s.startsWith('http'));
      if (code === 0 && urls.length > 0) {
        const streamUrl = urls[0];
        let expiresAt = Date.now() + 5 * 3600 * 1000;
        try {
          const u = new URL(streamUrl);
          const exp = parseInt(u.searchParams.get('expire'), 10);
          if (exp && !isNaN(exp)) {
            expiresAt = exp * 1000;
          }
        } catch {}

        resolve({
          streamUrl,
          source: 'youtube',
          mimeType: 'audio/mp4',
          expiresAt,
        });
      } else {
        resolve(null);
      }
    });
    py.on('error', () => resolve(null));
  });
}

/**
 * Step 2: SoundCloud Direct Audio Resolver
 */
export async function resolveSoundCloudAudio({ scUrl, videoId, artist, title }) {
  const { cmd, prefixArgs } = getYtDlpCommand();

  // If direct SoundCloud URL or sc- videoId
  let target = scUrl;
  if (!target && videoId && (videoId.includes('soundcloud.com') || videoId.startsWith('sc-'))) {
    const clean = videoId.startsWith('sc-') ? videoId.slice(3) : videoId;
    target = clean.startsWith('http') ? clean : `https://api.soundcloud.com/tracks/${clean}`;
  }

  if (target) {
    return new Promise((resolve) => {
      const py = spawn(cmd, [...prefixArgs, '-g', '-f', 'bestaudio', target], { env: getEnvWithDeno() });
      let stdout = '';
      py.stdout.on('data', (d) => { stdout += d.toString(); });
      py.on('close', (code) => {
        const urls = stdout.split('\n').map((s) => s.trim()).filter((s) => s.startsWith('http'));
        if (code === 0 && urls.length > 0) {
          resolve({
            streamUrl: urls[0],
            source: 'soundcloud',
            mimeType: 'audio/mpeg',
            expiresAt: Date.now() + 6 * 3600 * 1000,
          });
        } else {
          resolve(null);
        }
      });
      py.on('error', () => resolve(null));
    });
  }

  // Search SoundCloud by Artist + Title
  if (!artist && !title) return null;
  const q = `${artist || ''} ${title || ''}`.trim();
  if (!q) return null;

  return new Promise((resolve) => {
    const py = spawn(cmd, [...prefixArgs, '--dump-json', '--flat-playlist', `scsearch3:${q}`], {
      env: getEnvWithDeno(),
    });
    let out = '';
    py.stdout.on('data', (d) => { out += d.toString(); });
    py.on('close', async () => {
      const lines = out.split('\n').filter(Boolean);
      for (const line of lines) {
        try {
          const trackData = JSON.parse(line);
          const trackUrl = trackData.webpage_url || trackData.url;
          if (!trackUrl) continue;

          const streamUrl = await new Promise((r) => {
            const p = spawn(cmd, [...prefixArgs, '-g', '-f', 'bestaudio', trackUrl], {
              env: getEnvWithDeno(),
            });
            let s = '';
            p.stdout.on('data', (d) => { s += d.toString(); });
            p.on('close', (code) => {
              if (code === 0 && s.trim().startsWith('http')) {
                r(s.trim().split('\n')[0]);
              } else {
                r(null);
              }
            });
            p.on('error', () => r(null));
          });

          if (streamUrl) {
            return resolve({
              streamUrl,
              source: 'soundcloud',
              mimeType: 'audio/mpeg',
              expiresAt: Date.now() + 6 * 3600 * 1000,
              trackTitle: trackData.title,
            });
          }
        } catch {}
      }
      resolve(null);
    });
    py.on('error', () => resolve(null));
  });
}

/**
 * Step 3: Audius Direct CDN Audio Resolver
 */
export async function resolveAudiusAudio({ trackId, artist, title }) {
  if (trackId && String(trackId).startsWith('audius-')) {
    const cleanId = String(trackId).replace('audius-', '');
    return {
      streamUrl: `https://discoveryprovider.audius.co/v1/tracks/${cleanId}/stream?app_name=vynity`,
      source: 'audius',
      mimeType: 'audio/mpeg',
      expiresAt: Date.now() + 24 * 3600 * 1000,
    };
  }

  if (!artist || !title) return null;
  try {
    const q = `${artist} ${title}`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 2000);
    const res = await fetch(
      `https://discoveryprovider.audius.co/v1/tracks/search?query=${encodeURIComponent(q)}&app_name=vynity`,
      { signal: controller.signal }
    );
    clearTimeout(timeout);
    if (res.ok) {
      const data = await res.json();
      const first = data.data?.[0];
      if (first?.id) {
        return {
          streamUrl: `https://discoveryprovider.audius.co/v1/tracks/${first.id}/stream?app_name=vynity`,
          source: 'audius',
          mimeType: 'audio/mpeg',
          expiresAt: Date.now() + 24 * 3600 * 1000,
        };
      }
    }
  } catch {}
  return null;
}


/**
 * Step 5: Audiomack Direct Audio Resolver
 */
export async function resolveAudiomackAudio({ artist, title }) {
  if (!artist && !title) return null;
  const { cmd, prefixArgs } = getYtDlpCommand();
  const cleanArtist = (artist || '').toLowerCase().replace(/[^a-z0-9]/g, '-');
  const cleanTitle = (title || '').toLowerCase().replace(/[^a-z0-9]/g, '-');
  const candidateUrl = `https://audiomack.com/${cleanArtist}/song/${cleanTitle}`;

  return new Promise((resolve) => {
    const py = spawn(cmd, [...prefixArgs, '-g', candidateUrl], { env: getEnvWithDeno() });
    let stdout = '';
    py.stdout.on('data', (d) => { stdout += d.toString(); });
    py.on('close', (code) => {
      const urls = stdout.split('\n').map((s) => s.trim()).filter((s) => s.startsWith('http'));
      if (code === 0 && urls.length > 0) {
        resolve({
          streamUrl: urls[0],
          source: 'audiomack',
          mimeType: 'audio/mpeg',
          expiresAt: Date.now() + 6 * 3600 * 1000,
        });
      } else {
        resolve(null);
      }
    });
    py.on('error', () => resolve(null));
  });
}

/**
 * Authoritative verified track ID mapping
 */
export function scoreYtCandidate(v, requestedArtist, requestedTitle, targetDuration) {
  const title = (v.title || '').toLowerCase();
  const author = (v.author || v.uploader || v.channel || '').toLowerCase();
  const reqTitle = (requestedTitle || '').toLowerCase().trim();
  const reqArtist = (requestedArtist || '').toLowerCase().trim();
  const dur = v.duration || 0;

  // Clean title words (ignore punctuation, brackets, feat tags)
  const cleanReqTitle = reqTitle
    .replace(/\s*[\(\[](?:feat|ft|with|prod|explicit|remastered|deluxe|version|single|bonus).*?[\)\]]/gi, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const reqWords = cleanReqTitle.split(/\s+/).filter((w) => w.length >= 2);

  const cleanCandTitle = title
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // 1. Strict Requirement: MUST contain all core words of requested song title!
  // E.g. "Falling Down" requires both "falling" and "down".
  if (reqWords.length > 0) {
    const missingWords = reqWords.filter((w) => !cleanCandTitle.includes(w));
    if (missingWords.length > 0) {
      return -999999; // Disqualified: Not the requested song!
    }
  }

  let score = 500;

  // 2. Reject non-song media (behind the scenes, footnotes, interviews, reactions, reviews)
  if (/\b(making of|behind the scenes|footnote|footnotes|interview|reaction|podcast|review|how to|tutorial|trailer|teaser)\b/i.test(title)) {
    return -999999;
  }

  // 3. Penalize covers, karaoke, acapella, instrumentals unless requested
  if (!/\b(cover|karaoke|instrumental|acapella|tribute)\b/i.test(reqTitle)) {
    if (/\b(cover|karaoke|instrumental|acapella|tribute|remake)\b/i.test(title)) {
      score -= 3000;
    }
  }

  // 4. Penalize slowed, reverb, sped up, nightcore, 8D audio unless requested
  if (!/\b(slowed|reverb|sped up|nightcore|8d|3d)\b/i.test(reqTitle)) {
    if (/\b(slowed|reverb|sped up|speed up|nightcore|chopped|8d|8d audio|3d audio|bass boosted|bassboost)\b/i.test(title)) {
      score -= 3000;
    }
  }

  // 5. Penalize live/concert unless requested
  if (!/\b(live|concert|tour)\b/i.test(reqTitle)) {
    if (/\b(live at|live from|live in|live concert|festival|snl|live performance)\b/i.test(title)) {
      score -= 800;
    }
  }

  // 6. Artist & Official Channel match: boost if author or title mentions artist
  const cleanReqArtist = reqArtist
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const artistWords = cleanReqArtist.split(/\s+/).filter((w) => w.length >= 2);
  const matchesArtist = artistWords.some((w) => author.includes(w) || cleanCandTitle.includes(w));
  if (matchesArtist) {
    score += 500;
  }
  // Massive boost if author is the EXACT official artist or verified topic channel
  if (author === reqArtist || author.includes(reqArtist) || reqArtist.includes(author)) {
    score += 800;
  }
  // Topic channel = YouTube Music official studio master (Highest priority)
  if (author.endsWith('- topic') || author.endsWith('topic')) {
    score += 1500;
  }

  // 7. Official audio / lyrics boost
  if (/\b(official audio|audio)\b/i.test(title)) {
    score += 600;
  } else if (/\b(official lyric video|lyric video|lyrics)\b/i.test(title)) {
    score += 300;
  } else if (!/\b(video|mv)\b/i.test(title)) {
    // Clean audio release title (e.g. 'XXXTENTACION - SAD!')
    score += 400;
  }

  // Penalize music videos because they frequently have long silent intros, dialogue, and narrative skits
  if (/\b(official music video|music video|official video|short film|visualizer)\b/i.test(title)) {
    score -= 800;
  }

  // 8. Duration proximity matching
  if (targetDuration > 10 && dur > 0) {
    const diff = Math.abs(dur - targetDuration);
    if (diff <= 4) {
      score += 800; // Exact duration match!
    } else if (diff <= 12) {
      score += 400;
    } else if (diff <= 25) {
      score += 100;
    } else if (diff > 45) {
      score -= 2500; // Drastically wrong duration (e.g. 6-minute movie video vs 2-minute song)
    }
  } else if (dur > 320 && /\b(video|mv)\b/i.test(title)) {
    score -= 800;
  }

  return score;
}

/**
 * 100% Dynamic YouTube Search & Resolution Engine (Zero hardcoding)
 */
export async function resolveYouTubeSearch({ q, artist, title, duration = 0 }) {
  const query = q || `${artist || ''} ${title || ''} official audio`.trim();
  if (!query) return null;

  const artistParam = (artist || '').trim();
  const titleParam = (title || '').trim();
  const durationParam = typeof duration === 'number' ? duration : parseFloat(duration || '0');

  const verifyKey = (artistParam && titleParam)
    ? `${artistParam.toLowerCase()}:::${titleParam.toLowerCase()}`
    : query.toLowerCase().trim();

  // 1. Check SQLite permanent cache (<1ms)
  const dbCached = getCachedTrackSource(verifyKey);
  if (dbCached && dbCached.videoId) {
    return {
      videoId: dbCached.videoId,
      allIds: dbCached.allIds && dbCached.allIds.length > 0 ? dbCached.allIds : [dbCached.videoId],
    };
  }

  // 2. Structured dynamic search via yt-dlp flat-playlist (fast, structured JSON, highly accurate)
  try {
    const { cmd, prefixArgs } = getYtDlpCommand();
    const searchQuery = `${artistParam} ${titleParam} audio`.trim() || query;
    const candidates = await new Promise((resolve) => {
      const py = spawn(cmd, [...prefixArgs, '--dump-json', '--flat-playlist', `ytsearch5:${searchQuery}`], {
        env: getEnvWithDeno(),
      });
      let out = '';
      py.stdout.on('data', (d) => { out += d.toString(); });
      py.on('close', (code) => {
        if (code !== 0 || !out.trim()) return resolve([]);
        const list = [];
        const lines = out.split('\n').filter(Boolean);
        for (const line of lines) {
          try {
            const item = JSON.parse(line);
            if (!item.id || !/^[a-zA-Z0-9_-]{11}$/.test(item.id)) continue;
            const cand = {
              videoId: item.id,
              title: item.title || '',
              author: item.uploader || item.channel || '',
              duration: typeof item.duration === 'number' ? item.duration : 0,
            };
            cand.score = scoreYtCandidate(cand, artistParam, titleParam, durationParam);
            if (cand.score > 0) {
              list.push(cand);
            }
          } catch {}
        }
        resolve(list);
      });
      py.on('error', () => resolve([]));
    });

    if (candidates.length > 0) {
      candidates.sort((a, b) => b.score - a.score);
      const bestId = candidates[0].videoId;
      const allIds = candidates.map((c) => c.videoId);
      saveCachedTrackSource(verifyKey, bestId, allIds, null, durationParam);
      return { videoId: bestId, allIds };
    }
  } catch {}

  // 3. Fallback: Web search scraping with strict scoring
  try {
    const ytUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);

    const ytRes = await fetch(ytUrl, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (ytRes.ok) {
      const text = await ytRes.text();
      const jsonMatch = text.match(/ytInitialData\s*=\s*({.+?});<\/script>/);
      if (jsonMatch) {
        const data = JSON.parse(jsonMatch[1]);
        const contents =
          data.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents?.[0]
            ?.itemSectionRenderer?.contents || [];

        const candidates = [];
        for (const item of contents) {
          const v = item.videoRenderer;
          if (!v || !v.videoId || !/^[a-zA-Z0-9_-]{11}$/.test(v.videoId)) continue;

          const vTitle = v.title?.runs?.[0]?.text || '';
          const vAuthor = v.ownerText?.runs?.[0]?.text || '';
          const simpleDur = v.lengthText?.simpleText || '';
          let sec = 0;
          const parts = simpleDur.split(':').map((p) => parseInt(p, 10));
          if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
            sec = parts[0] * 60 + parts[1];
          } else if (parts.length === 3 && !isNaN(parts[0]) && !isNaN(parts[1]) && !isNaN(parts[2])) {
            sec = parts[0] * 3600 + parts[1] * 60 + parts[2];
          }

          const candidate = {
            videoId: v.videoId,
            title: vTitle,
            author: vAuthor,
            duration: sec,
          };
          candidate.score = scoreYtCandidate(candidate, artistParam, titleParam, durationParam);
          if (candidate.score > 0) {
            candidates.push(candidate);
          }
        }

        if (candidates.length > 0) {
          candidates.sort((a, b) => b.score - a.score);
          const bestId = candidates[0].videoId;
          const allIds = candidates.map((c) => c.videoId);
          saveCachedTrackSource(verifyKey, bestId, allIds, null, durationParam);
          return { videoId: bestId, allIds };
        }
      }
    }
  } catch {}

  return null;
}

/**
 * Prioritized Multi-Source Direct CDN Resolver:
 * Resolves direct CDN audio URLs (Google Video, SoundCloud, Audius, Audiomack)
 * and returns a prioritized list of stream objects.
 */
export async function resolveMultiSourceDirectStreams({
  trackId,
  videoId,
  scUrl,
  artist,
  title,
  duration = 0,
  previewUrl,
}) {
  const streams = [];

  const isSoundCloud = Boolean(scUrl || (videoId && videoId.startsWith('sc-')) || (trackId && String(trackId).startsWith('sc-')));
  const isAudius = Boolean(trackId && String(trackId).startsWith('audius-'));
  const isAudiomack = Boolean(trackId && String(trackId).startsWith('audiomack-'));

  // 1. If explicit origin hint is given, try that first
  if (isAudius) {
    const audiusRes = await resolveAudiusAudio({ trackId, artist, title });
    if (audiusRes?.streamUrl) streams.push(audiusRes);
  } else if (isSoundCloud) {
    const scRes = await resolveSoundCloudAudio({ scUrl, videoId, artist, title });
    if (scRes?.streamUrl) streams.push(scRes);
  } else if (isAudiomack) {
    const amRes = await resolveAudiomackAudio({ artist, title });
    if (amRes?.streamUrl) streams.push(amRes);
  }

  // If explicit hint yielded a stream, return immediately
  if (streams.length > 0) {
    return finalizeStreamResult(streams, videoId, allCandidateIds);
  }

  // 2. Resolve YouTube Audio (Primary for standard full songs)
  let cleanVid = videoId;
  let allCandidateIds = [];
  if (!cleanVid && (artist || title)) {
    const lookupKey = `${(artist || '').toLowerCase().trim()}:::${(title || '').toLowerCase().trim()}`;
    const cachedSource = getCachedTrackSource(lookupKey);
    if (cachedSource?.videoId) {
      cleanVid = cachedSource.videoId;
      allCandidateIds = cachedSource.allIds || [];
    } else {
      // Instant server-side search resolution for tracks missing videoId
      const searchRes = await resolveYouTubeSearch({ artist, title, duration });
      if (searchRes?.videoId) {
        cleanVid = searchRes.videoId;
        allCandidateIds = searchRes.allIds || [];
      }
    }
  }

  if (cleanVid && !cleanVid.startsWith('sc-')) {
    try {
      const ytRes = await resolveYouTubeAudio(cleanVid);
      if (ytRes?.streamUrl && !streams.some((s) => s.url === ytRes.streamUrl)) {
        streams.push(ytRes);
      }
    } catch {}
  }

  // FAST PATH: Return immediately once primary YouTube audio is resolved!
  // Do NOT wait 3-5 seconds for secondary SoundCloud / Audius checks.
  if (streams.length > 0) {
    return finalizeStreamResult(streams, cleanVid, allCandidateIds);
  }

  // 3. Fallback: SoundCloud (only if streams is still empty)
  if (!streams.some((s) => s.source === 'soundcloud')) {
    try {
      const scRes = await resolveSoundCloudAudio({ scUrl, videoId: cleanVid, artist, title });
      if (scRes?.streamUrl && !streams.some((s) => s.url === scRes.streamUrl)) {
        streams.push(scRes);
      }
    } catch {}
  }

  if (streams.length > 0) {
    return finalizeStreamResult(streams, cleanVid, allCandidateIds);
  }

  // 4. Fallback: Audius (only if streams is still empty)
  if (!streams.some((s) => s.source === 'audius') && (artist || title)) {
    try {
      const audiusRes = await resolveAudiusAudio({ trackId, artist, title });
      if (audiusRes?.streamUrl && !streams.some((s) => s.url === audiusRes.streamUrl)) {
        streams.push(audiusRes);
      }
    } catch {}
  }

  if (streams.length === 0) return null;

  return finalizeStreamResult(streams, cleanVid, allCandidateIds);
}

function finalizeStreamResult(streams, videoId, allCandidateIds) {
  for (const s of streams) {
    if (!s.url) s.url = s.streamUrl;
    if (!s.streamUrl) s.streamUrl = s.url;
  }

  const primaryStreamUrl = streams[0].url || streams[0].streamUrl;
  let minExpires = Date.now() + 4 * 3600 * 1000;
  for (const s of streams) {
    if (s.expiresAt && s.expiresAt < minExpires) {
      minExpires = s.expiresAt;
    }
  }

  return {
    streams,
    primaryStreamUrl,
    expiresAt: minExpires,
    source: streams[0].source,
    videoId: videoId || null,
    allIds: allCandidateIds || [],
  };
}

// Backward-compatibility alias
export const resolveWaterfallStream = resolveMultiSourceDirectStreams;

/**
 * Handle /api/stream/:trackId and /api/stream-audio
 * 1. Checks SQLite (vynity.db) resolved_track_sources (<1ms, 0 CPU).
 * 2. On miss, resolves direct CDN URLs and caches them in SQLite.
 * 3. Returns JSON array of fallback stream URLs (if wantsJson)
 *    OR 302 redirects to primary CDN URL (Zero Node bandwidth proxying).
 */
export async function handleStreamAudio(req, res) {
  try {
    const url = new URL(req.url, 'http://localhost');
    const pathParts = url.pathname.split('/').filter(Boolean);

    let trackId = '';
    if ((pathParts[1] === 'stream' || pathParts[1] === 'stream-urls') && pathParts[2]) {
      trackId = decodeURIComponent(pathParts[2]);
    }
    if (!trackId) {
      trackId = (url.searchParams.get('trackId') || url.searchParams.get('id') || '').trim();
    }

    let videoId = (url.searchParams.get('videoId') || '').trim();
    const scUrl = (url.searchParams.get('scUrl') || '').trim();
    const artist = (url.searchParams.get('artist') || '').trim();
    const title = (url.searchParams.get('title') || '').trim();
    const duration = parseFloat(url.searchParams.get('duration') || '0');
    const previewUrl = (url.searchParams.get('preview') || url.searchParams.get('previewUrl') || '').trim();
    const format = (url.searchParams.get('format') || '').trim().toLowerCase();
    const wantsJson =
      format === 'json' ||
      (req.headers.accept && req.headers.accept.includes('application/json')) ||
      url.pathname.includes('stream-urls');

    // Build lookup keys
    const lookupKeys = [];
    if (trackId) lookupKeys.push(trackId.toLowerCase().trim());
    if (artist && title) lookupKeys.push(`${artist.toLowerCase().trim()}:::${title.toLowerCase().trim()}`);
    if (videoId) lookupKeys.push(videoId.trim());
    if (scUrl) lookupKeys.push(scUrl.trim());

    // ── Tier 1: Check SQLite Cache (<1ms, zero CPU, zero network) ──
    for (const key of lookupKeys) {
      const cached = getCachedResolvedStream(key);
      if (cached && cached.streams && cached.streams.length > 0) {
        cacheStats.hits++;
        const primaryUrl = cached.primaryStreamUrl || cached.streams[0].url || cached.streams[0].streamUrl;

        if (wantsJson) {
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json');
          res.setHeader('Access-Control-Allow-Origin', '*');
          res.setHeader('X-Vynity-Cache', 'HIT');
          return res.end(
            JSON.stringify({
              success: true,
              cached: true,
              streamUrl: primaryUrl,
              streams: cached.streams,
              expiresAt: cached.expiresAt,
              source: cached.source || cached.streams[0].source,
              videoId: cached.videoId || videoId || null,
              allIds: cached.allIds || [],
            })
          );
        } else {
          // 302 Redirect directly to Google/SoundCloud/Audius CDN (0 Node bandwidth)
          res.statusCode = 302;
          res.setHeader('Location', primaryUrl);
          res.setHeader('Access-Control-Allow-Origin', '*');
          res.setHeader('X-Vynity-Cache', 'HIT');
          return res.end();
        }
      }
    }

    // ── Tier 2: Cache Miss -> Resolve direct CDN URLs ──
    cacheStats.misses++;
    const resolved = await resolveMultiSourceDirectStreams({
      trackId,
      videoId,
      scUrl,
      artist,
      title,
      duration,
      previewUrl,
    });

    if (!resolved || !resolved.streams || resolved.streams.length === 0) {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Access-Control-Allow-Origin', '*');
      return res.end(
        JSON.stringify({
          error: 'Could not resolve direct CDN stream from any backend',
          videoId: videoId || null,
        })
      );
    }

    // ── Tier 3: Cache in SQLite for instant <1ms future plays ──
    for (const key of lookupKeys) {
      saveCachedResolvedStream(key, {
        videoId: resolved.videoId || videoId,
        allIds: resolved.allIds || [],
        scUrl: scUrl || null,
        duration: 0,
        streams: resolved.streams,
        primaryStreamUrl: resolved.primaryStreamUrl,
        expiresAt: resolved.expiresAt,
        source: resolved.source,
      });
    }

    const primaryUrl = resolved.primaryStreamUrl || resolved.streams[0].url;

    if (wantsJson) {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('X-Vynity-Cache', 'MISS');
      return res.end(
        JSON.stringify({
          success: true,
          cached: false,
          streamUrl: primaryUrl,
          streams: resolved.streams,
          expiresAt: resolved.expiresAt,
          source: resolved.source,
          videoId: resolved.videoId || videoId || null,
          allIds: resolved.allIds || [],
        })
      );
    } else {
      // 302 Redirect directly to CDN URL (0 Node bandwidth)
      res.statusCode = 302;
      res.setHeader('Location', primaryUrl);
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('X-Vynity-Cache', 'MISS');
      return res.end();
    }
  } catch (err) {
    console.warn('[AudioEngine] handleStreamAudio error:', err.message);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.end(JSON.stringify({ error: err.message }));
    }
  }
}

/**
 * Handle /api/download-track
 * 302 redirects directly to CDN URL for zero-bandwidth server downloads
 */
export async function handleDownloadTrack(req, res) {
  try {
    const url = new URL(req.url, 'http://localhost');
    const pathParts = url.pathname.split('/').filter(Boolean);

    let trackId = '';
    if (pathParts[1] === 'download-track' && pathParts[2]) {
      trackId = decodeURIComponent(pathParts[2]);
    }
    if (!trackId) trackId = (url.searchParams.get('trackId') || url.searchParams.get('id') || '').trim();

    const videoId = (url.searchParams.get('videoId') || '').trim();
    const scUrl = (url.searchParams.get('scUrl') || '').trim();
    const artist = (url.searchParams.get('artist') || '').trim();
    const title = (url.searchParams.get('title') || '').trim();
    const previewUrl = (url.searchParams.get('preview') || '').trim();

    const lookupKey = trackId || (artist && title ? `${artist}:::${title}` : videoId);
    let cached = getCachedResolvedStream(lookupKey);
    let primaryUrl = cached?.primaryStreamUrl || cached?.streams?.[0]?.url;

    if (!primaryUrl) {
      const resolved = await resolveMultiSourceDirectStreams({
        trackId,
        videoId,
        scUrl,
        artist,
        title,
        previewUrl,
      });
      primaryUrl = resolved?.primaryStreamUrl || resolved?.streams?.[0]?.url;
    }

    if (!primaryUrl) {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'application/json');
      return res.end(JSON.stringify({ error: 'Could not resolve track for download' }));
    }

    // 302 Redirect directly to CDN URL (0 bandwidth on Node)
    res.statusCode = 302;
    res.setHeader('Location', primaryUrl);
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.end();
  } catch (err) {
    if (!res.headersSent) {
      res.statusCode = 500;
      res.end(JSON.stringify({ error: err.message }));
    }
  }
}

/**
 * Direct CDN Cache Stats (Zero Disk Space)
 */
export function getCacheStats() {
  let count = 0;
  try {
    const row = db.prepare('SELECT COUNT(*) as c FROM resolved_track_sources').get();
    count = row?.c || 0;
  } catch {}

  const total = cacheStats.hits + cacheStats.misses;
  const hitRate = total > 0 ? (cacheStats.hits / total) * 100 : 100;

  return {
    cachedTracks: count,
    totalSizeBytes: 0,
    totalSizeFormatted: '0 MB (Direct CDN Zero-Disk)',
    maxSizeBytes: 0,
    usagePercent: '0.00',
    hits: cacheStats.hits,
    misses: cacheStats.misses,
    hitRatePercent: hitRate.toFixed(2),
    mode: 'Direct CDN Ultra-Low Latency',
  };
}
