import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { db } from './db.js';
import { createSession } from './auth.js';

export function getEnv(key) {
  if (process.env[key]) return process.env[key];
  try {
    const envPath = path.resolve(process.cwd(), '.env');
    if (fs.existsSync(envPath)) {
      const content = fs.readFileSync(envPath, 'utf8');
      for (const line of content.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const [k, ...v] = trimmed.split('=');
        if (k && k.trim() === key) {
          return v.join('=').trim().replace(/^["']|["']$/g, '');
        }
      }
    }
  } catch {}
  return null;
}

export function saveGoogleCredentials(clientId, clientSecret) {
  const cleanId = (clientId || '').trim();
  const cleanSecret = (clientSecret || '').trim();

  if (!cleanId || !cleanSecret) {
    throw new Error('Both Google Client ID and Client Secret are required');
  }

  process.env.GOOGLE_CLIENT_ID = cleanId;
  process.env.GOOGLE_CLIENT_SECRET = cleanSecret;

  const envPath = path.resolve(process.cwd(), '.env');
  let currentContent = '';
  try {
    if (fs.existsSync(envPath)) {
      currentContent = fs.readFileSync(envPath, 'utf8');
    }
  } catch {}

  const lines = currentContent.split('\n');
  let idUpdated = false;
  let secretUpdated = false;

  const updatedLines = lines.map((l) => {
    if (l.trim().startsWith('GOOGLE_CLIENT_ID=')) {
      idUpdated = true;
      return `GOOGLE_CLIENT_ID=${cleanId}`;
    }
    if (l.trim().startsWith('GOOGLE_CLIENT_SECRET=')) {
      secretUpdated = true;
      return `GOOGLE_CLIENT_SECRET=${cleanSecret}`;
    }
    return l;
  });

  if (!idUpdated) updatedLines.push(`GOOGLE_CLIENT_ID=${cleanId}`);
  if (!secretUpdated) updatedLines.push(`GOOGLE_CLIENT_SECRET=${cleanSecret}`);

  fs.writeFileSync(envPath, updatedLines.filter(Boolean).join('\n') + '\n', 'utf8');
  return true;
}

export function isGoogleConfigured() {
  const id = getEnv('GOOGLE_CLIENT_ID');
  const secret = getEnv('GOOGLE_CLIENT_SECRET');
  return Boolean(id && secret);
}

export function getGoogleAuthUrl(origin, state) {
  const clientId = getEnv('GOOGLE_CLIENT_ID');
  if (!clientId) throw new Error('GOOGLE_CLIENT_ID is not configured');

  const redirectUri = `${origin}/api/auth/google/callback`;
  const scopes = [
    'openid',
    'https://www.googleapis.com/auth/userinfo.profile',
    'https://www.googleapis.com/auth/userinfo.email',
    'https://www.googleapis.com/auth/youtube.readonly',
  ].join(' ');

  const params = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: redirectUri,
    scope: scopes,
    state,
    access_type: 'offline',
    prompt: 'consent',
  });

  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export async function exchangeGoogleCode(code, origin) {
  const clientId = getEnv('GOOGLE_CLIENT_ID');
  const clientSecret = getEnv('GOOGLE_CLIENT_SECRET');
  const redirectUri = `${origin}/api/auth/google/callback`;

  const body = new URLSearchParams({
    code,
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: redirectUri,
    grant_type: 'authorization_code',
  });

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Google token exchange failed: ${txt}`);
  }

  return await res.json();
}

export async function fetchGoogleUserData(accessToken) {
  // 1. User Profile
  const profileRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!profileRes.ok) {
    throw new Error('Failed to fetch Google profile');
  }
  const profile = await profileRes.json();

  // 2. Fetch YouTube Playlists (if youtube.readonly granted)
  const ytPlaylists = [];
  try {
    const ytRes = await fetch(
      'https://www.googleapis.com/youtube/v3/playlists?part=snippet,contentDetails&mine=true&maxResults=50',
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );
    if (ytRes.ok) {
      const ytData = await ytRes.json();
      if (Array.isArray(ytData.items)) {
        for (const item of ytData.items) {
          const snippet = item.snippet || {};
          ytPlaylists.push({
            id: item.id,
            title: snippet.title || 'YouTube Playlist',
            description: snippet.description || '',
            thumbnail:
              snippet.thumbnails?.high?.url ||
              snippet.thumbnails?.medium?.url ||
              snippet.thumbnails?.default?.url ||
              null,
            itemCount: item.contentDetails?.itemCount || 0,
          });
        }
      }
    }
  } catch (err) {
    console.warn('YouTube playlist fetch skipped or not granted:', err.message);
  }

  return {
    profile: {
      id: profile.sub,
      email: profile.email,
      name: profile.name || profile.given_name || 'Google User',
      picture: profile.picture || null,
    },
    playlists: ytPlaylists,
  };
}

export function syncGoogleUserToDatabase({
  profile,
  playlists = [],
  accessToken,
  refreshToken,
  existingUserId = null,
}) {
  let user = null;

  if (existingUserId) {
    user = db.prepare('SELECT * FROM users WHERE id = ?').get(existingUserId);
  }

  if (!user && profile.id) {
    user = db.prepare('SELECT * FROM users WHERE google_id = ?').get(profile.id);
  }

  if (!user && profile.email) {
    const rawUsername = profile.email.split('@')[0].toLowerCase().replace(/[^a-z0-9_]/g, '');
    user = db.prepare('SELECT * FROM users WHERE username = ?').get(rawUsername);
  }

  const avatarUrl = profile.picture || null;
  const displayName = profile.name || 'Google Listener';

  if (user) {
    db.prepare(`
      UPDATE users
      SET google_id = COALESCE(?, google_id),
          google_access_token = COALESCE(?, google_access_token),
          google_refresh_token = COALESCE(?, google_refresh_token),
          avatar_url = COALESCE(avatar_url, ?),
          display_name = CASE WHEN display_name IS NULL OR display_name = username THEN ? ELSE display_name END
      WHERE id = ?
    `).run(
      profile.id,
      accessToken,
      refreshToken || null,
      avatarUrl,
      displayName,
      user.id
    );
  } else {
    const userId = `usr_${crypto.randomUUID()}`;
    const baseUsername = (profile.email ? profile.email.split('@')[0] : profile.name)
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '')
      .slice(0, 30) || 'user';
    
    let username = baseUsername;
    let suffix = 1;
    while (db.prepare('SELECT id FROM users WHERE username = ?').get(username)) {
      username = `${baseUsername}${suffix++}`;
    }

    const dummyPasswordHash = `google_oauth_${crypto.randomBytes(16).toString('hex')}`;
    const colors = ['#1db954', '#8b5cf6', '#ec4899', '#f59e0b', '#3b82f6', '#06b6d4'];
    const avatarColor = colors[Math.floor(Math.random() * colors.length)];

    db.prepare(`
      INSERT INTO users (id, username, display_name, password_hash, avatar_color, avatar_url, google_id, google_access_token, google_refresh_token)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      userId,
      username,
      displayName,
      dummyPasswordHash,
      avatarColor,
      avatarUrl,
      profile.id,
      accessToken,
      refreshToken || null
    );

    user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  }

  // Create active session
  const sessionToken = createSession(user.id);

  // Import YouTube Playlists into Vynity playlists table
  let importedPlaylistCount = 0;
  for (const pl of playlists) {
    try {
      const plId = `yt_pl_${pl.id}`;
      const existingPl = db.prepare('SELECT id FROM playlists WHERE id = ?').get(plId);
      if (!existingPl) {
        db.prepare(`
          INSERT INTO playlists (id, user_id, name, description, cover_url, visibility, is_public)
          VALUES (?, ?, ?, ?, ?, 'private', 0)
        `).run(
          plId,
          user.id,
          pl.title,
          pl.description || 'Imported from YouTube Music',
          pl.thumbnail
        );
        importedPlaylistCount++;
      }
    } catch {}
  }

  return {
    user,
    sessionToken,
    importedPlaylistCount,
  };
}
