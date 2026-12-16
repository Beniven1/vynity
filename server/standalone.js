import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { handleApiRequest } from './api.js';

const PORT = parseInt(process.env.PORT || '3001', 10);
const DIST_DIR = path.resolve(process.cwd(), 'dist');

const MIME_TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
  '.m4a': 'audio/mp4',
};

const server = http.createServer(async (req, res) => {
  // 1. CORS headers for local LAN / multi-device access
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    return res.end();
  }

  // 2. Handle API endpoints
  if (req.url.startsWith('/api/')) {
    const handled = await handleApiRequest(req, res);
    if (handled || res.writableEnded) return;
  }

  // 2b. Serve uploaded artist audio & artwork files
  if (req.url.startsWith('/uploads/')) {
    const cleanUrl = req.url.split('?')[0];
    const uploadPath = path.join(process.cwd(), 'server', cleanUrl);
    if (fs.existsSync(uploadPath) && fs.statSync(uploadPath).isFile()) {
      const ext = path.extname(uploadPath).toLowerCase();
      res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
      res.setHeader('Accept-Ranges', 'bytes');
      return fs.createReadStream(uploadPath).pipe(res);
    }
  }

  if (res.writableEnded) return;

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function injectSeoMeta(html, pathname) {
  const cleanPath = pathname.replace(/\/+$/, '') || '/';
  let title = null;
  let description = null;
  let jsonLd = null;

  if (cleanPath.startsWith('/artist/') && cleanPath.length > 8) {
    const artist = decodeURIComponent(cleanPath.slice('/artist/'.length));
    title = `${artist} — Listen on Vynity`;
    description = `Stream ${artist} on Vynity. Discover full albums, verified lyrics, and ad-free high-definition audio.`;
    jsonLd = {
      '@context': 'https://schema.org',
      '@type': 'MusicGroup',
      name: artist,
      url: `https://vynity.app${cleanPath}`,
    };
  } else if (cleanPath.startsWith('/album/') && cleanPath.length > 7) {
    const album = decodeURIComponent(cleanPath.slice('/album/'.length));
    title = `${album} — Album on Vynity`;
    description = `Listen to ${album} ad-free on Vynity.`;
    jsonLd = {
      '@context': 'https://schema.org',
      '@type': 'MusicAlbum',
      name: album,
      url: `https://vynity.app${cleanPath}`,
    };
  }

  if (!title) return html;

  let out = html.replace(/<title>.*?<\/title>/i, `<title>${escapeHtml(title)}</title>`);
  out = out.replace(
    /<meta\s+name="description"\s+content=".*?"\s*\/?>/i,
    `<meta name="description" content="${escapeHtml(description)}" />`
  );
  out = out.replace(
    /<meta\s+property="og:title"\s+content=".*?"\s*\/?>/i,
    `<meta property="og:title" content="${escapeHtml(title)}" />`
  );
  out = out.replace(
    /<meta\s+property="og:description"\s+content=".*?"\s*\/?>/i,
    `<meta property="og:description" content="${escapeHtml(description)}" />`
  );
  if (jsonLd) {
    out = out.replace(
      '</head>',
      `<script type="application/ld+json">${JSON.stringify(jsonLd)}</script>\n</head>`
    );
  }
  return out;
}

  // 3. Serve static production build if dist/ exists (Home server mode)
  if (fs.existsSync(DIST_DIR)) {
    const url = new URL(req.url, `http://localhost:${PORT}`);

    if (url.pathname === '/sitemap.xml') {
      const base = 'https://vynity.app';
      const urls = ['/', '/search', '/library', '/store', '/studio'];
      const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
        .map((u) => `  <url><loc>${base}${u}</loc></url>`)
        .join('\n')}\n</urlset>`;
      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      return res.end(xml);
    }

    let filePath = path.join(DIST_DIR, url.pathname);

    if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
      filePath = path.join(filePath, 'index.html');
    }

    if (!fs.existsSync(filePath)) {
      // SPA Fallback: serve index.html with dynamic SEO meta
      filePath = path.join(DIST_DIR, 'index.html');
    }

    if (fs.existsSync(filePath)) {
      const ext = path.extname(filePath);
      const mime = MIME_TYPES[ext] || 'application/octet-stream';
      res.setHeader('Content-Type', mime);
      if (path.basename(filePath) === 'index.html') {
        const html = fs.readFileSync(filePath, 'utf8');
        return res.end(injectSeoMeta(html, url.pathname));
      }
      return fs.createReadStream(filePath).pipe(res);
    }
  }

  res.statusCode = 404;
  res.end('Not found');
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[Vynity Server] Running on http://0.0.0.0:${PORT}`);
  console.log(`[Vynity Server] Ready for local and home server deployment.`);
});
