import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { db } from './db.js';
import { createSession } from './auth.js';
import { parseUniversalMusicUrl } from './universalImport.js';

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

export function saveSpotifyCredentials(clientId, clientSecret) {
  const cleanId = (clientId || '').trim();
  const cleanSecret = (clientSecret || '').trim();

  if (!cleanId || !cleanSecret) {
    throw new Error('Both Client ID and Client Secret are required');
  }

  process.env.SPOTIFY_CLIENT_ID = cleanId;
  process.env.SPOTIFY_CLIENT_SECRET = cleanSecret;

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
    if (l.trim().startsWith('SPOTIFY_CLIENT_ID=')) {
      idUpdated = true;
      return `SPOTIFY_CLIENT_ID=${cleanId}`;
    }
    if (l.trim().startsWith('SPOTIFY_CLIENT_SECRET=')) {
      secretUpdated = true;
      return `SPOTIFY_CLIENT_SECRET=${cleanSecret}`;
    }
    return l;
  });

  if (!idUpdated) updatedLines.push(`SPOTIFY_CLIENT_ID=${cleanId}`);
  if (!secretUpdated) updatedLines.push(`SPOTIFY_CLIENT_SECRET=${cleanSecret}`);

  fs.writeFileSync(envPath, updatedLines.filter(Boolean).join('\n') + '\n', 'utf8');
  return true;
}

export function isSpotifyConfigured() {
  const id = getEnv('SPOTIFY_CLIENT_ID');
  const secret = getEnv('SPOTIFY_CLIENT_SECRET');
  return Boolean(id && secret);
}

export function getSpotifyAuthUrl(origin, state) {
  const clientId = getEnv('SPOTIFY_CLIENT_ID');
  if (!clientId) {
    throw new Error('Spotify OAuth is not yet configured. Please provide SPOTIFY_CLIENT_ID.');
  }

  const redirectUri = `${origin}/api/auth/spotify/callback`;
  const scopes = [
    'user-read-private',
    'user-read-email',
    'playlist-read-private',
    'playlist-read-collaborative',
    'user-library-read',
    'user-follow-read',
  ].join(' ');

  const params = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: redirectUri,
    scope: scopes,
    state: state || crypto.randomBytes(16).toString('hex'),
    show_dialog: 'true',
  });

  return `https://accounts.spotify.com/authorize?${params.toString()}`;
}

