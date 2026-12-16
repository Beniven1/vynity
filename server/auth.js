import crypto from 'node:crypto';
import { db } from './db.js';

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, key] = stored.split(':');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(key, 'hex'));
}

export function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions (token, user_id) VALUES (?, ?)').run(token, userId);
  return token;
}

export function getUserByToken(token) {
  if (!token) return null;
  const clean = token.replace(/^Bearer\s+/i, '').trim();
  const row = db
    .prepare(
      `SELECT u.id, u.username, u.display_name, u.avatar_color, u.avatar_url, u.created_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token = ?`
    )
    .get(clean);
  if (!row) return null;
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name || row.username,
    avatarColor: row.avatar_color || '#ffffff',
    avatarUrl: row.avatar_url || null,
    createdAt: row.created_at,
  };
}

export function restoreSessionForUser(userIdOrName) {
  if (!userIdOrName) return null;
  let clean = String(userIdOrName);
  if (clean.startsWith('@')) clean = clean.slice(1);
  const row = db
    .prepare(
      `SELECT id, username, display_name, avatar_color, avatar_url, created_at
       FROM users
       WHERE id = ? OR LOWER(username) = LOWER(?)`
    )
    .get(userIdOrName, clean);
  if (!row) return null;

  const token = createSession(row.id);
  return {
    token,
    user: {
      id: row.id,
      username: row.username,
      displayName: row.display_name || row.username,
      avatarColor: row.avatar_color || '#ffffff',
      avatarUrl: row.avatar_url || null,
      createdAt: row.created_at,
    },
  };
}

export function deleteSession(token) {
  if (!token) return;
  const clean = token.replace(/^Bearer\s+/i, '').trim();
  db.prepare('DELETE FROM sessions WHERE token = ?').run(clean);
}

const AVATAR_COLORS = [
  '#ffffff', // Solid White
  '#e5e5e5', // Silver
  '#a3a3a3', // Metallic Gray
  '#3b82f6', // Electric Blue
  '#10b981', // Emerald
  '#8b5cf6', // Violet
  '#ec4899', // Pink
  '#06b6d4', // Cyan
];

export function registerUser(usernameOrName, password) {
  let cleanName = String(usernameOrName ?? '');
  if (cleanName.startsWith('@')) cleanName = cleanName.slice(1);
  const cleanPass = String(password ?? '').trim();

  if (cleanName.length < 1 || cleanName.length > 24) {
    throw new Error('Handle must be between 1 and 24 characters');
  }
  if (!cleanPass || cleanPass.length < 4) {
    throw new Error('Password must be at least 4 characters');
  }

  const existing = db
    .prepare('SELECT id FROM users WHERE LOWER(username) = LOWER(?)')
    .get(cleanName);
  if (existing) {
    throw new Error('That @handle is already taken. Please choose another or log in.');
  }

  const userId = `usr_${crypto.randomUUID()}`;
  const passwordHash = hashPassword(cleanPass);
  const color = AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];

  db.prepare(
    'INSERT INTO users (id, username, display_name, password_hash, avatar_color) VALUES (?, ?, ?, ?, ?)'
  ).run(userId, cleanName, cleanName, passwordHash, color);

  const token = createSession(userId);

  return {
    user: {
      id: userId,
      username: cleanName,
      displayName: cleanName,
      avatarColor: color,
    },
    token,
  };
}

export function loginUser(usernameOrName, password) {
  let cleanName = String(usernameOrName ?? '');
  if (cleanName.startsWith('@')) cleanName = cleanName.slice(1);
  const cleanPass = String(password ?? '').trim();

  const user = db
    .prepare(
      'SELECT id, username, display_name, password_hash, avatar_color, avatar_url FROM users WHERE LOWER(username) = LOWER(?) OR LOWER(display_name) = LOWER(?)'
    )
    .get(cleanName, cleanName);

  if (!user || !verifyPassword(cleanPass, user.password_hash)) {
    throw new Error('Invalid handle or password');
  }

  const token = createSession(user.id);

  return {
    user: {
      id: user.id,
      username: user.username,
      displayName: user.display_name,
      avatarColor: user.avatar_color,
      avatarUrl: user.avatar_url || null,
    },
    token,
  };
}
