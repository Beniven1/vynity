import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const DB_DIR = path.dirname(__filename);
if (!fs.existsSync(DB_DIR)) {
  fs.mkdirSync(DB_DIR, { recursive: true });
}

const DB_PATH = path.join(DB_DIR, 'vynity.db');

export const db = new DatabaseSync(DB_PATH);

// Initialize schema
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT UNIQUE NOT NULL COLLATE NOCASE,
    display_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    avatar_color TEXT DEFAULT '#ffffff',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS play_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT NOT NULL,
    track_id TEXT NOT NULL,
    track_title TEXT NOT NULL,
    artist_name TEXT NOT NULL,
    cover_url TEXT,
    duration INTEGER DEFAULT 0,
    played_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS user_dna (
    user_id TEXT PRIMARY KEY,
    dna_data TEXT NOT NULL,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS playlists (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT,
    cover_url TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS playlist_tracks (
    playlist_id TEXT NOT NULL,
    track_id TEXT NOT NULL,
    track_data TEXT NOT NULL,
    position INTEGER DEFAULT 0,
    added_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (playlist_id, track_id),
    FOREIGN KEY (playlist_id) REFERENCES playlists(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS liked_tracks (
    user_id TEXT NOT NULL,
    track_id TEXT NOT NULL,
    track_data TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, track_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS artist_tracks (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    title TEXT NOT NULL,
    artist_name TEXT NOT NULL,
    album_name TEXT,
    cover_url TEXT,
    audio_url TEXT NOT NULL,
    lyrics TEXT,
    bpm INTEGER,
    musical_key TEXT,
    vibe TEXT,
    duration INTEGER DEFAULT 0,
    play_count INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS friends (
    user_id TEXT NOT NULL,
    friend_id TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, friend_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (friend_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sender_id TEXT NOT NULL,
    recipient_id TEXT NOT NULL,
    content TEXT NOT NULL,
    track_share_data TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    read_at DATETIME,
    FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (recipient_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS user_followed_artists (
    user_id TEXT NOT NULL,
    artist_name TEXT NOT NULL COLLATE NOCASE,
    artist_id TEXT,
    photo_url TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, artist_name),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS verified_artists (
    artist_name TEXT PRIMARY KEY COLLATE NOCASE,
    user_id TEXT,
    spotify_id TEXT,
    bio TEXT,
    photo_url TEXT,
    hidden_albums TEXT,
    pinned_albums TEXT,
    verified_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS resolved_track_sources (
    lookup_key TEXT PRIMARY KEY,
    video_id TEXT NOT NULL,
    all_ids_json TEXT,
    sc_url TEXT,
    duration INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_resolved_sources_key ON resolved_track_sources(lookup_key);

  CREATE TABLE IF NOT EXISTS direct_stream_urls (
    video_id TEXT PRIMARY KEY,
    direct_url TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_stream_urls_expires ON direct_stream_urls(expires_at);

  CREATE TABLE IF NOT EXISTS search_cache (
    query TEXT PRIMARY KEY COLLATE NOCASE,
    results_json TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    hit_count INTEGER DEFAULT 1
  );
  CREATE INDEX IF NOT EXISTS idx_search_cache_q ON search_cache(query);

  CREATE TABLE IF NOT EXISTS search_intent_clicks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    query TEXT NOT NULL COLLATE NOCASE,
    track_id TEXT NOT NULL,
    track_title TEXT NOT NULL,
    artist_name TEXT NOT NULL,
    click_count INTEGER DEFAULT 1,
    last_clicked_at INTEGER NOT NULL,
    UNIQUE(query, track_id)
  );
  CREATE INDEX IF NOT EXISTS idx_search_intent_q ON search_intent_clicks(query);

  CREATE TABLE IF NOT EXISTS track_reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    track_id TEXT NOT NULL,
    track_title TEXT NOT NULL,
    artist_name TEXT NOT NULL,
    category TEXT NOT NULL,
    notes TEXT,
    user_id TEXT,
    device_id TEXT,
    reported_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    status TEXT DEFAULT 'pending'
  );
  CREATE INDEX IF NOT EXISTS idx_track_reports_track ON track_reports(track_id);
  CREATE INDEX IF NOT EXISTS idx_track_reports_user ON track_reports(user_id);

  CREATE TABLE IF NOT EXISTS artist_products (
    id TEXT PRIMARY KEY,
    artist_name TEXT NOT NULL COLLATE NOCASE,
    user_id TEXT,
    title TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'merch',
    price REAL NOT NULL DEFAULT 0.00,
    currency TEXT DEFAULT 'USD',
    image_url TEXT,
    description TEXT,
    buy_url TEXT,
    in_stock INTEGER DEFAULT 1,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_artist_products_artist ON artist_products(artist_name);
`);

// Safe migrations for newly added columns
try { db.exec(`ALTER TABLE users ADD COLUMN avatar_url TEXT;`); } catch {}
try { db.exec(`ALTER TABLE users ADD COLUMN bio TEXT;`); } catch {}
try { db.exec(`ALTER TABLE users ADD COLUMN is_verified INTEGER DEFAULT 0;`); } catch {}
try { db.exec(`ALTER TABLE users ADD COLUMN is_artist INTEGER DEFAULT 0;`); } catch {}
try { db.exec(`ALTER TABLE users ADD COLUMN current_listening TEXT;`); } catch {}
try { db.exec(`ALTER TABLE users ADD COLUMN spotify_id TEXT;`); } catch {}
try { db.exec(`ALTER TABLE users ADD COLUMN spotify_access_token TEXT;`); } catch {}
try { db.exec(`ALTER TABLE users ADD COLUMN spotify_refresh_token TEXT;`); } catch {}
try { db.exec(`ALTER TABLE users ADD COLUMN spotify_token_expires_at INTEGER;`); } catch {}
try { db.exec(`ALTER TABLE users ADD COLUMN google_id TEXT;`); } catch {}
try { db.exec(`ALTER TABLE users ADD COLUMN google_access_token TEXT;`); } catch {}
try { db.exec(`ALTER TABLE users ADD COLUMN google_refresh_token TEXT;`); } catch {}
try { db.exec(`ALTER TABLE playlists ADD COLUMN is_public INTEGER DEFAULT 0;`); } catch {}
try { db.exec(`ALTER TABLE playlists ADD COLUMN visibility TEXT DEFAULT 'private';`); } catch {}
try { db.exec(`UPDATE playlists SET visibility = 'public' WHERE is_public = 1 AND (visibility IS NULL OR visibility = '');`); } catch {}
try { db.exec(`UPDATE playlists SET visibility = 'private' WHERE (is_public = 0 OR is_public IS NULL) AND (visibility IS NULL OR visibility = '');`); } catch {}
try { db.exec(`ALTER TABLE resolved_track_sources ADD COLUMN stream_urls_json TEXT;`); } catch {}
try { db.exec(`ALTER TABLE resolved_track_sources ADD COLUMN expires_at INTEGER;`); } catch {}
try { db.exec(`ALTER TABLE resolved_track_sources ADD COLUMN primary_stream_url TEXT;`); } catch {}
try { db.exec(`ALTER TABLE resolved_track_sources ADD COLUMN source TEXT;`); } catch {}
try { db.exec(`CREATE INDEX IF NOT EXISTS idx_resolved_sources_expires ON resolved_track_sources(expires_at);`); } catch {}

export function getCachedTrackSource(lookupKey) {
  if (!lookupKey) return null;
  try {
    const row = db.prepare(`
      SELECT video_id, all_ids_json, sc_url, duration, stream_urls_json, expires_at, primary_stream_url, source
      FROM resolved_track_sources
      WHERE lookup_key = ?
    `).get(lookupKey.toLowerCase().trim());
    if (!row) return null;

    // Reject corrupt / placeholder video IDs
    if (!row.video_id || row.video_id.includes(':::') || row.video_id.includes(' ')) {
      return null;
    }

    let streams = [];
    if (row.stream_urls_json) {
      try { streams = JSON.parse(row.stream_urls_json); } catch {}
    }
    return {
      videoId: row.video_id,
      allIds: row.all_ids_json ? JSON.parse(row.all_ids_json) : [row.video_id],
      scUrl: row.sc_url,
      duration: row.duration,
      streams,
      primaryStreamUrl: row.primary_stream_url || streams?.[0]?.url || null,
      expiresAt: row.expires_at || 0,
      source: row.source || streams?.[0]?.source || 'youtube',
    };
  } catch {
    return null;
  }
}

export function getCachedResolvedStream(lookupKey) {
  if (!lookupKey) return null;
  try {
    const row = db.prepare(`
      SELECT video_id, all_ids_json, sc_url, duration, stream_urls_json, expires_at, primary_stream_url, source
      FROM resolved_track_sources
      WHERE lookup_key = ?
    `).get(lookupKey.toLowerCase().trim());
    if (!row) return null;

    // Clean placeholder video IDs
    if (row.video_id && (row.video_id.includes(':::') || row.video_id.includes(' '))) {
      row.video_id = null;
    }

    const now = Date.now();
    // Validate expiration
    if (row.expires_at && now >= row.expires_at) {
      return null;
    }
    let streams = [];
    if (row.stream_urls_json) {
      try { streams = JSON.parse(row.stream_urls_json); } catch {}
    }
    if ((!streams || streams.length === 0) && row.primary_stream_url) {
      streams = [{
        url: row.primary_stream_url,
        source: row.source || 'youtube',
        mimeType: 'audio/mp4',
        expiresAt: row.expires_at || (now + 3 * 3600 * 1000),
      }];
    }

    // Filter out unplayable .m3u8 HLS streams from being returned as primary audio stream
    streams = (streams || []).filter((s) => {
      const u = s?.url || s?.streamUrl || '';
      return !u.includes('.m3u8') && !u.includes('dzcdn.net') && !u.includes('/preview/');
    });

    if (streams.length === 0 && !row.video_id) return null;

    return {
      videoId: row.video_id,
      allIds: row.all_ids_json ? JSON.parse(row.all_ids_json) : (row.video_id ? [row.video_id] : []),
      scUrl: row.sc_url,
      duration: row.duration,
      streams,
      primaryStreamUrl: streams[0]?.url || row.primary_stream_url || null,
      expiresAt: row.expires_at || 0,
      source: streams[0]?.source || row.source || 'youtube',
    };
  } catch {
    return null;
  }
}

export function saveCachedResolvedStream(lookupKey, {
  videoId = '',
  allIds = [],
  scUrl = null,
  duration = 0,
  streams = [],
  primaryStreamUrl = '',
  expiresAt = 0,
  source = '',
} = {}) {
  if (!lookupKey) return false;
  try {
    const cleanKey = lookupKey.toLowerCase().trim();
    const primaryUrl = primaryStreamUrl || streams?.[0]?.url || '';
    const mainSource = source || streams?.[0]?.source || 'youtube';
    const cleanExpires = expiresAt || (Date.now() + 4 * 3600 * 1000);

    const stmt = db.prepare(`
      INSERT OR REPLACE INTO resolved_track_sources
        (lookup_key, video_id, all_ids_json, sc_url, duration, stream_urls_json, expires_at, primary_stream_url, source)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      cleanKey,
      videoId || cleanKey,
      JSON.stringify(allIds || []),
      scUrl || null,
      duration || 0,
      JSON.stringify(streams || []),
      cleanExpires,
      primaryUrl,
      mainSource
    );

    if (videoId && primaryUrl) {
      saveCachedStreamUrl(videoId, primaryUrl, Math.max(1000, cleanExpires - Date.now()));
    }
    return true;
  } catch (err) {
    console.warn('[DB] saveCachedResolvedStream error:', err.message);
    return false;
  }
}

export function saveCachedTrackSource(lookupKey, videoId, allIds = [], scUrl = null, duration = 0) {
  if (!lookupKey || !videoId) return false;
  try {
    const existing = getCachedResolvedStream(lookupKey);
    const stmt = db.prepare(`
      INSERT OR REPLACE INTO resolved_track_sources (lookup_key, video_id, all_ids_json, sc_url, duration, stream_urls_json, expires_at, primary_stream_url, source)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(
      lookupKey.toLowerCase().trim(),
      videoId,
      JSON.stringify(allIds),
      scUrl,
      duration,
      existing ? JSON.stringify(existing.streams) : null,
      existing ? existing.expiresAt : null,
      existing ? existing.primaryStreamUrl : null,
      existing ? existing.source : null
    );
    return true;
  } catch (err) {
    return false;
  }
}

export function getCachedStreamUrl(videoId) {
  if (!videoId) return null;
  try {
    const row = db.prepare('SELECT direct_url, expires_at FROM direct_stream_urls WHERE video_id = ?').get(videoId);
    if (!row) return null;
    if (Date.now() >= row.expires_at) return null;
    return row.direct_url;
  } catch (err) {
    return null;
  }
}

export function saveCachedStreamUrl(videoId, directUrl, ttlMs = 3 * 3600 * 1000) {
  if (!videoId || !directUrl) return false;
  try {
    const expiresAt = Date.now() + ttlMs;
    db.prepare('INSERT OR REPLACE INTO direct_stream_urls (video_id, direct_url, expires_at) VALUES (?, ?, ?)').run(videoId, directUrl, expiresAt);
    return true;
  } catch (err) {
    return false;
  }
}

// ── Search Engine Level Intent & Caching Database APIs ──

export function getCachedSearchResults(query) {
  if (!query) return null;
  const clean = query.trim().toLowerCase();
  try {
    const row = db.prepare('SELECT results_json, created_at, hit_count FROM search_cache WHERE query = ?').get(clean);
    if (!row) return null;
    const now = Date.now();
    // 24 hour TTL for cached search results
    if (now - row.created_at > 24 * 3600 * 1000) {
      return null;
    }
    db.prepare('UPDATE search_cache SET hit_count = hit_count + 1 WHERE query = ?').run(clean);
    return JSON.parse(row.results_json);
  } catch {
    return null;
  }
}

export function saveCachedSearchResults(query, results) {
  if (!query || !Array.isArray(results) || results.length === 0) return false;
  const clean = query.trim().toLowerCase();
  try {
    const stmt = db.prepare(`
      INSERT OR REPLACE INTO search_cache (query, results_json, created_at, hit_count)
      VALUES (?, ?, ?, COALESCE((SELECT hit_count + 1 FROM search_cache WHERE query = ?), 1))
    `);
    stmt.run(clean, JSON.stringify(results), Date.now(), clean);
    return true;
  } catch {
    return false;
  }
}

export function recordSearchIntentClick(query, trackId, title = '', artist = '') {
  if (!query || !trackId) return false;
  const cleanQ = query.trim().toLowerCase();
  const cleanTitle = (title || '').trim();
  const cleanArtist = (artist || '').trim();
  const now = Date.now();
  try {
    const stmt = db.prepare(`
      INSERT INTO search_intent_clicks (query, track_id, track_title, artist_name, click_count, last_clicked_at)
      VALUES (?, ?, ?, ?, 1, ?)
      ON CONFLICT(query, track_id) DO UPDATE SET
        click_count = click_count + 1,
        last_clicked_at = ?
    `);
    stmt.run(cleanQ, trackId, cleanTitle, cleanArtist, now, now);
    return true;
  } catch {
    return false;
  }
}

export function getSearchIntentClicks(query) {
  if (!query) return new Map();
  const cleanQ = query.trim().toLowerCase();
  const map = new Map();
  try {
    const rows = db.prepare('SELECT track_id, track_title, artist_name, click_count FROM search_intent_clicks WHERE query = ?').all(cleanQ);
    for (const r of rows) {
      map.set(r.track_id, r.click_count);
      const titleKey = `${(r.track_title || '').toLowerCase().trim()}:::${(r.artist_name || '').toLowerCase().trim()}`;
      if (titleKey !== ':::') {
        map.set(titleKey, r.click_count);
      }
    }
  } catch {}
  return map;
}

console.log('[Vynity DB] SQLite database initialized at:', DB_PATH);
