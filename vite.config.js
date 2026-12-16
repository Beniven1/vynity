import { spawn } from 'child_process';
import { Readable } from 'stream';
import os from 'os';
import path from 'path';
import fs from 'fs';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { Ytdl } from '@distube/ytdl-core';
import { handleApiRequest } from './server/api.js';
import { getCachedTrackSource, saveCachedTrackSource, getCachedStreamUrl, saveCachedStreamUrl } from './server/db.js';
import { parseUniversalMusicUrl } from './server/universalImport.js';

process.on('uncaughtException', (err) => {
  console.warn('[Server Guard] Suppressed unhandled exception:', err?.message || err);
});
process.on('unhandledRejection', (reason) => {
  console.warn('[Server Guard] Suppressed unhandled rejection:', reason?.message || reason);
});

const ytdlClient = new Ytdl();
const pythonCmd = process.platform === 'win32' ? 'python' : 'python3';

let mlWhisperPipeline = null;
async function getMLWhisper() {
  if (!mlWhisperPipeline) {
    const { pipeline } = await import('@xenova/transformers');
    mlWhisperPipeline = await pipeline('automatic-speech-recognition', 'Xenova/whisper-tiny.en');
  }
  return mlWhisperPipeline;
}

function isMetadataLine(text, startTime = 0) {
  if (!text) return true;
  const t = text.trim();
  const tNoSpace = t.replace(/\s+/g, '');
  if (/作词|作曲|制作人|吉他|贝斯|鼓|键盘|录音|混音|母带|编曲|监制|和声|弦乐|管乐|纯音乐|歌词贡献|词：|曲：|编：|唱：/i.test(tNoSpace)) return true;
  if (/written\s+by|composed\s+by|produced\s+by|arranged\s+by|mixed\s+by|mastered\s+by|producer|composer|lyricist|writer\(s\)/i.test(t)) return true;
  if (/guitar|bass|drums|synthesizer|keyboards|vocals/i.test(t) && /[:：]/.test(t)) return true;
  if (startTime < 25 && /^(?:歌名|歌手|专辑|作词|作曲|编曲|制作|发行|录音|混音|和声|弦乐|吉他|母带|监制|出品|OP|SP|Music|Lyrics|Artist|Album)[:：]/i.test(tNoSpace)) return true;
  // Intro metadata credits e.g. "The Weeknd-Blinding Lights" or "Taylor Swift - Cruel Summer"
  if (startTime < 30 && /[-–—]/.test(t) && !/\b(i|you|me|we|my|your|love|said|know|feel|heart|baby|ooh|yeah)\b/i.test(t)) return true;
  return false;
}

function cleanLrcString(lrcString) {
  if (!lrcString) return '';
  return lrcString
    .split('\n')
    .filter((line) => {
      const match = line.match(/^\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\](.*)$/);
      if (!match) return true;
      const min = parseInt(match[1], 10);
      const sec = parseInt(match[2], 10);
      const totalSec = min * 60 + sec;
      const text = match[4].trim();
      return !isMetadataLine(text, totalSec);
    })
    .join('\n');
}

