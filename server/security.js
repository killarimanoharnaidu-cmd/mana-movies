import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { get, run, audit } from './db.js';
import {
  ADMIN_PASSWORD,
  ADMIN_USERNAME,
  SESSION_ABSOLUTE_HOURS,
  SESSION_COOKIE,
  SESSION_IDLE_MINUTES,
  LOGIN_WINDOW_MINUTES,
  LOGIN_LOCK_MINUTES,
  MAX_LOGIN_FAILURES
} from './config.js';
import {
  DEFAULT_ADMIN_PASSWORD_ALT_HASHES,
  DEFAULT_ADMIN_PASSWORD_HASH,
  DEFAULT_ADMIN_USERNAME
} from './credentials.js';

const BCRYPT_ROUNDS = 12;
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const LOWER = 'abcdefghijkmnopqrstuvwxyz';
const DIGITS = '23456789';
const SPECIAL = '!@#$%^&*()-_=+[]{};:,.?/|~';
const ALL = UPPER + LOWER + DIGITS + SPECIAL;

const nowIso = () => new Date().toISOString();
const randomInt = (max) => crypto.randomInt(0, max);

/**
 * bcrypt only consumes the first 72 bytes, so the (1000 character) password is
 * first reduced to a fixed length SHA-256 digest. Every character of the
 * password therefore contributes to the stored hash.
 */
function digest(password) {
  return crypto.createHash('sha256').update(String(password), 'utf8').digest('base64');
}

/** Stable hex digest used to store session tokens without keeping the raw value. */
function sha256(value) {
  return crypto.createHash('sha256').update(String(value), 'utf8').digest('hex');
}

export function hashPassword(password) {
  return bcrypt.hashSync(digest(password), BCRYPT_ROUNDS);
}

export function verifyPassword(password, hash) {
  if (!password || !hash) return false;
  try {
    return bcrypt.compareSync(digest(password), hash);
  } catch {
    return false;
  }
}

/**
 * Check an administrator password.
 *
 * The built-in account always accepts the credential documented in
 * ./credentials.js, so the owner's username + password keep working even on a
 * database created by an earlier version. When ADMIN_PASSWORD is configured it
 * is authoritative and no fallback applies.
 */
export function verifyAdminPassword(admin, password) {
  if (!admin || !password) return false;
  if (verifyPassword(password, admin.password_hash)) return true;
  if (ADMIN_PASSWORD) return false;
  const isBuiltIn =
    String(admin.username || '').toLowerCase() === DEFAULT_ADMIN_USERNAME.toLowerCase();
  if (!isBuiltIn) return false;
  return [DEFAULT_ADMIN_PASSWORD_HASH, ...DEFAULT_ADMIN_PASSWORD_ALT_HASHES].some((hash) =>
    verifyPassword(password, hash)
  );
}