export async function exchangeSpotifyCode(code, origin) {
  const clientId = getEnv('SPOTIFY_CLIENT_ID');
  const clientSecret = getEnv('SPOTIFY_CLIENT_SECRET');
  const redirectUri = `${origin}/api/auth/spotify/callback`;

  if (!clientId || !clientSecret) {
    throw new Error('Missing SPOTIFY_CLIENT_ID or SPOTIFY_CLIENT_SECRET');
  }

  const authHeader = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');

  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${authHeader}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Spotify token exchange failed (${res.status}): ${errText}`);
  }

  return await res.json();
}

export async function refreshSpotifyToken(refreshToken) {
  const clientId = getEnv('SPOTIFY_CLIENT_ID');
  const clientSecret = getEnv('SPOTIFY_CLIENT_SECRET');
  if (!clientId || !clientSecret || !refreshToken) return null;

  const authHeader = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${authHeader}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    }),
  });

  if (!res.ok) return null;
  return await res.json();
}

export async function fetchSpotifyUserData(accessToken) {
  // 1. Profile
  const profileRes = await fetch('https://api.spotify.com/v1/me', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!profileRes.ok) {
    throw new Error('Failed to fetch Spotify user profile');
  }
  const profile = await profileRes.json();

  // 2. Playlists
  let playlists = [];
  try {
    const plRes = await fetch('https://api.spotify.com/v1/me/playlists?limit=50', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (plRes.ok) {
      const plData = await plRes.json();
      playlists = plData.items || [];
    }
  } catch (err) {
    console.warn('[Spotify Sync] Playlists fetch error:', err.message);
  }

  // 3. For each playlist, fetch tracks/items (using 2026 /items endpoint with /tracks fallback)
  const detailedPlaylists = [];
  for (const pl of playlists) {
    if (!pl || !pl.id) continue;
    let tracks = [];
    try {
      let offset = 0;
      let hasMore = true;
      while (hasMore && tracks.length < 2000) {
        let res = await fetch(`https://api.spotify.com/v1/playlists/${pl.id}/items?limit=100&offset=${offset}`, {
          headers: { Authorization: `Bearer ${accessToken}` },
        });

        // Fallback to legacy /tracks if /items returns an error
        if (!res.ok) {
          res = await fetch(`https://api.spotify.com/v1/playlists/${pl.id}/tracks?limit=100&offset=${offset}`, {
            headers: { Authorization: `Bearer ${accessToken}` },
          });
        }

        if (res.ok) {
          const data = await res.json();
          const items = data.items || [];
          if (items.length === 0) {
            hasMore = false;
            break;
          }

          for (const item of items) {
            const t = item.item || item.track;
            if (!t || !t.id) continue;
            const cover =
              t.album?.images?.[0]?.url ||
              pl.images?.[0]?.url ||
              'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?auto=format&fit=crop&w=600&q=80';
            tracks.push({
              id: `spotify-${t.id}-${tracks.length}`,
              title: t.name || 'Unknown Track',
              artist: t.artists?.map((a) => a.name).join(', ') || 'Unknown Artist',
              album: t.album?.name || pl.name,
              duration: Math.round((t.duration_ms || 0) / 1000),
              cover,
              spotifyUri: t.uri,
              platform: 'spotify',
            });
          }

          if (!data.next || items.length < 100) {
            hasMore = false;
          } else {
            offset += 100;
          }
        } else {
          hasMore = false;
        }
      }
    } catch (err) {
      console.warn(`[Spotify Sync] Failed to fetch items for playlist ${pl.name}:`, err.message);
    }

    // If OAuth endpoint returned 0 tracks (e.g. 403 on third-party followed playlist), use universal public fallback
    if (tracks.length === 0) {
      try {
        const fallbackData = await parseUniversalMusicUrl(`https://open.spotify.com/playlist/${pl.id}`);
        if (fallbackData?.tracks?.length > 0) {
          tracks = fallbackData.tracks.map((t, idx) => ({
            id: t.id || `spotify-fallback-${pl.id}-${idx}`,
            title: t.title || 'Unknown Track',
            artist: t.artist || 'Unknown Artist',
            album: t.album || pl.name,
            duration: t.duration || 180,
            cover: t.cover || pl.images?.[0]?.url || 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?auto=format&fit=crop&w=600&q=80',
            spotifyUri: t.spotifyUri || null,
            platform: 'spotify',
          }));
        }
      } catch (fbErr) {
        console.warn(`[Spotify Sync] Fallback scrape failed for playlist ${pl.name}:`, fbErr.message);
      }
    }

    detailedPlaylists.push({
      id: pl.id,
      name: pl.name || 'Spotify Playlist',
      description: pl.description || '',
      cover: pl.images?.[0]?.url || null,
      tracks,
    });
  }

  // 4. Liked Songs (Saved Tracks)
  let likedTracks = [];
  try {
    const savedRes = await fetch('https://api.spotify.com/v1/me/tracks?limit=50', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (savedRes.ok) {
      const savedData = await savedRes.json();
      likedTracks = (savedData.items || [])
        .map((item, idx) => {
          const t = item.item || item.track;
          if (!t || !t.id) return null;
          return {
            id: `spotify-saved-${t.id}-${idx}`,
            title: t.name || 'Unknown Track',
            artist: t.artists?.map((a) => a.name).join(', ') || 'Unknown Artist',
            album: t.album?.name || 'Liked Songs',
            duration: Math.round((t.duration_ms || 0) / 1000),
            cover: t.album?.images?.[0]?.url,
            spotifyUri: t.uri,
            platform: 'spotify',
          };
        })
        .filter(Boolean);
    }
  } catch {}

  // 5. Followed Artists
  let followedArtists = [];
  try {
    const followRes = await fetch('https://api.spotify.com/v1/me/following?type=artist&limit=50', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (followRes.ok) {
      const followData = await followRes.json();
      followedArtists = (followData.artists?.items || []).map((a) => ({
        id: a.id,
        name: a.name,
        photo: a.images?.[0]?.url || null,
        followers: a.followers?.total || 0,
      }));
    }
  } catch (fErr) {
    console.warn('[Spotify Sync] Followed artists fetch:', fErr.message);
  }

  return {
    profile,
    playlists: detailedPlaylists,
    likedTracks,
    followedArtists,
  };
}

export function syncSpotifyUserToDatabase({
  profile,
  playlists = [],
  likedTracks = [],
  followedArtists = [],
  accessToken = null,
  refreshToken = null,
  existingUserId = null,
}) {
  const spotifyId = profile.id;
  const avatarUrl = profile.images?.[0]?.url || null;

  let targetUser = null;

  // 1. If currently signed in, link Spotify to the existing user
  if (existingUserId) {
    targetUser = db.prepare('SELECT id, username, display_name, avatar_color, avatar_url FROM users WHERE id = ?').get(existingUserId);
  }

  // 2. Otherwise find user by spotify_id
  if (!targetUser) {
    targetUser = db.prepare('SELECT id, username, display_name, avatar_color, avatar_url FROM users WHERE spotify_id = ?').get(spotifyId);
  }

  // 3. Create a new user if not found
  if (!targetUser) {
    let cleanHandle = (profile.display_name || profile.id || 'listener')
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '')
      .slice(0, 30);
    if (!cleanHandle) cleanHandle = `listener_${Date.now().toString().slice(-5)}`;

    // Ensure uniqueness
    let finalHandle = cleanHandle;
    let count = 1;
    while (db.prepare('SELECT id FROM users WHERE LOWER(TRIM(username)) = ?').get(finalHandle)) {
      finalHandle = `${cleanHandle}_${count++}`;
    }

    const userId = `usr_${crypto.randomUUID()}`;
    const dummyHash = `spotify:${crypto.randomBytes(16).toString('hex')}`;
    const avatarColor = '#10b981'; // Emerald

    db.prepare(`
      INSERT INTO users (id, username, display_name, password_hash, avatar_color, avatar_url, spotify_id, spotify_access_token, spotify_refresh_token)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      userId,
      finalHandle,
      finalHandle,
      dummyHash,
      avatarColor,
      avatarUrl,
      spotifyId,
      accessToken,
      refreshToken
    );

    targetUser = {
      id: userId,
      username: finalHandle,
      displayName: finalHandle,
      avatarColor,
      avatarUrl,
    };
  } else {
    // Update existing user with Spotify credentials & avatar
    db.prepare(`
      UPDATE users
      SET spotify_id = ?,
          spotify_access_token = ?,
          spotify_refresh_token = ?,
          avatar_url = COALESCE(?, avatar_url)
      WHERE id = ?
    `).run(spotifyId, accessToken, refreshToken, avatarUrl, targetUser.id);

    targetUser.avatarUrl = avatarUrl || targetUser.avatarUrl;
  }

  const token = createSession(targetUser.id);

  // 4. Import Playlists into SQLite
  let importedPlaylistCount = 0;
  let importedTrackCount = 0;

  for (const pl of playlists) {
    const plId = `pl_spotify_${pl.id}`;
    const existingPl = db.prepare('SELECT id FROM playlists WHERE id = ?').get(plId);

    if (!existingPl) {
      db.prepare(`
        INSERT INTO playlists (id, user_id, name, description, cover_url, visibility, is_public)
        VALUES (?, ?, ?, ?, ?, 'private', 0)
      `).run(plId, targetUser.id, pl.name, pl.description || 'Imported from Spotify', pl.cover);
      importedPlaylistCount++;
    }

    // Insert tracks
    if (Array.isArray(pl.tracks)) {
      for (let pos = 0; pos < pl.tracks.length; pos++) {
        const track = pl.tracks[pos];
        try {
          db.prepare(`
            INSERT OR IGNORE INTO playlist_tracks (playlist_id, track_id, track_data, position)
            VALUES (?, ?, ?, ?)
          `).run(plId, track.id, JSON.stringify(track), pos);
          importedTrackCount++;
        } catch {}
      }
    }
  }

  // 5. Import Liked Songs
  for (const track of likedTracks) {
    try {
      db.prepare(`
        INSERT OR IGNORE INTO liked_tracks (user_id, track_id, track_data)
        VALUES (?, ?, ?)
      `).run(targetUser.id, track.id, JSON.stringify(track));
    } catch {}
  }

  // 6. Import Followed Artists
  let importedArtistCount = 0;
  for (const art of followedArtists) {
    if (!art || !art.name) continue;
    try {
      db.prepare(`
        INSERT OR IGNORE INTO user_followed_artists (user_id, artist_name, artist_id, photo_url)
        VALUES (?, ?, ?, ?)
      `).run(targetUser.id, art.name, art.id || null, art.photo || null);
      importedArtistCount++;
    } catch {}
  }

  return {
    user: targetUser,
    token,
    importedPlaylistCount,
    importedTrackCount,
    importedArtistCount,
    likedCount: likedTracks.length,
  };
}