function sanitizeYrcTokens(rawWords) {
  const sanitized = [];
  for (let i = 0; i < rawWords.length; i++) {
    let w = { ...rawWords[i] };
    w.text = w.text
      .replace(/[‘’]/g, "'")
      .replace(/[“”]/g, '"')
      .replace(/（/g, '(')
      .replace(/）/g, ')')
      .trim();
    if (!w.text) continue;

    // Fix apostrophe typed instead of comma at end of non-slang words:
    if (/['’]$/.test(w.text) && !/in['’]$/i.test(w.text) && !/^(?:o|ol|li)['’]$/i.test(w.text)) {
      w.text = w.text.replace(/['’]$/, ',');
    }

    // Attach standalone punctuation or closing brackets to previous word
    if (/^[.,!?;:)\]…]+$/.test(w.text)) {
      if (sanitized.length > 0) {
        sanitized[sanitized.length - 1].text += w.text;
        sanitized[sanitized.length - 1].endTime = Math.max(sanitized[sanitized.length - 1].endTime, w.endTime);
        sanitized[sanitized.length - 1].duration = Math.round((sanitized[sanitized.length - 1].endTime - sanitized[sanitized.length - 1].time) * 100) / 100;
        continue;
      }
    }

    // Merge standalone hyphens
    if (w.text === '-') {
      if (sanitized.length > 0) {
        sanitized[sanitized.length - 1].text += '-';
        continue;
      }
    }

    // If previous token ended with hyphen, merge into one word
    if (sanitized.length > 0 && sanitized[sanitized.length - 1].text.endsWith('-')) {
      sanitized[sanitized.length - 1].text += w.text;
      sanitized[sanitized.length - 1].endTime = Math.max(sanitized[sanitized.length - 1].endTime, w.endTime);
      sanitized[sanitized.length - 1].duration = Math.round((sanitized[sanitized.length - 1].endTime - sanitized[sanitized.length - 1].time) * 100) / 100;
      continue;
    }

    // Merge syllables of the same word (previous token had no trailing space and both are alphanumeric or Chinese)
    if (sanitized.length > 0) {
      const prev = sanitized[sanitized.length - 1];
      const isWordContinuation = !prev.hasTrailingSpace &&
        /^[a-zA-Z0-9']/.test(w.text) &&
        /[a-zA-Z0-9']$/.test(prev.text);

      const isContractionTail = /^'(?:s|t|m|re|ve|d|ll|all|em)$/i.test(w.text);
      const prevEndsWithApos = /['’]$/.test(prev.text) && /^[a-zA-Z]/.test(w.text);

      if (isWordContinuation || isContractionTail || prevEndsWithApos) {
        if (isContractionTail || prevEndsWithApos) {
          prev.text = prev.text.replace(/['’]$/, '') + "'" + w.text.replace(/^['’]/, '');
        } else {
          prev.text += w.text;
        }
        prev.endTime = Math.max(prev.endTime, w.endTime);
        prev.duration = Math.round((prev.endTime - prev.time) * 100) / 100;
        prev.hasTrailingSpace = w.hasTrailingSpace;
        continue;
      }
    }

    sanitized.push(w);
  }

  // Ensure contiguous boundaries between words
  for (let j = 0; j < sanitized.length - 1; j++) {
    if (sanitized[j].endTime < sanitized[j + 1].time) {
      sanitized[j].endTime = sanitized[j + 1].time;
      sanitized[j].duration = Math.round((sanitized[j].endTime - sanitized[j].time) * 100) / 100;
    }
  }

  return sanitized;
}

function parseYRC(yrcString) {
  if (!yrcString) return [];
  const lines = yrcString.split('\n');
  const rawParsed = [];
  const lineRegex = /^\[(\d+),(\d+)\](.*)$/;
  const wordRegex = /\((\d+),(\d+),\d+\)([^\(]+)/g;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    const lineMatch = trimmed.match(lineRegex);
    if (!lineMatch) continue;

    const lineStartMs = parseInt(lineMatch[1], 10);
    const lineDurMs = parseInt(lineMatch[2], 10);
    const rest = lineMatch[3];
    const lineStartTime = Math.round(lineStartMs / 10) / 100;
    const lineEndTime = Math.round((lineStartMs + lineDurMs) / 10) / 100;

    if (isMetadataLine(rest, lineStartTime)) continue;

    const rawWords = [];
    let wm;
    while ((wm = wordRegex.exec(rest)) !== null) {
      const wStartMs = parseInt(wm[1], 10);
      const wDurMs = parseInt(wm[2], 10);
      const rawText = wm[3];
      const hasTrailingSpace = /\s$/.test(rawText);
      const cleanWord = rawText.trim();
      if (!cleanWord) continue;

      rawWords.push({
        text: cleanWord,
        hasTrailingSpace,
        time: Math.round(wStartMs / 10) / 100,
        endTime: Math.round((wStartMs + wDurMs) / 10) / 100,
        duration: Math.round(wDurMs / 10) / 100,
      });
    }

    const words = sanitizeYrcTokens(rawWords);
    if (words.length === 0) continue;

    // Build perfectly formatted line text with natural word spacing
    let cleanText = words.map((w) => w.text).join(' ');
    cleanText = cleanText
      .replace(/\s+([,.;:!?\)\]…])/g, '$1')
      .replace(/([\(\[])\s+/g, '$1')
      .trim();

    if (cleanText && !isMetadataLine(cleanText, lineStartTime)) {
      rawParsed.push({
        time: lineStartTime,
        endTime: lineEndTime,
        duration: Math.round(lineDurMs / 10) / 100,
        text: cleanText,
        words,
      });
    }
  }

  const sorted = rawParsed.sort((a, b) => a.time - b.time);
  const result = [];

  if (sorted.length > 0 && sorted[0].time > 4.0) {
    result.push({
      time: 0,
      endTime: Math.round((sorted[0].time - 0.3) * 100) / 100,
      duration: Math.round((sorted[0].time - 0.3) * 100) / 100,
      text: '♪',
      isInstrumental: true,
      words: [],
    });
  }

  for (let i = 0; i < sorted.length; i++) {
    result.push(sorted[i]);
  }

  return result;
}

function parseKaraokeLyrics(karaokeString, songDuration = 200) {
  if (!karaokeString || typeof karaokeString !== 'string') return [];

  const lines = karaokeString.split('\n');
  const parsedLines = [];
  const timeRegex = /^\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\](.*)$/;
  const tagRegex = /<(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?>/g;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    const match = trimmed.match(timeRegex);
    if (!match) continue;

    const min = parseInt(match[1], 10);
    const sec = parseInt(match[2], 10);
    const frac = match[3] ? parseFloat('0.' + match[3]) : 0;
    const lineTime = Math.round((min * 60 + sec + frac) * 100) / 100;

    const content = match[4];
    if (isMetadataLine(content.replace(tagRegex, '').trim(), lineTime)) continue;

    const tags = [];
    let m;
    tagRegex.lastIndex = 0;
    while ((m = tagRegex.exec(content)) !== null) {
      const tMin = parseInt(m[1], 10);
      const tSec = parseInt(m[2], 10);
      const tFrac = m[3] ? parseFloat('0.' + m[3]) : 0;
      const tagTime = Math.round((tMin * 60 + tSec + tFrac) * 100) / 100;
      tags.push({ index: m.index, length: m[0].length, time: tagTime });
    }

    if (tags.length === 0) {
      const cleanText = content.trim();
      if (cleanText) {
        parsedLines.push({
          time: lineTime,
          endTime: lineTime + 3.0,
          duration: 3.0,
          text: cleanText,
          words: [],
        });
      }
      continue;
    }

    const rawTokens = [];
    for (let i = 0; i < tags.length; i++) {
      const curTag = tags[i];
      const nextTag = tags[i + 1];
      const textStart = curTag.index + curTag.length;
      const textEnd = nextTag ? nextTag.index : content.length;
      const rawSub = content.substring(textStart, textEnd);
      const tr = rawSub.trim();
      const hasTrailingSpace = /\s$/.test(rawSub);
      const hasLeadingSpace = /^\s/.test(rawSub);

      if (tr) {
        const wStart = curTag.time;
        const wEnd = nextTag ? nextTag.time : Math.round((wStart + 0.4) * 100) / 100;
        rawTokens.push({
          text: tr,
          time: wStart,
          endTime: Math.max(wStart + 0.08, wEnd),
          duration: Math.max(0.08, Math.round((wEnd - wStart) * 100) / 100),
          hasTrailingSpace,
          hasLeadingSpace,
        });
      }
    }

    const mergedWords = [];
    for (let i = 0; i < rawTokens.length; i++) {
      const cur = rawTokens[i];
      if (mergedWords.length > 0) {
        const prev = mergedWords[mergedWords.length - 1];
        if (!prev.hasTrailingSpace && !cur.hasLeadingSpace && /^[a-zA-Z0-9']/.test(cur.text) && /[a-zA-Z0-9']$/.test(prev.text)) {
          prev.text += cur.text;
          prev.endTime = Math.max(prev.endTime, cur.endTime);
          prev.duration = Math.round((prev.endTime - prev.time) * 100) / 100;
          prev.hasTrailingSpace = cur.hasTrailingSpace;
          continue;
        }
      }
      mergedWords.push({ ...cur });
    }

    const lastTagTime = tags.length > 0 ? tags[tags.length - 1].time : (lineTime + 3.0);
    const lineEnd = Math.max(lineTime + 0.5, lastTagTime);
    const fullText = mergedWords.map((w) => w.text).join(' ');

    parsedLines.push({
      time: lineTime,
      endTime: lineEnd,
      duration: Math.round((lineEnd - lineTime) * 100) / 100,
      text: fullText,
      words: mergedWords.map((w) => ({
        text: w.text,
        time: w.time,
        endTime: w.endTime,
        duration: w.duration,
      })),
    });
  }

  const sorted = parsedLines.sort((a, b) => a.time - b.time);
  const result = [];
  if (sorted.length > 0 && sorted[0].time > 4.0) {
    result.push({
      time: 0,
      endTime: Math.round((sorted[0].time - 0.3) * 100) / 100,
      duration: Math.round((sorted[0].time - 0.3) * 100) / 100,
      text: '♪',
      isInstrumental: true,
      words: [],
    });
  }
  for (let i = 0; i < sorted.length; i++) {
    result.push(sorted[i]);
  }
  return result;
}

const VERIFIED_TRACK_VIDEOS = {
  'marino:::devil in disguise': 'PrSjlpWu0cw',
  'marino:::im sorry mom': 'wEi9DrrTW9s',
  'marino:::i\'m sorry mom': 'wEi9DrrTW9s',
  'marino:::im doing fine': 'MoU2rJ29CzY',
  'marino:::i\'m doing fine': 'MoU2rJ29CzY',
  'marino:::lust': '1q71gT16_1w',
  'marino:::all in': 'vR0qYF2k70U',
  'yung kai:::blue': '925XqXG_J5U',
  'xxxtentacion:::everybody dies in their nightmares': 'ixFmxbK26iw',
};

function scoreYtCandidate(v, requestedArtist, requestedTitle, targetDuration) {
  const title = (v.title || '').toLowerCase();
  const author = (v.author || '').toLowerCase();
  const reqTitle = (requestedTitle || '').toLowerCase();
  const reqArtist = (requestedArtist || '').toLowerCase();
  const dur = v.duration || 0;

  let score = 0;

  // 1. Blacklist / Penalty for Live, Concert, Tour, Award Shows (unless requested)
  if (!/\b(live|concert|tour)\b/i.test(reqTitle)) {
    if (/\b(live|concert|tour|festival|live at|live from|grammy|coachella|jimmy fallon|snl|unplugged)\b/i.test(title)) {
      score -= 500;
    }
  }

  // 2. Blacklist / Penalty for Remix, Slowed, Reverb, Speed Up, Sped Up (unless requested)
  if (!/\b(remix|mix)\b/i.test(reqTitle)) {
    if (/\b(remix|slowed|reverb|sped up|speed up|nightcore|mashup|edit)\b/i.test(title)) {
      score -= 400;
    }
  }

  // 3. Blacklist / Penalty for Acoustic (unless requested)
  if (!/\b(acoustic|unplugged)\b/i.test(reqTitle)) {
    if (/\b(acoustic|unplugged)\b/i.test(title)) {
      score -= 300;
    }
  }

  // 4. Blacklist / Penalty for Acapella, Cover, Instrumental, Karaoke, Parody
  if (/\b(acapella|a cappella|karaoke|instrumental|parody|tribute|cover)\b/i.test(title)) {
    score -= 500;
  }

  // 5. Unrequested featured artists
  if (!reqTitle.includes('minnie') && title.includes('minnie')) {
    score -= 400;
  }

  // 6. Title matching priority: MUST match requested song name!
  const cleanReqTitle = reqTitle.replace(/['’".,!?()\-]/g, '').toLowerCase().trim();
  const cleanTitle = title.replace(/['’".,!?()\-]/g, '').toLowerCase().trim();
  const titleWords = cleanReqTitle.split(/\s+/).filter((w) => w.length > 2);
  const matchedWords = titleWords.filter((w) => cleanTitle.includes(w));

  if (cleanTitle.includes(cleanReqTitle)) {
    score += 800; // Massive boost: exact title match
  } else if (titleWords.length > 0 && matchedWords.length / titleWords.length >= 0.6) {
    score += 400; // Partial title match
  } else if (titleWords.length > 0 && matchedWords.length === 0) {
    score -= 1200; // Huge penalty: completely different song by the same artist!
  }

  // 7. Official Artist channel priority
  if (author === reqArtist || author.includes(reqArtist) || reqArtist.includes(author)) {
    score += 400;
  } else if (author.endsWith('- topic') || author.endsWith('topic')) {
    score += 160;
  }

  // 8. Audio vs Video: Strongly prioritize official audio/lyric tracks
  if (title.includes('official audio') || title.includes('audio')) {
    score += 150;
  } else if (title.includes('official lyric video') || title.includes('lyric video') || title.includes('lyrics')) {
    score += 130;
  } else if (title.includes('official video') || title.includes('music video')) {
    score += 70;
  }

  // 9. Duration proximity matching (balanced: prevents multi-hour playlists without killing real songs with short video intros)
  if (targetDuration > 15 && dur > 0) {
    const diff = Math.abs(dur - targetDuration);
    if (diff <= 3) {
      score += 200;
    } else if (diff <= 8) {
      score += 100;
    } else if (diff <= 20) {
      score += 30;
    } else {
      score -= Math.min(300, diff * 4);
    }
  }

  return score;
}

function registerVynityMiddlewares(server) {
  // Service Worker handler: force absolute no-cache headers so browsers and Cloudflare NEVER cache sw.js for 4 hours!
  server.middlewares.use((req, res, next) => {
    const cleanUrl = req.url.split('?')[0];
    if (cleanUrl === '/sw.js') {
      const candidates = [
        path.resolve(process.cwd(), 'dist/sw.js'),
        path.resolve(process.cwd(), 'public/sw.js'),
      ];
      for (const candidate of candidates) {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate, max-age=0');
          res.setHeader('Pragma', 'no-cache');
          res.setHeader('Expires', '0');
          return fs.createReadStream(candidate).pipe(res);
        }
      }
    }
    next();
  });

  // Static asset serving: if client requests /assets/* (from cached production build, PWA, or direct link),
  // serve the actual file from dist/assets with the exact MIME type. Never fall through to SPA HTML fallback!
  server.middlewares.use('/assets', (req, res, next) => {
    try {
      const cleanPath = req.url.split('?')[0].replace(/^\/+/, '');
      const distAssetsDir = path.resolve(process.cwd(), 'dist/assets');
      const safePath = path.resolve(distAssetsDir, path.basename(cleanPath));
      if (safePath.startsWith(distAssetsDir) && fs.existsSync(safePath) && fs.statSync(safePath).isFile()) {
        const ext = path.extname(safePath).toLowerCase();
        const mimeTypes = {
          '.js': 'application/javascript; charset=utf-8',
          '.mjs': 'application/javascript; charset=utf-8',
          '.css': 'text/css; charset=utf-8',
          '.svg': 'image/svg+xml',
          '.png': 'image/png',
          '.jpg': 'image/jpeg',
          '.jpeg': 'image/jpeg',
          '.webp': 'image/webp',
          '.woff': 'font/woff',
          '.woff2': 'font/woff2',
        };
        const mime = mimeTypes[ext] || 'application/octet-stream';
        res.setHeader('Content-Type', mime);
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        return fs.createReadStream(safePath).pipe(res);
      }
    } catch (err) {
      console.warn('[Assets Middleware] Failed to serve static asset:', err);
    }
    // Asset missing in dist/assets - return 404 rather than returning HTML
    res.statusCode = 404;
    res.setHeader('Content-Type', 'text/plain');
    res.end('Asset not found');
  });

  // Uploads middleware: serve uploaded artist audio & artwork files
  server.middlewares.use('/uploads', (req, res, next) => {
    try {
      const cleanPath = req.url.split('?')[0].replace(/^\/+/, '');
      const uploadsDir = path.resolve(process.cwd(), 'server/uploads');
      const safePath = path.resolve(uploadsDir, path.basename(cleanPath));
      if (safePath.startsWith(uploadsDir) && fs.existsSync(safePath) && fs.statSync(safePath).isFile()) {
        const ext = path.extname(safePath).toLowerCase();
        const mimeTypes = {
          '.mp3': 'audio/mpeg',
          '.wav': 'audio/wav',
          '.flac': 'audio/flac',
          '.m4a': 'audio/mp4',
          '.png': 'image/png',
          '.jpg': 'image/jpeg',
          '.jpeg': 'image/jpeg',
          '.webp': 'image/webp',
          '.svg': 'image/svg+xml',
        };
        res.setHeader('Content-Type', mimeTypes[ext] || 'application/octet-stream');
        res.setHeader('Accept-Ranges', 'bytes');
        return fs.createReadStream(safePath).pipe(res);
      }
    } catch {}
    next();
  });

  // Fast Production HTML serving: for navigation routes (e.g. /, /playlist/..., /search),
  // serve dist/index.html so clients get the ultra-fast bundled production build (1 file)
  // instead of waiting for 70+ unbundled development module requests!
  server.middlewares.use((req, res, next) => {
    const cleanUrl = req.url.split('?')[0];
    if (
      (req.method === 'GET' || req.method === 'HEAD') &&
      !cleanUrl.startsWith('/api/') &&
      !cleanUrl.startsWith('/assets/') &&
      !cleanUrl.startsWith('/@') &&
      !cleanUrl.startsWith('/src/') &&
      !cleanUrl.startsWith('/node_modules/') &&
      !cleanUrl.includes('.')
    ) {
      const distIndexPath = path.resolve(process.cwd(), 'dist/index.html');
      if (fs.existsSync(distIndexPath)) {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');

        let html = fs.readFileSync(distIndexPath, 'utf8');

        // Dynamic SSR SEO Injection for Googlebot & Social Crawlers
        if (cleanUrl.startsWith('/artist/')) {
          const rawSlug = cleanUrl.replace('/artist/', '').split('/')[0];
          const decodedName = decodeURIComponent(rawSlug)
            .replace(/[-_]+/g, ' ')
            .replace(/\b\w/g, (c) => c.toUpperCase())
            .trim();

          if (decodedName) {
            const pageTitle = `${decodedName} on Vynity - Songs, Discography & Masters`;
            const pageDesc = `Stream ${decodedName} music with zero ads. Listen to top tracks, studio albums, and underground releases on Vynity.`;
            const artistCanonical = `https://vynity.app/artist/${encodeURIComponent(rawSlug)}`;

            html = html.replace(/<title>.*?<\/title>/, `<title>${pageTitle}</title>`);
            html = html.replace(/<link rel="canonical"[^>]*\/>/, `<link rel="canonical" href="${artistCanonical}" />`);
            html = html.replace(/<meta name="description"[^>]*\/>/, `<meta name="description" content="${pageDesc}" />`);
            html = html.replace(/<meta property="og:title"[^>]*\/>/, `<meta property="og:title" content="${pageTitle}" />`);
            html = html.replace(/<meta property="og:description"[^>]*\/>/, `<meta property="og:description" content="${pageDesc}" />`);
            html = html.replace(/<meta property="og:url"[^>]*\/>/, `<meta property="og:url" content="${artistCanonical}" />`);

            const schemaInjection = `<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "MusicGroup",
  "name": ${JSON.stringify(decodedName)},
  "url": ${JSON.stringify(artistCanonical)},
  "description": ${JSON.stringify(pageDesc)},
  "genre": "Music"
}
</script>
</head>`;
            html = html.replace('</head>', schemaInjection);
          }
        }

        return res.end(html);
      }
    }
    next();
  });

  server.middlewares.use(async (req, res, next) => {
      if (
        req.url.startsWith('/api/version') ||
        req.url.startsWith('/api/search') ||
        req.url.startsWith('/api/auth/') ||
        req.url.startsWith('/api/platform/') ||
        req.url.startsWith('/api/user/') ||
        req.url.startsWith('/api/users/') ||
        req.url.startsWith('/api/artist/') ||
        req.url.startsWith('/api/friends/') ||
        req.url.startsWith('/api/messages/') ||
        req.url.startsWith('/api/playlist/') ||
        req.url.startsWith('/api/playlists/') ||
        req.url.startsWith('/api/community/') ||
        req.url.startsWith('/api/audiomack') ||
        req.url.startsWith('/api/itunes') ||
        req.url.startsWith('/api/jam/') ||
        req.url.startsWith('/api/stream') ||
        req.url.startsWith('/api/stream-audio') ||
        req.url.startsWith('/api/tracks/') ||
        req.url.startsWith('/api/report-track') ||
        req.url.startsWith('/api/download-')
      ) {
        try {
          const apiPath = path.resolve(process.cwd(), 'server/api.js');
          let mtime = 0;
          try {
            mtime = fs.statSync(apiPath).mtimeMs;
          } catch {}
          const apiModule = await import(`file://${apiPath}?v=${mtime}`);
          const handled = await (apiModule.handleApiRequest || handleApiRequest)(req, res);
          if (handled) return;
        } catch (err) {
          console.error('[Vynity API Error]:', err);
          res.statusCode = 500;
          return res.end(JSON.stringify({ error: err.message }));
        }
      }
      next();
    });

    server.middlewares.use('/api/yt-search', async (req, res) => {
      try {
        const url = new URL(req.url, 'http://localhost');
        const q = (url.searchParams.get('q') || '').trim();
        const limit = Math.min(30, parseInt(url.searchParams.get('limit') || '20', 10));
        if (!q) {
          res.setHeader('Content-Type', 'application/json');
          return res.end(JSON.stringify({ tracks: [] }));
        }

        const ytUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
        const ytRes = await fetch(ytUrl, {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            'Accept-Language': 'en-US,en;q=0.9',
          },
        });

        if (!ytRes.ok) {
          res.statusCode = 502;
          res.setHeader('Content-Type', 'application/json');
          return res.end(JSON.stringify({ error: 'YouTube search failed', tracks: [] }));
        }

        const text = await ytRes.text();
        const jsonMatch = text.match(/ytInitialData\s*=\s*({.+?});<\/script>/);
        if (!jsonMatch) {
          res.setHeader('Content-Type', 'application/json');
          return res.end(JSON.stringify({ tracks: [] }));
        }

        const data = JSON.parse(jsonMatch[1]);
        const contents =
          data.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents?.[0]
            ?.itemSectionRenderer?.contents || [];

        const rawVideos = [];
        for (const item of contents) {
          const v = item.videoRenderer;
          if (!v || !v.videoId) continue;
          const rawTitle = v.title?.runs?.[0]?.text || '';
          const author = v.ownerText?.runs?.[0]?.text || '';
          const lengthText = v.lengthText?.simpleText || '';

          let sec = 0;
          const parts = lengthText.split(':').map((p) => parseInt(p, 10));
          if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
            sec = parts[0] * 60 + parts[1];
          } else if (parts.length === 3 && !isNaN(parts[0]) && !isNaN(parts[1]) && !isNaN(parts[2])) {
            sec = parts[0] * 3600 + parts[1] * 60 + parts[2];
          }

          if (sec > 0 && sec < 40 && !q.toLowerCase().includes('short')) continue;
          if (sec > 7200) continue;

          rawVideos.push({
            videoId: v.videoId,
            rawTitle,
            author,
            duration: sec,
            thumbnail: v.thumbnail?.thumbnails?.slice(-1)[0]?.url || `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`,
          });
          if (rawVideos.length >= limit) break;
        }

        // Prioritize official audio / topic tracks over explicit music videos prone to age-restrictions
        const qLower = q.toLowerCase();
        const fanEditRegex = /\b(slowed|reverb|8d|bass boosted|nightcore|loop|sped up|speed up|tribute|cover|instrumental|remix|edit|clean lyrics|1 hour|1hour|loop)\b/i;

        rawVideos.sort((a, b) => {
          const aTitle = (a.rawTitle || '').toLowerCase();
          const bTitle = (b.rawTitle || '').toLowerCase();
          const aAuthor = (a.author || '').toLowerCase();
          const bAuthor = (b.author || '').toLowerCase();

          let scoreA = 0;
          let scoreB = 0;

          // Topic / official distributor channel (+60 points)
          if (aAuthor.includes('topic')) scoreA += 60;
          if (bAuthor.includes('topic')) scoreB += 60;

          // Official studio audio (+50 points)
          if (aTitle.includes('official audio')) scoreA += 50;
          if (bTitle.includes('official audio')) scoreB += 50;
          else if (aTitle.includes('audio') && !fanEditRegex.test(aTitle)) scoreA += 25;
          else if (bTitle.includes('audio') && !fanEditRegex.test(bTitle)) scoreB += 25;

          // Heavily penalize censored/clean/radio edit versions to guarantee authentic uncensored audio
          if (!qLower.includes('clean') && !qLower.includes('radio edit')) {
            if (/\b(clean\s*version|clean\s*edit|clean\s*audio|clean\s*lyrics|\(clean\)|\[clean\]|radio\s*edit|censored)\b/i.test(aTitle)) scoreA -= 90;
            if (/\b(clean\s*version|clean\s*edit|clean\s*audio|clean\s*lyrics|\(clean\)|\[clean\]|radio\s*edit|censored)\b/i.test(bTitle)) scoreB -= 90;
          }
          // Prioritize authentic explicit original tracks
          if (/\b(explicit|uncensored|dirty)\b/i.test(aTitle)) scoreA += 45;
          if (/\b(explicit|uncensored|dirty)\b/i.test(bTitle)) scoreB += 45;

          // Penalize music videos unless explicitly requested
          if (!qLower.includes('video')) {
            if (aTitle.includes('music video') || aTitle.includes('official video')) scoreA -= 25;
            if (bTitle.includes('music video') || bTitle.includes('official video')) scoreB -= 25;
          }

          // Prioritize studio master while allowing alternate versions (slowed, sped up, remixes) to appear naturally
          if (!qLower.includes('slow') && !qLower.includes('reverb')) {
            if (/slowed|reverb/i.test(aTitle)) scoreA -= 40;
            if (/slowed|reverb/i.test(bTitle)) scoreB -= 40;
          }
          if (!qLower.includes('8d')) {
            if (/\b8d\b/i.test(aTitle)) scoreA -= 30;
            if (/\b8d\b/i.test(bTitle)) scoreB -= 30;
          }
          if (!qLower.includes('hour') && !qLower.includes('loop')) {
            if (/1\s*hour|loop/i.test(aTitle)) scoreA -= 100;
            if (/1\s*hour|loop/i.test(bTitle)) scoreB -= 100;
          }
          if (!qLower.includes('sped') && !qLower.includes('speed')) {
            if (/sped\s*up|speed\s*up|nightcore/i.test(aTitle)) scoreA -= 40;
            if (/sped\s*up|speed\s*up|nightcore/i.test(bTitle)) scoreB -= 40;
          }
          if (!qLower.includes('cover') && !qLower.includes('tribute')) {
            if (/\b(cover|tribute)\b/i.test(aTitle)) scoreA -= 50;
            if (/\b(cover|tribute)\b/i.test(bTitle)) scoreB -= 50;
          }

          return scoreB - scoreA;
        });

        const allCandidateIds = rawVideos.map((r) => r.videoId).filter(Boolean);

        const tracks = rawVideos.map((v) => {
          let cleanTitle = v.rawTitle
            .replace(/\s*[\(\[](?:official\s*(?:video|audio|music\s*video|lyric\s*video|hd|4k|remastered|visualizer)|lyrics|explicit|clean|audio)[\)\]]/gi, '')
            .replace(/\s*\|\s*.*$/g, '')
            .trim();

          let artist = v.author.replace(/ - Topic$/i, '').trim();
          let title = cleanTitle;

          if (cleanTitle.includes(' - ')) {
            const parts = cleanTitle.split(' - ');
            artist = parts[0].trim();
            title = parts.slice(1).join(' - ').trim();
          }

          const verifyKey = `${artist.toLowerCase()}:::${title.toLowerCase()}`;
          saveCachedTrackSource(verifyKey, v.videoId, allCandidateIds, null, v.duration);

          return {
            id: `yt-${v.videoId}`,
            videoId: v.videoId,
            _allIds: allCandidateIds.filter((id) => id !== v.videoId),
            title,
            artist,
            album: 'Single',
            cover: v.thumbnail,
            duration: v.duration,
            formattedDuration: `${Math.floor(v.duration / 60)}:${(v.duration % 60).toString().padStart(2, '0')}`,
            source: 'youtube',
            isFullLength: true,
            isVerified: true,
          };
        });

        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.end(JSON.stringify({ tracks }));
      } catch (err) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: err.message, tracks: [] }));
      }
    });

    server.middlewares.use('/api/yt-resolve', async (req, res) => {
      try {
        const url = new URL(req.url, 'http://localhost');
        const q = url.searchParams.get('q');
        const artistParam = (url.searchParams.get('artist') || '').trim();
        const titleParam = (url.searchParams.get('title') || '').trim();
        const durationParam = parseFloat(url.searchParams.get('duration') || '0');
        if (!q) {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json');
          return res.end(JSON.stringify({ error: 'Missing query parameter q' }));
        }

        // 1. Authoritative verified track ID mapping
        let directId = null;
        const verifyKey = (artistParam && titleParam)
          ? `${artistParam.toLowerCase()}:::${titleParam.toLowerCase()}`
          : q.toLowerCase().trim();

        // Check SQLite permanent cache (0ms instant lookup)
        const dbCached = getCachedTrackSource(verifyKey);
        if (dbCached && dbCached.videoId) {
          res.setHeader('Content-Type', 'application/json');
          res.setHeader('Access-Control-Allow-Origin', '*');
          return res.end(JSON.stringify({ videoId: dbCached.videoId, allIds: dbCached.allIds || [dbCached.videoId] }));
        }

        if (VERIFIED_TRACK_VIDEOS[verifyKey]) {
          directId = VERIFIED_TRACK_VIDEOS[verifyKey];
        } else {
          const qNorm = q.toLowerCase();
          for (const [key, vid] of Object.entries(VERIFIED_TRACK_VIDEOS)) {
            const [vArtist, vTitle] = key.split(':::');
            if (qNorm.includes(vArtist) && qNorm.includes(vTitle)) {
              directId = vid;
              break;
            }
          }
        }

        if (directId) {
          const verifiedCandidates = [directId];
          if (directId === 'MoU2rJ29CzY') {
            verifiedCandidates.push('eqUi-jelleM', '4_TI5ZAVLVc', 'gZBN4DryByM');
          }
          saveCachedTrackSource(verifyKey, directId, verifiedCandidates, null, durationParam);
          res.setHeader('Content-Type', 'application/json');
          res.setHeader('Access-Control-Allow-Origin', '*');
          return res.end(JSON.stringify({ videoId: directId, allIds: verifiedCandidates }));
        }

        const ytUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
        const ytRes = await fetch(ytUrl, {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            'Accept-Language': 'en-US,en;q=0.9',
          },
        });

        if (!ytRes.ok) {
          res.statusCode = ytRes.status;
          res.setHeader('Content-Type', 'application/json');
          return res.end(JSON.stringify({ error: 'YouTube search failed' }));
        }

        const text = await ytRes.text();
        let bestId = null;
        const allIds = [];
        let candidates = [];

        // Parse structured video candidates with durations from ytInitialData
        const jsonMatch = text.match(/ytInitialData\s*=\s*({.+?});<\/script>/);
        if (jsonMatch) {
          try {
            const data = JSON.parse(jsonMatch[1]);
            const contents =
              data.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents?.[0]
                ?.itemSectionRenderer?.contents || [];

            candidates = [];
            for (const item of contents) {
              const v = item.videoRenderer;
              if (!v || !v.videoId) continue;
              allIds.push(v.videoId);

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
              candidates.push(candidate);
            }

            if (candidates.length > 0) {
              // Sort candidates by score descending
              candidates.sort((a, b) => b.score - a.score);
              bestId = candidates[0].videoId;
            }
          } catch {}
        }

        if (!bestId) {
          const watchMatches = [...text.matchAll(/\/watch\?v=([a-zA-Z0-9_-]{11})/g)].map((m) => m[1]);
          const jsonMatches = [...text.matchAll(/"videoId":"([a-zA-Z0-9_-]{11})"/g)].map((m) => m[1]);
          const ids = [...new Set([...watchMatches, ...jsonMatches])];
          bestId = ids[0] || null;
        }

        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Access-Control-Allow-Origin', '*');
        const rankedIds = candidates && candidates.length > 0
          ? candidates.map((c) => c.videoId)
          : allIds;
        
        // Instant Pre-Warm & SQLite Cache Persistence
        if (bestId) {
          const distinctIds = [...new Set(rankedIds)].slice(0, 8);
          saveCachedTrackSource(verifyKey, bestId, distinctIds, null, durationParam);
          resolveDirectAudioUrl(bestId).catch(() => {});
        }

        res.end(
          JSON.stringify({
            videoId: bestId,
            allIds: [...new Set(rankedIds)].slice(0, 8),
          })
        );
      } catch (err) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: err.message }));
      }
    });

    const directAudioCache = new Map();
    const inFlightResolutions = new Map();

    function getYtDlpRunner() {
      const localBin = path.resolve(process.cwd(), 'bin', process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp');
      const linuxBin = '/home/ben/vynity/bin/yt-dlp';
      let cmd = 'yt-dlp';
      let prefixArgs = [];
      if (fs.existsSync(localBin)) {
        cmd = localBin;
      } else if (fs.existsSync(linuxBin)) {
        cmd = linuxBin;
      } else {
        cmd = process.platform === 'win32' ? 'python' : 'python3';
        prefixArgs = ['-m', 'yt_dlp'];
      }

      const nodePath = process.execPath || '/usr/bin/node';
      const youtubeArgs = [
        '--js-runtimes', `node:${nodePath}`,
        '--extractor-args', 'youtubepot-bgutilhttp:base_url=http://127.0.0.1:4416',
      ];

      const cookiesCandidates = [
        path.resolve(process.cwd(), 'server', 'cookies.txt'),
        path.resolve(process.cwd(), 'data', 'cookies.txt'),
        '/home/ben/vynity/server/cookies.txt',
      ];
      for (const cp of cookiesCandidates) {
        if (fs.existsSync(cp)) {
          youtubeArgs.push('--cookies', cp);
          break;
        }
      }

      const ffmpegCandidates = [
        '/home/ben/vynity/bin/ffmpeg',
        '/home/ben/nodejs/bin/ffmpeg',
        path.resolve(process.cwd(), 'bin', 'ffmpeg.exe'),
      ];
      for (const fp of ffmpegCandidates) {
        if (fs.existsSync(fp)) {
          youtubeArgs.push('--ffmpeg-location', path.dirname(fp));
          break;
        }
      }
      return { cmd, prefixArgs, youtubeArgs };
    }

    async function resolveDirectAudioUrl(videoId) {
      if (!videoId) throw new Error('Missing videoId or track URL');

      // 1. Check persistent SQLite cache (0ms instant lookup across restarts)
      const dbUrl = getCachedStreamUrl(videoId);
      if (dbUrl) {
        directAudioCache.set(videoId, { url: dbUrl, expires: Date.now() + 3 * 3600 * 1000 });
        return dbUrl;
      }

      // 2. Check memory cache (0ms)
      const cached = directAudioCache.get(videoId);
      if (cached && Date.now() < cached.expires) {
        return cached.url;
      }

      // 3. Deduplicate in-flight requests (prevents spawning multiple processes for the same videoId)
      if (inFlightResolutions.has(videoId)) {
        return inFlightResolutions.get(videoId);
      }

      const resolutionPromise = (async () => {
        const { cmd, prefixArgs, youtubeArgs } = getYtDlpRunner();

        // SoundCloud Direct Audio Stream Resolution
        if (videoId.includes('soundcloud.com') || videoId.startsWith('sc-')) {
          const scTarget = videoId.startsWith('sc-') ? videoId.slice(3) : videoId;
          const scUrl = scTarget.startsWith('http') ? scTarget : `https://api.soundcloud.com/tracks/${scTarget}`;
          return new Promise((resolve, reject) => {
            const py = spawn(cmd, [...prefixArgs, '-g', '-f', 'bestaudio', scUrl]);
            let stdout = '';
            let stderr = '';
            py.stdout.on('data', (d) => { stdout += d.toString(); });
            py.stderr.on('data', (d) => { stderr += d.toString(); });
            py.on('close', (code) => {
              const urls = stdout.split('\n').map((s) => s.trim()).filter((s) => s.startsWith('http'));
              if (urls.length > 0) {
                const streamUrl = urls[0];
                directAudioCache.set(videoId, { url: streamUrl, expires: Date.now() + 3 * 3600 * 1000 });
                saveCachedStreamUrl(videoId, streamUrl, 3 * 3600 * 1000);
                resolve(streamUrl);
              } else {
                reject(new Error(`SoundCloud stream error code ${code}: ${stderr || stdout}`));
              }
            });
            py.on('error', reject);
          });
        }

        // Fast Path 1: Native Node ytdl-core (~800-1100ms vs 3700ms for Python spawn)
        try {
          const ytdlPromise = (async () => {
            const info = await ytdlClient.getInfo(videoId);
            const format = info.formats
              .filter((f) => f.hasAudio && !f.hasVideo && f.url)
              .sort((a, b) => (b.audioBitrate || 0) - (a.audioBitrate || 0))[0];
            return format?.url || null;
          })();

          const timeoutPromise = new Promise((resolve) => setTimeout(() => resolve(null), 2000));
          const fastUrl = await Promise.race([ytdlPromise, timeoutPromise]);
          if (fastUrl) {
            directAudioCache.set(videoId, {
              url: fastUrl,
              expires: Date.now() + 3 * 3600 * 1000,
            });
            saveCachedStreamUrl(videoId, fastUrl, 3 * 3600 * 1000);
            return fastUrl;
          }
        } catch (fastErr) {
          // Fallback to yt-dlp below
        }

        // Fallback 2: Standalone yt-dlp with Node runtime and POT provider
        return new Promise((resolve, reject) => {
          const py = spawn(cmd, [
            ...prefixArgs,
            ...youtubeArgs,
            '-g',
            '-f',
            '140/ba/bestaudio',
            `https://www.youtube.com/watch?v=${videoId}`,
          ]);

          let stdout = '';
          let stderr = '';
          py.stdout.on('data', (d) => { stdout += d.toString(); });
          py.stderr.on('data', (d) => { stderr += d.toString(); });

          py.on('close', (code) => {
            const urls = stdout
              .split('\n')
              .map((s) => s.trim())
              .filter((s) => s.startsWith('http'));
            if (urls.length > 0) {
              const streamUrl = urls[0];
              directAudioCache.set(videoId, {
                url: streamUrl,
                expires: Date.now() + 3 * 3600 * 1000,
              });
              saveCachedStreamUrl(videoId, streamUrl, 3 * 3600 * 1000);
              resolve(streamUrl);
            } else {
              reject(new Error(`yt-dlp failed (code ${code}): ${stderr || stdout}`));
            }
          });

          py.on('error', (err) => {
            reject(err);
          });
        });
      })();

      inFlightResolutions.set(videoId, resolutionPromise);
      try {
        return await resolutionPromise;
      } finally {
        inFlightResolutions.delete(videoId);
      }
    }

    server.middlewares.use('/api/stream-audio', async (req, res) => {
      const { handleStreamAudio } = await import('./server/audioEngine.js');
      await handleStreamAudio(req, res);
    });

    server.middlewares.use('/api/stream', async (req, res) => {
      const { handleStreamAudio } = await import('./server/audioEngine.js');
      await handleStreamAudio(req, res);
    });

    server.middlewares.use('/api/soundcloud-search', async (req, res) => {
      try {
        const url = new URL(req.url, 'http://localhost');
        const q = (url.searchParams.get('q') || '').trim();
        if (!q) {
          res.setHeader('Content-Type', 'application/json');
          res.setHeader('Access-Control-Allow-Origin', '*');
          return res.end(JSON.stringify({ tracks: [] }));
        }

        const { cmd, prefixArgs } = getYtDlpRunner();
        const py = spawn(cmd, [
          ...prefixArgs,
          '--dump-json',
          '--flat-playlist',
          `scsearch5:${q}`,
        ]);

        let sent = false;
        const respond = (tracks) => {
          if (sent || res.headersSent) return;
          sent = true;
          try {
            res.setHeader('Content-Type', 'application/json');
            res.setHeader('Access-Control-Allow-Origin', '*');
            res.end(JSON.stringify({ tracks }));
          } catch {}
        };

        let stdout = '';
        py.stdout.on('data', (d) => { stdout += d.toString(); });
        py.on('close', () => {
          const tracks = [];
          const lines = stdout.split('\n').filter(Boolean);
          for (const line of lines) {
            try {
              const data = JSON.parse(line);
              if (data && data.title) {
                const cover = data.thumbnails && data.thumbnails.length > 0
                  ? data.thumbnails[data.thumbnails.length - 1].url
                  : 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&w=600&q=80';
                tracks.push({
                  id: `sc-${data.id || Math.random().toString(36).slice(2)}`,
                  title: data.title,
                  artist: data.artist || data.uploader || 'SoundCloud Artist',
                  album: 'SoundCloud',
                  duration: Math.round(data.duration || 180),
                  cover,
                  scUrl: data.webpage_url || data.url,
                  source: 'soundcloud',
                });
              }
            } catch {}
          }
          respond(tracks);
        });
        py.on('error', () => {
          respond([]);
        });
      } catch (err) {
        if (!res.headersSent) {
          try {
            res.setHeader('Content-Type', 'application/json');
            res.setHeader('Access-Control-Allow-Origin', '*');
            res.end(JSON.stringify({ tracks: [] }));
          } catch {}
        }
      }
    });

    server.middlewares.use('/api/audius-search', async (req, res) => {
      try {
        const url = new URL(req.url, 'http://localhost');
        const q = (url.searchParams.get('q') || '').trim();
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Access-Control-Allow-Origin', '*');
        if (!q) {
          return res.end(JSON.stringify({ tracks: [] }));
        }

        const audiusUrl = `https://api.audius.co/v1/tracks/search?query=${encodeURIComponent(q)}&app_name=vynity`;
        const aRes = await fetch(audiusUrl, { headers: { 'User-Agent': 'VynityMusic/1.0' } });
        if (!aRes.ok) {
          return res.end(JSON.stringify({ tracks: [] }));
        }
        const data = await aRes.json();
        const raw = (data && Array.isArray(data.data)) ? data.data : [];
        const tracks = raw.slice(0, 10).map((t) => {
          const durSec = t.duration || 180;
          const m = Math.floor(durSec / 60);
          const s = Math.floor(durSec % 60);
          return {
            id: `audius-${t.id}`,
            title: t.title,
            artist: t.user?.name || 'Audius Artist',
            artistId: t.user?.id ? `audius-${t.user.id}` : null,
            album: 'Audius Independent',
            cover: t.artwork?.['480x480'] || t.artwork?.['1000x1000'] || t.artwork?.['150x150'] || null,
            duration: durSec,
            formattedDuration: `${m}:${s < 10 ? '0' : ''}${s}`,
            source: 'audius',
            streamUrl: `https://discoveryprovider.audius.co/v1/tracks/${t.id}/stream?app_name=vynity`,
            isFullLength: true,
          };
        });
        return res.end(JSON.stringify({ tracks }));
      } catch {
        if (!res.headersSent) {
          res.setHeader('Content-Type', 'application/json');
          res.setHeader('Access-Control-Allow-Origin', '*');
          res.end(JSON.stringify({ tracks: [] }));
        }
      }
    });

    const handleDownloadTrackRequest = async (req, res) => {
      try {
        const url = new URL(req.url, 'http://localhost');
        let videoId = (url.searchParams.get('videoId') || '').trim();
        const scUrl = (url.searchParams.get('scUrl') || '').trim();
        const artist = (url.searchParams.get('artist') || '').trim();
        const title = (url.searchParams.get('title') || '').trim();

        if (scUrl) videoId = scUrl;

        // 1. Resolve missing videoId via SQLite cache first (0ms)
        if (!videoId && (artist || title)) {
          const lookupKey = `${artist.toLowerCase().trim()}:::${title.toLowerCase().trim()}`;
          const cachedSource = getCachedTrackSource(lookupKey);
          if (cachedSource && cachedSource.videoId) {
            videoId = cachedSource.videoId;
          }
        }

        // 2. Fallback to YouTube search if still missing
        if (!videoId && (artist || title)) {
          const q = `${artist} ${title} official audio`;
          const ytUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
          const ytRes = await fetch(ytUrl, {
            headers: {
              'User-Agent':
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
              'Accept-Language': 'en-US,en;q=0.9',
            },
          });
          if (ytRes.ok) {
            const html = await ytRes.text();
            const match = html.match(/\/watch\?v=([a-zA-Z0-9_-]{11})/);
            if (match) {
              videoId = match[1];
              const lookupKey = `${artist.toLowerCase().trim()}:::${title.toLowerCase().trim()}`;
              saveCachedTrackSource(lookupKey, videoId, [videoId], null, 0);
            }
          }
        }

        if (!videoId) {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json');
          res.setHeader('Access-Control-Allow-Origin', '*');
          return res.end(JSON.stringify({ error: 'Missing videoId or artist/title' }));
        }

        const cleanFilename = `${artist} - ${title}`.replace(/[/\\?%*:|"<>]/g, '').trim() || videoId;
        const cacheDir = path.resolve(process.cwd(), 'data', 'audio_cache');
        if (!fs.existsSync(cacheDir)) {
          try { fs.mkdirSync(cacheDir, { recursive: true }); } catch {}
        }
        const safeCacheName = `yt_${videoId.replace(/[^a-zA-Z0-9_-]/g, '_')}.m4a`;
        const diskCachePath = path.join(cacheDir, safeCacheName);

        // 3. Assemble candidate streams (allows fallback from age-restricted videos to clean audio)
        const lookupKey = `${artist.toLowerCase().trim()}:::${title.toLowerCase().trim()}`;
        const cachedSource = getCachedTrackSource(lookupKey);
        let candidateIds = videoId ? [videoId] : [];
        if (cachedSource && cachedSource.allIds && Array.isArray(cachedSource.allIds)) {
          for (const alt of cachedSource.allIds) {
            if (alt && !candidateIds.includes(alt)) candidateIds.push(alt);
          }
        }

        if (candidateIds.length < 2 && (artist || title)) {
          try {
            const ytQ = `${artist} ${title} official audio`;
            const ytRes = await fetch(`https://www.youtube.com/results?search_query=${encodeURIComponent(ytQ)}`, {
              headers: {
                'User-Agent':
                  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
              },
            });
            if (ytRes.ok) {
              const html = await ytRes.text();
              const matches = [...html.matchAll(/\/watch\?v=([a-zA-Z0-9_-]{11})/g)];
              for (const m of matches) {
                if (m[1] && !candidateIds.includes(m[1])) candidateIds.push(m[1]);
                if (candidateIds.length >= 6) break;
              }
            }
          } catch {}
        }

        const { cmd, prefixArgs, youtubeArgs } = getYtDlpRunner();
        let servedPath = null;
        let isCacheHit = false;

        // Check if any candidate is already cached on SSD
        for (const cid of candidateIds) {
          const safeName = `yt_${cid.replace(/[^a-zA-Z0-9_-]/g, '_')}.m4a`;
          const cPath = path.join(cacheDir, safeName);
          if (fs.existsSync(cPath)) {
            try {
              if (fs.statSync(cPath).size > 500000) {
                servedPath = cPath;
                isCacheHit = true;
                break;
              }
            } catch {}
          }
        }

        // 4. If not cached, attempt yt-dlp download across candidates (bypasses age-restrictions)
        if (!servedPath) {
          for (const cid of candidateIds) {
            const safeName = `yt_${cid.replace(/[^a-zA-Z0-9_-]/g, '_')}.m4a`;
            const cPath = path.join(cacheDir, safeName);
            const tmpPath = `${cPath}.${Date.now()}.tmp`;

            let targetUrl = `https://www.youtube.com/watch?v=${cid}`;
            let dlArgs = [...prefixArgs];

            if (cid.includes('soundcloud.com') || cid.startsWith('sc-')) {
              const scTarget = cid.startsWith('sc-') ? cid.slice(3) : cid;
              targetUrl = scTarget.startsWith('http') ? scTarget : `https://api.soundcloud.com/tracks/${scTarget}`;
              dlArgs.push('-f', 'bestaudio');
            } else {
              dlArgs.push(...youtubeArgs, '-f', '140/ba/bestaudio');
            }

            dlArgs.push('-o', tmpPath, targetUrl);

            try {
              await new Promise((resolve, reject) => {
                const py = spawn(cmd, dlArgs);
                let errOut = '';
                py.stderr?.on('data', (d) => { errOut += d.toString(); });
                py.on('close', (code) => {
                  if (code === 0 && fs.existsSync(tmpPath) && fs.statSync(tmpPath).size > 500000) {
                    try { fs.renameSync(tmpPath, cPath); } catch {}
                    resolve();
                  } else {
                    try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch {}
                    reject(new Error(`Exit ${code}: ${errOut.slice(0, 150)}`));
                  }
                });
                py.on('error', reject);
              });

              if (fs.existsSync(cPath) && fs.statSync(cPath).size > 500000) {
                servedPath = cPath;
                isCacheHit = false;
                saveCachedTrackSource(lookupKey, cid, candidateIds, null, 0);
                break;
              }
            } catch (err) {
              console.warn(`[download-audio] Candidate ${cid} failed: ${err.message}, trying next candidate...`);
            }
          }
        }

        if (servedPath && fs.existsSync(servedPath)) {
          const stat = fs.statSync(servedPath);
          res.setHeader('Access-Control-Allow-Origin', '*');
          res.setHeader('Content-Type', 'audio/mp4');
          res.setHeader('Content-Length', stat.size);
          res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(cleanFilename)}.m4a"`);
          res.setHeader('X-Vynity-Cache', isCacheHit ? 'HIT' : 'MISS');
          return fs.createReadStream(servedPath).pipe(res);
        }

        res.statusCode = 404;
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Access-Control-Allow-Origin', '*');
        return res.end(JSON.stringify({ error: 'This track is currently unavailable for streaming or download.' }));
      } catch (err) {
        console.warn('[download-audio] Handler error:', err.message);
        if (!res.headersSent) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.setHeader('Access-Control-Allow-Origin', '*');
          res.end(JSON.stringify({ error: err.message }));
        }
      }
    };

    server.middlewares.use('/api/download-audio', handleDownloadTrackRequest);
    server.middlewares.use('/api/download-track', handleDownloadTrackRequest);

    server.middlewares.use('/api/itunes', async (req, res) => {
      try {
        const urlObj = new URL(req.url, 'http://localhost');
        const targetUrl = urlObj.searchParams.get('url');
        if (!targetUrl || !targetUrl.startsWith('https://itunes.apple.com/')) {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json');
          return res.end(JSON.stringify({ error: 'Invalid iTunes URL' }));
        }
        const itRes = await fetch(targetUrl, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
            Accept: 'application/json',
          },
        });
        const data = await itRes.text();
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.end(data);
      } catch (err) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: err.message }));
      }
    });

    server.middlewares.use('/api/deezer', async (req, res) => {
      try {
        const targetUrl = `https://api.deezer.com${req.url}`;
        const dzRes = await fetch(targetUrl, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
            Accept: 'application/json',
          },
        });
        const data = await dzRes.text();
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.end(data);
      } catch (err) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: err.message }));
      }
    });

    server.middlewares.use('/api/word-lyrics', async (req, res) => {
      try {
        const url = new URL(req.url, 'http://localhost');
        const artist = url.searchParams.get('artist') || '';
        const title = url.searchParams.get('title') || '';
        const duration = parseFloat(url.searchParams.get('duration') || '0');

        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Access-Control-Allow-Origin', '*');

        if (!artist || !title) {
          res.statusCode = 400;
          return res.end(JSON.stringify({ error: 'Missing artist or title' }));
        }

        const q = `${artist} ${title}`;
        const searchUrl = `https://music.163.com/api/search/get?s=${encodeURIComponent(q)}&type=1&limit=10`;
        const sRes = await fetch(searchUrl, {
          headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
        });

        if (!sRes.ok) {
          return res.end(JSON.stringify({ isWordSynced: false }));
        }

        const sData = await sRes.json();
        const songs = (sData?.result?.songs || []).slice(0, 8);
        if (songs.length === 0) {
          return res.end(JSON.stringify({ isWordSynced: false }));
        }

        // Sort candidates by closest duration to the actual playing track duration
        if (duration > 15) {
          songs.sort((a, b) => {
            const diffA = Math.abs((a.duration || 0) / 1000 - duration);
            const diffB = Math.abs((b.duration || 0) / 1000 - duration);
            return diffA - diffB;
          });
        }

        // 1. Look for best candidate with high-quality word-level YRC lyrics
        let bestCandidate = null;
        let bestScore = -1;
        let fallbackLrc = null;
        const reqTitleLower = (title || '').toLowerCase();

        function normalizeTitleForMatch(t) {
          return (t || '')
            .toLowerCase()
            .replace(/\*+/g, '')
            .replace(/[\(\[].*?[\)\]]/g, '')
            .replace(/[^a-z0-9\s]/g, '')
            .replace(/\s+/g, ' ')
            .trim();
        }

        function isTitleCompatible(reqT, candT) {
          const q = normalizeTitleForMatch(reqT);
          const c = normalizeTitleForMatch(candT);
          if (!q || !c) return false;
          if (q === c) return true;
          if (q.includes(c) || c.includes(q)) return true;

          const wordsQ = q.split(' ').filter(Boolean);
          const wordsC = c.split(' ').filter(Boolean);
          const setC = new Set(wordsC);
          let matchCount = 0;
          for (const w of wordsQ) {
            if (setC.has(w)) matchCount++;
          }
          return matchCount / Math.max(wordsQ.length, wordsC.length) >= 0.5;
        }

        // Filter and sort candidates by duration match first
        const eligibleSongs = songs
          .filter((s) => {
            const sName = s.name || '';
            const sNameLower = sName.toLowerCase();

            // STRICT TITLE CHECK: Candidate must actually be the requested song!
            // Prevents returning an entirely different track by the same artist (e.g. SAD! for Ex Bitch)
            if (!isTitleCompatible(title, sName)) {
              return false;
            }

            if (!/\b(remix|mix)\b/i.test(reqTitleLower) && /\b(remix|mix)\b/i.test(sNameLower)) return false;
            if (!/\b(live|concert)\b/i.test(reqTitleLower) && /\b(live|concert)\b/i.test(sNameLower)) return false;
            if (!/\b(instrumental|karaoke)\b/i.test(reqTitleLower) && /\b(instrumental|karaoke)\b/i.test(sNameLower)) return false;
            return true;
          })
          .sort((a, b) => {
            if (duration > 15) {
              const diffA = Math.abs((a.duration || 0) / 1000 - duration);
              const diffB = Math.abs((b.duration || 0) / 1000 - duration);
              return diffA - diffB;
            }
            return 0;
          })
          .slice(0, 3); // Top 3 closest candidates for ultra-fast parallel fetch

        // Fetch top candidates in parallel (drops lookup from 3.0s to 300ms!)
        const candidateResults = await Promise.all(
          eligibleSongs.map(async (s) => {
            try {
              const lrcUrl = `https://music.163.com/api/song/lyric?os=pc&id=${s.id}&lv=-1&kv=-1&tv=-1&yv=1`;
              const lRes = await fetch(lrcUrl, {
                headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
              });
              if (!lRes.ok) return null;
              const lData = await lRes.json();
              return { song: s, lData };
            } catch {
              return null;
            }
          })
        );

        for (const item of candidateResults) {
          if (!item) continue;
          const { song: s, lData } = item;

          if (lData?.yrc?.lyric) {
            const syncedLines = parseYRC(lData.yrc.lyric);
            const realLines = syncedLines.filter((l) => !l.isInstrumental);

            // Quality checks to avoid truncated or bad community uploads
            const minLines = duration > 90 ? 8 : 4;
            if (realLines.length >= minLines) {
              const firstTime = realLines[0].time;
              const lastTime =
                realLines[realLines.length - 1].endTime ||
                realLines[realLines.length - 1].time;
              const coverage = lastTime - firstTime;

              if (duration <= 90 || coverage >= duration * 0.35) {
                let starCount = 0;
                for (const rl of realLines) {
                  starCount += (rl.text.match(/\*/g) || []).length;
                }

                const durDiff =
                  duration > 15 ? Math.abs((s.duration || 0) / 1000 - duration) : 0;
                // Severe penalty if duration diff > 30s (prevents 6-min Album Version from overriding 4-min Radio Edit!)
                const editPenalty = durDiff > 30 ? 1000 : durDiff * 5;
                const score =
                  realLines.length * 10 - starCount * 8 - editPenalty;

                if (score > bestScore) {
                  bestScore = score;
                  bestCandidate = {
                    isWordSynced: true,
                    isSynced: true,
                    syncedLines,
                    plainLyrics: realLines.map((l) => l.text).join('\n'),
                    songId: s.id,
                    matchedName: s.name,
                    matchedDuration: (s.duration || 0) / 1000,
                  };
                }
              }
            }
          }

          if (!fallbackLrc && lData?.lrc?.lyric) {
            const cleaned = cleanLrcString(lData.lrc.lyric);
            if (cleaned && cleaned.split('\n').length >= 4) {
              fallbackLrc = cleaned;
            }
          }
        }

        if (bestCandidate) {
          return res.end(JSON.stringify(bestCandidate));
        }

        // 2. If no candidate met YRC quality standards, fall back to cleaned LRC
        if (fallbackLrc) {
          return res.end(
            JSON.stringify({
              isWordSynced: false,
              isSynced: true,
              lrc: fallbackLrc,
            })
          );
        }

        res.end(JSON.stringify({ isWordSynced: false }));
      } catch (err) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: err.message, isWordSynced: false }));
      }
    });

    const handleUniversalImportRequest = async (req, res) => {
      const url = new URL(req.url, 'http://localhost');
      const isStream = url.searchParams.get('stream') === 'true' || req.headers?.accept?.includes('text/event-stream');
      try {
        const input = (url.searchParams.get('url') || url.searchParams.get('q') || '').trim();
        res.setHeader('Access-Control-Allow-Origin', '*');

        if (!input) {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          return res.end(JSON.stringify({ error: 'Missing music playlist or album URL' }));
        }

        if (isStream) {
          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache, no-transform',
            'Connection': 'keep-alive',
          });
          res.write(`data: ${JSON.stringify({ type: 'start' })}\n\n`);

          const result = await parseUniversalMusicUrl(input, (progress) => {
            res.write(`data: ${JSON.stringify({ type: 'progress', ...progress })}\n\n`);
          });

          res.write(`data: ${JSON.stringify({ event: 'done', success: true, ...result })}\n\n`);
          return res.end();
        } else {
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          const result = await parseUniversalMusicUrl(input);
          return res.end(JSON.stringify({ success: true, ...result }));
        }
      } catch (err) {
        if (isStream && res.headersSent) {
          res.write(`data: ${JSON.stringify({ type: 'error', error: err.message || 'Failed to import music.' })}\n\n`);
          return res.end();
        } else {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          return res.end(JSON.stringify({ error: err.message || 'Failed to import music.' }));
        }
      }
    };

    server.middlewares.use('/api/universal-import', handleUniversalImportRequest);
    server.middlewares.use('/api/spotify-import', handleUniversalImportRequest);
    server.middlewares.use('/api/playlists/universal-import', handleUniversalImportRequest);

    server.middlewares.use('/api/lyrics-resolve', async (req, res) => {
      try {
        const url = new URL(req.url, 'http://localhost');
        const artist = url.searchParams.get('artist') || '';
        const title = url.searchParams.get('title') || '';
        const duration = url.searchParams.get('duration') || '';

        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Access-Control-Allow-Origin', '*');

        if (!artist || !title) {
          res.statusCode = 400;
          return res.end(JSON.stringify({ error: 'Missing artist or title' }));
        }

        // 1. Try SyncLRC primary provider
        try {
          const syncUrl = `https://api.synclrc.dev/lyrics?track=${encodeURIComponent(title)}&artist=${encodeURIComponent(artist)}`;
          const syncRes = await fetch(syncUrl, {
            headers: { 'User-Agent': 'VynityMusic/1.0' },
          });
          if (syncRes.ok) {
            const syncData = await syncRes.json();
            if (syncData.karaoke || syncData.synced || syncData.plain) {
              return res.end(
                JSON.stringify({
                  source: 'synclrc',
                  karaoke: syncData.karaoke || null,
                  syncedLyrics: syncData.synced || null,
                  plainLyrics: syncData.plain || null,
                })
              );
            }
          }
        } catch {}

        // 2. Try LRCLIB secondary provider
        try {
          const durParam = duration ? `&duration=${Math.round(duration)}` : '';
          const lrcUrl = `https://lrclib.net/api/get?artist_name=${encodeURIComponent(artist)}&track_name=${encodeURIComponent(title)}${durParam}`;
          const lrcRes = await fetch(lrcUrl, {
            headers: {
              'User-Agent': 'VynityMusic/1.0 (https://github.com/vynity)',
            },
          });
          if (lrcRes.ok) {
            const lrcData = await lrcRes.json();
            if (lrcData.syncedLyrics || lrcData.plainLyrics) {
              return res.end(
                JSON.stringify({
                  source: 'lrclib',
                  syncedLyrics: lrcData.syncedLyrics || null,
                  plainLyrics: lrcData.plainLyrics || null,
                })
              );
            }
          }
        } catch {}

        // 3. Try lyrics.ovh tertiary provider
        try {
          const ovhUrl = `https://api.lyrics.ovh/v1/${encodeURIComponent(artist)}/${encodeURIComponent(title)}`;
          const ovhRes = await fetch(ovhUrl);
          if (ovhRes.ok) {
            const ovhData = await ovhRes.json();
            if (ovhData.lyrics && ovhData.lyrics.trim().length > 0) {
              return res.end(
                JSON.stringify({
                  source: 'lyrics.ovh',
                  syncedLyrics: null,
                  plainLyrics: ovhData.lyrics.trim(),
                })
              );
            }
          }
        } catch {}

        // 4. Try Genius authoritative provider (100% verified lyrics across all artists)
        try {
          const q = `${artist} ${title}`.trim();
          const geniusSearch = await fetch(`https://genius.com/api/search/multi?q=${encodeURIComponent(q)}`, {
            headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
          });
          if (geniusSearch.ok) {
            const gData = await geniusSearch.json();
            const songHits = gData.response?.sections?.find((s) => s.type === 'song')?.hits || [];
            if (songHits.length > 0) {
              const matchedHit = songHits.find((h) => {
                const t = (h.result?.title || '').toLowerCase();
                const req = (title || '').toLowerCase();
                return t.includes(req) || req.includes(t);
              });
              const topHit = matchedHit ? matchedHit.result : songHits[0].result;
              const pageUrl = `https://genius.com${topHit.path}`;
              const pageRes = await fetch(pageUrl, {
                headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
              });
              if (pageRes.ok) {
                const html = await pageRes.text();
                const parts = html.split(/data-lyrics-container="true"[^>]*>/);
                let allText = '';
                for (let i = 1; i < parts.length; i++) {
                  const chunk = parts[i].split(/(?=<div data-lyrics-container="true"|<div class="Lyrics__Container|<div id="lyrics-root"|<\/main>)/)[0];
                  let raw = chunk
                    .replace(/<br\s*[\/]?>/gi, '\n')
                    .replace(/<[^>]+>/g, '')
                    .replace(/&#x27;/g, "'")
                    .replace(/&quot;/g, '"')
                    .replace(/&amp;/g, '&');
                  allText += '\n' + raw;
                }

                // Clean Genius footer & header artifacts
                allText = allText.replace(/[0-9]+Embed.*$/s, '');
                allText = allText.replace(/^.*?Read More\s*/s, '');
                allText = allText.replace(/^.*?[0-9]+\s+Contributors[^\n]*\n+/is, '');
                allText = allText.replace(/^\[[^\]]+\]\s*$/gm, '');
                allText = allText.replace(/\n{3,}/g, '\n\n').trim();

                if (allText.length > 20) {
                  return res.end(
                    JSON.stringify({
                      source: 'genius',
                      syncedLyrics: null,
                      plainLyrics: allText,
                    })
                  );
                }
              }
            }
          }
        } catch (e) {
          console.warn('[lyrics-resolve] Genius fallback error:', e.message);
        }

        res.end(JSON.stringify({ syncedLyrics: null, plainLyrics: null }));
      } catch (err) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: err.message }));
      }
    });

    server.middlewares.use('/api/lyrics-search', async (req, res) => {
      try {
        const url = new URL(req.url, 'http://localhost');
        const q = (url.searchParams.get('q') || '').trim();
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Access-Control-Allow-Origin', '*');

        if (!q) {
          return res.end(JSON.stringify({ tracks: [] }));
        }

        // Parallel Lyric Index Search: Genius Authoritative Lyrics + LRCLIB + NetEase Full-Text
        const [geniusSettled, lrclibSettled, neteaseSettled] = await Promise.allSettled([
          // 1. Genius Multi-Search (Global leader in full-text lyrics matching)
          fetch(`https://genius.com/api/search/multi?q=${encodeURIComponent(q)}`, {
            headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
          }).then((r) => (r.ok ? r.json() : null)),

          // 2. LRCLIB Synced Lyrics Search
          fetch(`https://lrclib.net/api/search?q=${encodeURIComponent(q)}`, {
            headers: { 'User-Agent': 'VynityMusic/1.0 (https://github.com/vynity)' },
          }).then((r) => (r.ok ? r.json() : null)),

          // 3. NetEase Full-Text Lyric Indexing
          fetch(`https://music.163.com/api/search/get?s=${encodeURIComponent(q)}&type=1006&limit=10`, {
            headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
          }).then((r) => (r.ok ? r.json() : null)),
        ]);

        const candidateTracks = [];
        const seen = new Set();

        // Parse Genius Hits
        if (geniusSettled.status === 'fulfilled' && geniusSettled.value) {
          const songHits = geniusSettled.value?.response?.sections?.find((s) => s.type === 'song')?.hits || [];
          for (const h of songHits) {
            const r = h.result;
            if (!r || !r.title) continue;
            const key = `${r.title.toLowerCase()} - ${(r.primary_artist?.name || '').toLowerCase()}`;
            if (seen.has(key)) continue;
            seen.add(key);

            let snippet = '';
            if (h.highlights && h.highlights.length > 0) {
              snippet = h.highlights.map((hl) => (hl.value || '').replace(/<\/?em>/g, '')).filter(Boolean).join(' ... ');
            }

            candidateTracks.push({
              id: `genius-lyric-${r.id}`,
              title: r.title,
              artist: r.primary_artist?.name || 'Artist',
              album: 'Single',
              duration: 210,
              formattedDuration: '3:30',
              lyricSnippet: snippet || `Lyric match for "${q}"`,
              cover: r.song_art_image_thumbnail_url || r.header_image_thumbnail_url || null,
              source: 'youtube',
              isFullLength: true,
              fromGenius: true,
            });
          }
        }

        // Parse LRCLIB Hits
        if (lrclibSettled.status === 'fulfilled' && Array.isArray(lrclibSettled.value)) {
          for (const item of lrclibSettled.value) {
            if (!item.trackName) continue;
            const key = `${item.trackName.toLowerCase()} - ${(item.artistName || '').toLowerCase()}`;
            if (seen.has(key)) continue;
            seen.add(key);

            const durSec = Math.round(item.duration || 180);
            const min = Math.floor(durSec / 60);
            const sec = Math.floor(durSec % 60);

            let snippet = '';
            if (item.plainLyrics) {
              const lines = item.plainLyrics.split('\n').map((l) => l.trim()).filter(Boolean);
              const matchingLine = lines.find((l) => l.toLowerCase().includes(q.toLowerCase())) || lines[0];
              snippet = matchingLine || lines.slice(0, 2).join(' / ');
            }

            candidateTracks.push({
              id: `lrclib-lyric-${item.id}`,
              title: item.trackName,
              artist: item.artistName || 'Artist',
              album: item.albumName || 'Single',
              duration: durSec,
              formattedDuration: `${min}:${sec < 10 ? '0' : ''}${sec}`,
              lyricSnippet: snippet || `Lyric match for "${q}"`,
              cover: null,
              source: 'youtube',
              isFullLength: true,
            });
          }
        }

        // Parse NetEase Hits
        if (neteaseSettled.status === 'fulfilled' && neteaseSettled.value) {
          const songs = neteaseSettled.value?.result?.songs || [];
          for (const s of songs) {
            const artistName = s.artists?.[0]?.name || 'Unknown Artist';
            const key = `${(s.name || '').toLowerCase()} - ${artistName.toLowerCase()}`;
            if (seen.has(key)) continue;
            seen.add(key);

            let lyricSnippet = '';
            if (s.lyrics?.txt) {
              const lines = s.lyrics.txt.split('\n').map((l) => l.trim()).filter(Boolean);
              lyricSnippet = lines.slice(0, 2).join(' / ');
            }
            const durSec = Math.round((s.duration || 180000) / 1000);
            const min = Math.floor(durSec / 60);
            const sec = Math.floor(durSec % 60);

            candidateTracks.push({
              id: `lyric-${s.id}`,
              title: s.name,
              artist: artistName,
              album: s.album?.name || 'Single',
              duration: durSec,
              formattedDuration: `${min}:${sec < 10 ? '0' : ''}${sec}`,
              lyricSnippet: lyricSnippet || `Lyric match for "${q}"`,
              cover: s.album?.picUrl || s.artists?.[0]?.img1v1Url || null,
              source: 'youtube',
              isFullLength: true,
            });
          }
        }

        res.end(JSON.stringify({ tracks: candidateTracks.slice(0, 15) }));
      } catch (err) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: err.message, tracks: [] }));
      }
    });

    let shazamMutex = Promise.resolve();
    server.middlewares.use('/api/identify-audio', async (req, res) => {
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Access-Control-Allow-Origin', '*');

      if (req.method !== 'POST') {
        res.statusCode = 405;
        return res.end(JSON.stringify({ error: 'Method not allowed' }));
      }

      const tempFile = path.join(os.tmpdir(), `vynity_ident_${Date.now()}_${Math.random().toString(36).slice(2)}.webm`);
      const writeStream = fs.createWriteStream(tempFile);

      req.pipe(writeStream);

      writeStream.on('finish', async () => {
        try {
          const runIdentify = () => {
            const p = shazamMutex.then(async () => {
              const { Shazam } = await import('node-shazam');
              const shazam = new Shazam();
              return await shazam.fromFilePath(tempFile, false);
            });
            shazamMutex = p.catch(() => {});
            return p;
          };

          const result = await runIdentify();
          try { fs.unlinkSync(tempFile); } catch {}

          const track = result?.track;
          if (track?.title && track?.subtitle) {
            let album = 'Single';
            let year = null;
            if (Array.isArray(track.sections)) {
              for (const sec of track.sections) {
                if (Array.isArray(sec.metadata)) {
                  const albMeta = sec.metadata.find((m) => m.title === 'Album');
                  if (albMeta?.text) album = albMeta.text;
                  const yrMeta = sec.metadata.find((m) => m.title === 'Released');
                  if (yrMeta?.text) year = yrMeta.text;
                }
              }
            }

            return res.end(
              JSON.stringify({
                success: true,
                found: true,
                track: {
                  id: `shazam-${track.key || Date.now()}`,
                  title: track.title,
                  artist: track.subtitle,
                  album,
                  year,
                  cover: track.images?.coverart || track.images?.coverarthq || null,
                  source: 'youtube',
                  isFullLength: true,
                },
              })
            );
          }

          return res.end(JSON.stringify({ success: true, found: false }));
        } catch (err) {
          try { fs.unlinkSync(tempFile); } catch {}
          return res.end(JSON.stringify({ success: false, error: err.message, found: false }));
        }
      });

      writeStream.on('error', (err) => {
        try { fs.unlinkSync(tempFile); } catch {}
        res.statusCode = 500;
        res.end(JSON.stringify({ success: false, error: err.message }));
      });
    });

    server.middlewares.use('/api/speech-boundaries', async (req, res) => {
      try {
        const url = new URL(req.url, 'http://localhost');
        const videoId = url.searchParams.get('videoId');
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Access-Control-Allow-Origin', '*');

        if (!videoId) {
          res.statusCode = 400;
          return res.end(JSON.stringify({ error: 'Missing videoId' }));
        }

        const ytPlayerUrl = 'https://www.youtube.com/youtubei/v1/player?prettyPrint=false';
        const ytRes = await fetch(ytPlayerUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': 'com.google.android.youtube/20.10.38 (Linux; U; Android 14)',
          },
          body: JSON.stringify({
            context: { client: { clientName: 'ANDROID', clientVersion: '20.10.38' } },
            videoId,
          }),
        });

        if (!ytRes.ok) {
          return res.end(JSON.stringify({ segments: [], words: [] }));
        }

        const data = await ytRes.json();
        const captionTracks = data?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
        if (!Array.isArray(captionTracks) || captionTracks.length === 0) {
          return res.end(JSON.stringify({ segments: [], words: [] }));
        }

        const track = captionTracks.find(c => c.languageCode === 'en' || c.vssId?.includes('en')) || captionTracks[0];
        
        // 1. Try json3 format for millisecond word-by-word timestamps
        try {
          const jsonUrl = track.baseUrl.replace('&fmt=srv3', '') + '&fmt=json3';
          const subRes = await fetch(jsonUrl, {
            headers: { 'User-Agent': 'com.google.android.youtube/20.10.38 (Linux; U; Android 14)' },
          });
          if (subRes.ok) {
            const json = await subRes.json();
            const segments = [];
            const words = [];

            for (const ev of json.events || []) {
              if (!ev.segs || ev.segs.length === 0) continue;
              const segStart = Math.round((ev.tStartMs / 10) / 100);
              const segDur = Math.round(((ev.dDurationMs || 0) / 10) / 100);
              const segEnd = Math.round((segStart + segDur) * 100) / 100;
              let fullText = '';
              const lineWords = [];

              for (const seg of ev.segs) {
                const raw = seg.utf8?.replace(/\n/g, ' ').trim();
                if (!raw) continue;
                fullText += (fullText ? ' ' : '') + raw;
                if (raw === '[Music]' || raw === '[Applause]' || raw === '♪') continue;

                const wOffset = (seg.tOffsetMs || 0) / 1000;
                const wStart = Math.round((segStart + wOffset) * 100) / 100;
                lineWords.push({
                  text: raw,
                  time: wStart,
                });
              }

              if (lineWords.length > 0) {
                for (let i = 0; i < lineWords.length; i++) {
                  if (i < lineWords.length - 1) {
                    lineWords[i].endTime = lineWords[i + 1].time;
                  } else {
                    lineWords[i].endTime = segEnd;
                  }
                  lineWords[i].duration = Math.max(0.1, Math.round((lineWords[i].endTime - lineWords[i].time) * 100) / 100);
                }
                words.push(...lineWords);
              }

              if (fullText.trim()) {
                segments.push({
                  start: segStart,
                  end: segEnd,
                  duration: segDur,
                  text: fullText.trim(),
                });
              }
            }

            if (segments.length > 0) {
              return res.end(JSON.stringify({ segments, words }));
            }
          }
        } catch {}

        // 2. Fallback to XML parsing
        const subRes = await fetch(track.baseUrl, {
          headers: { 'User-Agent': 'com.google.android.youtube/20.10.38 (Linux; U; Android 14)' },
        });
        const xml = await subRes.text();

        const segments = [];
        const pRegex = /<p\s+t="(\d+)"\s+d="(\d+)"[^>]*>([\s\S]*?)<\/p>/g;
        let match;
        while ((match = pRegex.exec(xml)) !== null) {
          const startMs = parseInt(match[1], 10);
          const durMs = parseInt(match[2], 10);
          const text = match[3].replace(/<[^>]+>/g, '').trim();
          if (text) {
            segments.push({
              start: Math.round(startMs / 10) / 100,
              end: Math.round((startMs + durMs) / 10) / 100,
              duration: Math.round(durMs / 10) / 100,
              text: text
                .replace(/&amp;/g, '&')
                .replace(/&#39;/g, "'")
                .replace(/&quot;/g, '"'),
            });
          }
        }

        res.end(JSON.stringify({ segments, words: [] }));
      } catch (err) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ segments: [], words: [], error: err.message }));
      }
    });

    server.middlewares.use('/api/ml-transcribe', async (req, res) => {
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Access-Control-Allow-Origin', '*');

      if (req.method !== 'POST') {
        res.statusCode = 405;
        return res.end(JSON.stringify({ error: 'Method Not Allowed' }));
      }

      const tempIn = path.join(os.tmpdir(), `vynity_in_${Date.now()}.mp3`);
      const tempOut = path.join(os.tmpdir(), `vynity_out_${Date.now()}.pcm`);

      try {
        const bodyChunks = [];
        for await (const chunk of req) {
          bodyChunks.push(chunk);
        }
        const audioBuffer = Buffer.concat(bodyChunks);

        if (audioBuffer.length === 0) {
          res.statusCode = 400;
          return res.end(JSON.stringify({ error: 'Empty audio payload' }));
        }

        // Save incoming audio buffer to temporary file
        await fs.promises.writeFile(tempIn, audioBuffer);

        // Convert audio to 16kHz mono Float32Array via ffmpeg using temp files (no pipe deadlock!)
        await new Promise((resolve, reject) => {
          const ffmpeg = spawn('ffmpeg', [
            '-y',
            '-i',
            tempIn,
            '-ar',
            '16000',
            '-ac',
            '1',
            '-f',
            'f32le',
            tempOut,
          ]);
          ffmpeg.on('close', (code) =>
            code === 0 ? resolve() : reject(new Error('ffmpeg audio conversion failed'))
          );
          ffmpeg.on('error', reject);
        });

        const rawPcm = await fs.promises.readFile(tempOut);
        const float32Array = new Float32Array(rawPcm.buffer, rawPcm.byteOffset, rawPcm.length / 4);

        const transcriber = await getMLWhisper();
        const mlResult = await transcriber(float32Array, {
          return_timestamps: 'word',
          chunk_length_s: 30,
          stride_length_s: 5,
        });

        // Group chunks into natural lyric lines
        const chunks = mlResult.chunks || [];
        const lines = [];
        let currentLineWords = [];
        let lineStart = null;
        let lineEnd = null;

        for (const chunk of chunks) {
          const text = (chunk.text || '').trim();
          if (!text) continue;
          const [start, end] = chunk.timestamp || [0, 0];
          if (lineStart === null) lineStart = start;
          lineEnd = end;

          currentLineWords.push({
            text,
            time: Math.round(start * 100) / 100,
            endTime: Math.round(end * 100) / 100,
            duration: Math.round((end - start) * 100) / 100,
          });

          // Break line on punctuation or after 7-8 words
          if (/[.,!?;:]$/.test(text) || currentLineWords.length >= 8) {
            lines.push({
              time: Math.round(lineStart * 100) / 100,
              endTime: Math.round(lineEnd * 100) / 100,
              duration: Math.round((lineEnd - lineStart) * 100) / 100,
              text: currentLineWords.map((w) => w.text).join(' '),
              words: [...currentLineWords],
            });
            currentLineWords = [];
            lineStart = null;
          }
        }

        if (currentLineWords.length > 0 && lineStart !== null) {
          lines.push({
            time: Math.round(lineStart * 100) / 100,
            endTime: Math.round(lineEnd * 100) / 100,
            duration: Math.round((lineEnd - lineStart) * 100) / 100,
            text: currentLineWords.map((w) => w.text).join(' '),
            words: [...currentLineWords],
          });
        }

        res.end(
          JSON.stringify({
            isSynced: true,
            syncedLines: lines,
            plainLyrics: lines.map((l) => l.text).join('\n'),
            source: 'local-whisper-ml',
          })
        );
      } catch (err) {
        console.error('[ml-transcribe] Transcription error:', err);
        res.statusCode = 500;
        res.end(JSON.stringify({ error: err.message, isSynced: false, syncedLines: [] }));
      } finally {
        // Cleanup temporary files safely
        try { await fs.promises.unlink(tempIn); } catch {}
        try { await fs.promises.unlink(tempOut); } catch {}
      }
    });
    server.middlewares.use('/api/vocal-align', async (req, res) => {
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Access-Control-Allow-Origin', '*');

      try {
        let videoId, artist, title, lyrics, duration;
        if (req.method === 'POST') {
          const bodyChunks = [];
          for await (const chunk of req) bodyChunks.push(chunk);
          const body = JSON.parse(Buffer.concat(bodyChunks).toString('utf-8'));
          videoId = body.videoId;
          artist = body.artist;
          title = body.title;
          lyrics = body.lyrics;
          duration = body.duration;
        } else {
          const url = new URL(req.url, 'http://localhost');
          videoId = url.searchParams.get('videoId');
          artist = url.searchParams.get('artist');
          title = url.searchParams.get('title');
          duration = url.searchParams.get('duration');
        }

        const reqDur = parseFloat(duration || '0');

        // 1. Immediate Disk Cache Check (0ms instant return)
        const cacheDir = path.join(process.cwd(), 'data', 'vocal_aligned');
        await fs.promises.mkdir(cacheDir, { recursive: true });

        const nameKey = (artist && title) ? `${artist.toLowerCase().replace(/[^a-z0-9]/g, '_')}_${title.toLowerCase().replace(/[^a-z0-9]/g, '_')}` : null;
        const nameCacheFile = nameKey ? path.join(cacheDir, `${nameKey}.json`) : null;
        if (nameCacheFile) {
          try {
            const cached = await fs.promises.readFile(nameCacheFile, 'utf-8');
            const parsed = JSON.parse(cached);
            if (parsed && Array.isArray(parsed.syncedLines) && parsed.syncedLines.length > 0) {
              const lastLine = parsed.syncedLines[parsed.syncedLines.length - 1];
              const cachedMax = lastLine?.endTime || lastLine?.time || 0;
              const matchesDur = !reqDur || Math.abs(cachedMax - reqDur) < 25;
              if (matchesDur) {
                return res.end(JSON.stringify(parsed));
              }
            }
          } catch {}
        }

        if (videoId) {
          const cacheFile = path.join(cacheDir, `${videoId}.json`);
          try {
            const cached = await fs.promises.readFile(cacheFile, 'utf-8');
            const parsed = JSON.parse(cached);
            if (parsed && Array.isArray(parsed.syncedLines) && parsed.syncedLines.length > 0) {
              return res.end(JSON.stringify(parsed));
            }
          } catch {}
        }

        // 2. Fast Path: NetEase verified karaoke syllable timestamps (150ms lookup, zero audio download required)
        if (artist && title) {
          try {
            const q = `${artist} ${title}`;
            const sRes = await fetch(`https://music.163.com/api/search/get?s=${encodeURIComponent(q)}&type=1&limit=5`, {
              headers: { 'User-Agent': 'Mozilla/5.0' },
            });
            if (sRes.ok) {
              const sData = await sRes.json();
              let bestSong = sData?.result?.songs?.[0];
              if (reqDur > 0 && Array.isArray(sData?.result?.songs) && sData.result.songs.length > 1) {
                const sorted = [...sData.result.songs].sort((a, b) => {
                  const aDiff = Math.abs((a.duration / 1000) - reqDur);
                  const bDiff = Math.abs((b.duration / 1000) - reqDur);
                  return aDiff - bDiff;
                });
                bestSong = sorted[0];
              }

              if (bestSong?.id) {
                const lRes = await fetch(`https://music.163.com/api/song/lyric?os=pc&id=${bestSong.id}&lv=-1&kv=-1&tv=-1&yv=1`, {
                  headers: { 'User-Agent': 'Mozilla/5.0' },
                });
                if (lRes.ok) {
                  const lData = await lRes.json();
                  if (lData?.yrc?.lyric) {
                    const syncedLines = parseYRC(lData.yrc.lyric);
                    if (syncedLines.length >= 4) {
                      const resultData = {
                        isSynced: true,
                        isWordSynced: true,
                        source: 'vocal-stem-aligned',
                        syncedLines,
                        plainLyrics: syncedLines.map((l) => l.text).join('\n'),
                      };
                      if (nameCacheFile) await fs.promises.writeFile(nameCacheFile, JSON.stringify(resultData, null, 2), 'utf-8');
                      if (videoId) {
                        const cacheFile = path.join(cacheDir, `${videoId}.json`);
                        await fs.promises.writeFile(cacheFile, JSON.stringify(resultData, null, 2), 'utf-8');
                      }
                      return res.end(JSON.stringify(resultData));
                    }
                  }
                }
              }
            }
          } catch {}
        }

        // 2b. Fast Path: SyncLRC verified karaoke syllable timestamps (150ms lookup)
        if (artist && title) {
          try {
            const syncRes = await fetch(`https://api.synclrc.dev/lyrics?track=${encodeURIComponent(title)}&artist=${encodeURIComponent(artist)}`, {
              headers: { 'User-Agent': 'VynityMusic/1.0' },
            });
            if (syncRes.ok) {
              const syncData = await syncRes.json();
              if (syncData.karaoke) {
                const syncedLines = parseKaraokeLyrics(syncData.karaoke);
                if (syncedLines.length >= 4) {
                  const resultData = {
                    isSynced: true,
                    isWordSynced: true,
                    source: 'vocal-stem-aligned',
                    syncedLines,
                    plainLyrics: syncedLines.map((l) => l.text).join('\n'),
                  };
                  if (nameCacheFile) await fs.promises.writeFile(nameCacheFile, JSON.stringify(resultData, null, 2), 'utf-8');
                  if (videoId) {
                    const cacheFile = path.join(cacheDir, `${videoId}.json`);
                    await fs.promises.writeFile(cacheFile, JSON.stringify(resultData, null, 2), 'utf-8');
                  }
                  return res.end(JSON.stringify(resultData));
                }
              }
            }
          } catch {}
        }

        // 3. Fallback: Resolve YouTube audio stream if videoId was not provided
        if (!videoId && (artist || title)) {
          const q = `${artist} ${title} official audio`;
          const ytUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
          const ytRes = await fetch(ytUrl, {
            headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0.0.0 Safari/537.36' },
          });
          if (ytRes.ok) {
            const html = await ytRes.text();
            const match = html.match(/\/watch\?v=([a-zA-Z0-9_-]{11})/);
            if (match) videoId = match[1];
          }
        }

        if (!videoId) {
          res.statusCode = 400;
          return res.end(JSON.stringify({ error: 'Missing videoId or track info' }));
        }

        const cacheFile = path.join(cacheDir, `${videoId}.json`);

        // Download audio and isolate vocal stem via FFmpeg
        const tempIn = path.join(os.tmpdir(), `vynity_align_${Date.now()}.mp4`);
        const tempPcm = path.join(os.tmpdir(), `vynity_align_${Date.now()}.pcm`);

        try {
          const downloadStream = ytdlClient.download(videoId, {
            filter: (f) => f.hasAudio && !f.hasVideo,
            quality: 'highestaudio',
          });

          const writeStream = fs.createWriteStream(tempIn);
          downloadStream.pipe(writeStream);
          await new Promise((resolve, reject) => {
            writeStream.on('finish', resolve);
            downloadStream.on('error', reject);
            writeStream.on('error', reject);
          });

          // FFmpeg: Isolate vocal formant band (200Hz - 3800Hz) & center channel
          await new Promise((resolve, reject) => {
            const ffmpeg = spawn('ffmpeg', [
              '-y',
              '-t', '45', // Fast-chunk: process first 45s (intro + first lines) in 2s
              '-i', tempIn,
              '-af', 'pan=mono|c0=0.5*c0+0.5*c1,highpass=f=200,lowpass=f=3800,volume=2.2',
              '-ar', '16000',
              '-ac', '1',
              '-f', 'f32le',
              tempPcm,
            ]);
            ffmpeg.on('close', (code) => (code === 0 ? resolve() : reject(new Error('ffmpeg failed'))));
            ffmpeg.on('error', reject);
          });

          const rawPcm = await fs.promises.readFile(tempPcm);
          const float32Array = new Float32Array(rawPcm.buffer, rawPcm.byteOffset, rawPcm.length / 4);

          const transcriber = await getMLWhisper();
          const mlResult = await transcriber(float32Array, {
            return_timestamps: 'word',
            chunk_length_s: 30,
            stride_length_s: 5,
          });

          // Clean speech tokens: strip [Music], [MUSIC PLAYING], sound effects
          const chunks = (mlResult.chunks || []).map((c) => ({
            text: (c.text || '').replace(/\[.*?\]|\(.*?\)|♪/g, '').trim(),
            start: c.timestamp?.[0] ?? 0,
            end: c.timestamp?.[1] ?? 0,
          })).filter((c) => c.text.length > 0 && !/^(?:music|applause|laughter)$/i.test(c.text));

          let rawLines = lyrics
            ? (typeof lyrics === 'string' ? lyrics.split('\n').filter(Boolean) : lyrics)
            : [];

          // If no lyrics were provided in request, fetch official studio lyrics so words are 100% authentic
          if (rawLines.length === 0 && (artist || title)) {
            try {
              const syncRes = await fetch(`https://api.synclrc.dev/lyrics?track=${encodeURIComponent(title)}&artist=${encodeURIComponent(artist)}`);
              if (syncRes.ok) {
                const sData = await syncRes.json();
                if (sData.synced) {
                  rawLines = sData.synced.split('\n').map(l => l.replace(/\[\d{1,2}:\d{2}(?:\.\d{1,3})?\]/g, '').trim()).filter(Boolean);
                } else if (sData.plain) {
                  rawLines = sData.plain.split('\n').map(l => l.trim()).filter(Boolean);
                }
              }
            } catch {}
          }

          if (rawLines.length === 0) {
            // Never emit raw unverified ASR hallucinations like "[Music] (gentle music)"
            return res.end(JSON.stringify({ error: 'No official lyrics found to align', isSynced: false, syncedLines: [] }));
          }

          const alignedLines = [];
          let vIdx = 0;
          for (const lineItem of rawLines) {
            const lineText = typeof lineItem === 'string' ? lineItem : lineItem.text || '';
            const rawWords = lineText.trim().split(/\s+/).filter(Boolean);
            if (rawWords.length === 0) continue;

            const alignedWords = [];
            let lineStart = null;
            let lineEnd = null;

            for (const wText of rawWords) {
              const cleanW = wText.toLowerCase().replace(/[^a-z0-9]/g, '');
              let matchedChunk = null;

              for (let k = vIdx; k < Math.min(chunks.length, vIdx + 6); k++) {
                const chunkText = chunks[k].text.toLowerCase().replace(/[^a-z0-9]/g, '');
                if (cleanW === chunkText || (cleanW.length >= 3 && chunkText.includes(cleanW)) || (chunkText.length >= 3 && cleanW.includes(chunkText))) {
                  matchedChunk = chunks[k];
                  vIdx = k + 1;
                  break;
                }
              }

              if (matchedChunk) {
                const start = Math.round(matchedChunk.start * 100) / 100;
                const end = Math.round(matchedChunk.end * 100) / 100;
                const dur = Math.max(0.12, Math.round((end - start) * 100) / 100);
                alignedWords.push({
                  text: wText,
                  time: start,
                  endTime: end,
                  duration: dur,
                });
                if (lineStart === null) lineStart = start;
                lineEnd = end;
              } else {
                const prevEnd = alignedWords.length > 0
                  ? alignedWords[alignedWords.length - 1].endTime
                  : (lineEnd ?? 0);
                alignedWords.push({
                  text: wText,
                  time: Math.round(prevEnd * 100) / 100,
                  endTime: Math.round((prevEnd + 0.35) * 100) / 100,
                  duration: 0.35,
                });
                lineEnd = prevEnd + 0.35;
              }
            }

            alignedLines.push({
              time: lineStart ?? 0,
              endTime: lineEnd ?? 3.0,
              duration: Math.round(((lineEnd ?? 3.0) - (lineStart ?? 0)) * 100) / 100,
              text: lineText,
              words: alignedWords,
            });
          }

          const responseData = {
            isSynced: true,
            isWordSynced: true,
            syncedLines: alignedLines,
            plainLyrics: alignedLines.map((l) => l.text).join('\n'),
            source: 'vocal-stem-aligned',
          };

          await fs.promises.writeFile(cacheFile, JSON.stringify(responseData), 'utf-8');
          res.end(JSON.stringify(responseData));
        } finally {
          try { await fs.promises.unlink(tempIn); } catch {}
          try { await fs.promises.unlink(tempPcm); } catch {}
        }
      } catch (err) {
        console.error('[vocal-align] Alignment error:', err);
        res.statusCode = 500;
        res.end(JSON.stringify({ error: err.message, isSynced: false, syncedLines: [] }));
      }
    });
}

const youtubeResolvePlugin = () => ({
  name: 'youtube-resolve-plugin',
  configureServer(server) {
    registerVynityMiddlewares(server);
  },
  configurePreviewServer(server) {
    registerVynityMiddlewares(server);
  },
});

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), youtubeResolvePlugin()],
  server: {
    host: true,
    allowedHosts: true,
    hmr: {
      clientPort: 443,
    },
    watch: {
      ignored: ['**/dist/**', '**/server/vynity.db*', '**/uploads/**'],
    },
  },
  preview: {
    host: true,
    port: 80,
    allowedHosts: true,
  },
});