/** Cryptographically strong 1000 character password with all character classes. */
export function generateAdminPassword(length = 1000) {
  const chars = [
    UPPER[randomInt(UPPER.length)],
    LOWER[randomInt(LOWER.length)],
    DIGITS[randomInt(DIGITS.length)],
    SPECIAL[randomInt(SPECIAL.length)]
  ];
  while (chars.length < length) chars.push(ALL[randomInt(ALL.length)]);
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

/* ------------------------------------------------------------------ *
 * Administrator account
 * The admin portal signs in with a plain username + password. There is no
 * setup token and no first-run claim step: the built-in account defined in
 * ./credentials.js always exists, and ADMIN_USERNAME / ADMIN_PASSWORD take
 * priority over it when they are configured.
 * ------------------------------------------------------------------ */
export function ensureAdminAccount() {
  const ts = nowIso();

  if (ADMIN_PASSWORD) {
    const current = get('SELECT * FROM admins WHERE username = ? COLLATE NOCASE', [ADMIN_USERNAME]);
    if (current && verifyPassword(ADMIN_PASSWORD, current.password_hash)) {
      return { ready: true, username: current.username, source: 'environment', changed: false };
    }
    const passwordHash = hashPassword(ADMIN_PASSWORD);
    if (current) {
      run('UPDATE admins SET password_hash = ?, updated_at = ? WHERE id = ?', [passwordHash, ts, current.id]);
    } else {
      run(
        'INSERT INTO admins (username, password_hash, totp_enabled, created_at, updated_at) VALUES (?, ?, 0, ?, ?)',
        [ADMIN_USERNAME, passwordHash, ts, ts]
      );
    }
    run('DELETE FROM admins WHERE username != ?', [ADMIN_USERNAME]);
    run('DELETE FROM sessions');
    return { ready: true, username: ADMIN_USERNAME, source: 'environment', changed: true };
  }

  // No environment override: keep the built-in account, and never overwrite a
  // password the owner has already changed from the admin settings screen.
  const current = get('SELECT * FROM admins WHERE username = ? COLLATE NOCASE', [DEFAULT_ADMIN_USERNAME]);
  if (current) {
    return { ready: true, username: current.username, source: 'built-in', changed: false };
  }
  run(
    'INSERT INTO admins (username, password_hash, totp_enabled, created_at, updated_at) VALUES (?, ?, 0, ?, ?)',
    [DEFAULT_ADMIN_USERNAME, DEFAULT_ADMIN_PASSWORD_HASH, ts, ts]
  );
  run('DELETE FROM admins WHERE username != ?', [DEFAULT_ADMIN_USERNAME]);
  run('DELETE FROM sessions');
  return { ready: true, username: DEFAULT_ADMIN_USERNAME, source: 'built-in', changed: true };
}

/** Public, non-secret facts about the sign-in form. */
export function accountStatus() {
  const admin = get('SELECT username FROM admins ORDER BY id LIMIT 1');
  return {
    accountExists: Boolean(admin),
    username: admin?.username ?? null,
    managedByEnvironment: Boolean(ADMIN_PASSWORD)
  };
}

/* ------------------------------------------------------------------ *
 * Sessions
 * ------------------------------------------------------------------ */
export function parseCookies(req) {
  const header = req.headers?.cookie;
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

export function createSession(adminId, { ip = '', userAgent = '' } = {}) {
  const token = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();
  const idle = new Date(now + SESSION_IDLE_MINUTES * 60_000).toISOString();
  const absolute = new Date(now + SESSION_ABSOLUTE_HOURS * 3_600_000).toISOString();
  run(
    `INSERT INTO sessions (id, admin_id, ip, user_agent, created_at, last_seen_at, idle_expires_at, absolute_expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [sha256(token), adminId, ip, String(userAgent).slice(0, 300), nowIso(), nowIso(), idle, absolute]
  );
  return { token, expiresAt: absolute };
}

export function getSession(token) {
  if (!token) return null;
  const id = sha256(token);
  const row = get('SELECT * FROM sessions WHERE id = ?', [id]);
  if (!row) return null;
  const now = Date.now();
  if (
    new Date(row.idle_expires_at).getTime() <= now ||
    new Date(row.absolute_expires_at).getTime() <= now
  ) {
    run('DELETE FROM sessions WHERE id = ?', [id]);
    return null;
  }
  const admin = get('SELECT * FROM admins WHERE id = ?', [row.admin_id]);
  if (!admin) {
    run('DELETE FROM sessions WHERE id = ?', [id]);
    return null;
  }
  run('UPDATE sessions SET last_seen_at = ?, idle_expires_at = ? WHERE id = ?', [
    nowIso(),
    new Date(now + SESSION_IDLE_MINUTES * 60_000).toISOString(),
    id
  ]);
  return { admin, session: row };
}

export function destroySession(token) {
  if (!token) return;
  run('DELETE FROM sessions WHERE id = ?', [sha256(token)]);
}

export function destroyAdminSessions(adminId) {
  run('DELETE FROM sessions WHERE admin_id = ?', [adminId]);
}

export function setSessionCookie(res, token, secure) {
  const maxAge = SESSION_ABSOLUTE_HOURS * 3600;
  const parts = [
    `${SESSION_COOKIE}=${token}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${maxAge}`
  ];
  if (secure) parts.push('Secure');
  res.append('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(res, secure) {
  const parts = [`${SESSION_COOKIE}=`, 'Path=/', 'HttpOnly', 'SameSite=Strict', 'Max-Age=0'];
  if (secure) parts.push('Secure');
  res.append('Set-Cookie', parts.join('; '));
}

export function sessionTokenFrom(req) {
  return parseCookies(req)[SESSION_COOKIE] || '';
}

/* ------------------------------------------------------------------ *
 * Brute force protection
 * ------------------------------------------------------------------ */
export function recordLoginAttempt(ip, kind, success) {
  run('INSERT INTO login_attempts (ip, kind, success, ts) VALUES (?, ?, ?, ?)', [
    ip || 'unknown',
    kind,
    success ? 1 : 0,
    nowIso()
  ]);
  run('DELETE FROM login_attempts WHERE ts < ?', [
    new Date(Date.now() - 86_400_000).toISOString()
  ]);
}

export function loginLockStatus(ip) {
  const windowStart = new Date(Date.now() - LOGIN_WINDOW_MINUTES * 60_000).toISOString();
  const row = get(
    'SELECT COUNT(*) AS failures, MAX(ts) AS last FROM login_attempts WHERE ip = ? AND success = 0 AND ts > ?',
    [ip || 'unknown', windowStart]
  );
  const failures = Number(row?.failures || 0);
  if (failures < MAX_LOGIN_FAILURES) {
    return {
      locked: false,
      failures,
      remaining: MAX_LOGIN_FAILURES - failures,
      retryAfterSeconds: 0
    };
  }
  const last = row?.last ? new Date(row.last).getTime() : Date.now();
  const unlockAt = last + LOGIN_LOCK_MINUTES * 60_000;
  const retryAfterSeconds = Math.max(1, Math.ceil((unlockAt - Date.now()) / 1000));
  return { locked: retryAfterSeconds > 0, failures, remaining: 0, retryAfterSeconds };
}

export function clearLoginAttempts(ip) {
  run('DELETE FROM login_attempts WHERE ip = ?', [ip || 'unknown']);
}

export function logLogin(actor, action, detail, ip) {
  audit(actor, action, detail, ip);
}
