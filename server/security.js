import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import db, { audit } from './db.js';
import {
  ADMIN_USERNAME,
  SESSION_ABSOLUTE_HOURS,
  SESSION_COOKIE,
  SESSION_IDLE_MINUTES,
  LOGIN_WINDOW_MINUTES,
  LOGIN_LOCK_MINUTES,
  MAX_LOGIN_FAILURES
} from './config.js';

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
 * One-time credential hand-off
 * The generated password is stored only as AES-256-GCM ciphertext keyed by
 * a one-time setup token. The token itself is only ever printed to the
 * server log, so the database alone can never reveal the password.
 * ------------------------------------------------------------------ */
function encryptCredential(plaintext, token) {
  const key = crypto.scryptSync(token, 'mana-movies-setup-v1', 32);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
}

function decryptCredential(payload, token) {
  const raw = Buffer.from(payload, 'base64');
  const iv = raw.subarray(0, 12);
  const tag = raw.subarray(12, 28);
  const body = raw.subarray(28);
  const key = crypto.scryptSync(token, 'mana-movies-setup-v1', 32);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8');
}

const sha256 = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');

function printSetupBanner(token, baseUrl) {
  const url = `${baseUrl || 'http://localhost:' + (process.env.PORT || 3000)}/admin/setup`;
  const line = '='.repeat(74);
  console.log(
    `\n${line}\n MANA MOVIES · ONE-TIME ADMINISTRATOR CREDENTIAL SETUP\n${line}\n` +
      ` 1. Open : ${url}\n 2. Paste: ${token}\n\n` +
      ` The generated 1000-character administrator password is released once,\n` +
      ` when the token above is submitted. The token is shown in the server log\n` +
      ` only and is invalidated after the first successful reveal.\n` +
      ` Lost it? Run:  npm run admin:credentials\n${line}\n`
  );
}

/**
 * Creates the administrator account and the one-time credential hand-off.
 * Re-running before the credential has been revealed rotates it and prints a
 * fresh token, so a restart can never lock the owner out permanently.
 */
export function ensureAdminCredentials({ rotate = false, baseUrl = '' } = {}) {
  const admin = db.prepare('SELECT * FROM admins WHERE username = ?').get(ADMIN_USERNAME);
  const setup = db.prepare('SELECT * FROM admin_setup WHERE id = 1').get();

  if (admin && setup && setup.revealed_at && !rotate) {
    return { ready: true, setupPending: false, rotated: false };
  }

  const password = generateAdminPassword(1000);
  const token = crypto.randomBytes(32).toString('hex');
  const passwordHash = hashPassword(password);
  const ts = nowIso();

  if (!admin) {
    db.prepare(
      'INSERT INTO admins (username, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?)'
    ).run(ADMIN_USERNAME, passwordHash, ts, ts);
  } else {
    db.prepare('UPDATE admins SET password_hash = ?, updated_at = ? WHERE id = ?').run(
      passwordHash,
      ts,
      admin.id
    );
    db.prepare('DELETE FROM sessions').run();
  }

  const payload = encryptCredential(password, token);
  db.prepare(
    `INSERT INTO admin_setup (id, token_hash, enc_credential, created_at, revealed_at, attempts)
     VALUES (1, ?, ?, ?, NULL, 0)
     ON CONFLICT(id) DO UPDATE SET token_hash = excluded.token_hash,
       enc_credential = excluded.enc_credential, created_at = excluded.created_at,
       revealed_at = NULL, attempts = 0`
  ).run(sha256(token), payload, ts);

  printSetupBanner(token, baseUrl);
  return { ready: false, setupPending: true, rotated: Boolean(admin) };
}

export function setupStatus() {
  const admin = db.prepare('SELECT id FROM admins WHERE username = ?').get(ADMIN_USERNAME);
  const setup = db.prepare('SELECT revealed_at FROM admin_setup WHERE id = 1').get();
  return {
    accountExists: Boolean(admin),
    setupRequired: Boolean(admin) && Boolean(setup) && !setup.revealed_at,
    completed: Boolean(admin) && Boolean(setup && setup.revealed_at)
  };
}

/** One-time reveal. Invalidates the token and destroys the ciphertext. */
export function revealCredential(token) {
  const setup = db.prepare('SELECT * FROM admin_setup WHERE id = 1').get();
  if (!setup || setup.revealed_at) {
    return { ok: false, error: 'setup_complete', message: 'Credential setup has already been completed.' };
  }
  if (setup.attempts >= 5) {
    return {
      ok: false,
      error: 'too_many_attempts',
      message: 'Too many invalid setup tokens. Run npm run admin:credentials to generate a new token.'
    };
  }
  if (!token || sha256(token) !== setup.token_hash) {
    db.prepare('UPDATE admin_setup SET attempts = attempts + 1 WHERE id = 1').run();
    return { ok: false, error: 'invalid_token', message: 'Invalid setup token.' };
  }
  let password;
  try {
    password = decryptCredential(setup.enc_credential, token);
  } catch {
    return { ok: false, error: 'invalid_token', message: 'Invalid setup token.' };
  }
  db.prepare(
    'UPDATE admin_setup SET revealed_at = ?, enc_credential = ?, token_hash = ? WHERE id = 1'
  ).run(nowIso(), 'REVEALED', sha256(crypto.randomBytes(32).toString('hex')));
  return { ok: true, username: ADMIN_USERNAME, password };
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
  db.prepare(
    `INSERT INTO sessions (id, admin_id, ip, user_agent, created_at, last_seen_at, idle_expires_at, absolute_expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(sha256(token), adminId, ip, String(userAgent).slice(0, 300), nowIso(), nowIso(), idle, absolute);
  return { token, expiresAt: absolute };
}

export function getSession(token) {
  if (!token) return null;
  const id = sha256(token);
  const row = db.prepare('SELECT * FROM sessions WHERE id = ?').get(id);
  if (!row) return null;
  const now = Date.now();
  if (new Date(row.idle_expires_at).getTime() <= now || new Date(row.absolute_expires_at).getTime() <= now) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(id);
    return null;
  }
  const admin = db.prepare('SELECT * FROM admins WHERE id = ?').get(row.admin_id);
  if (!admin) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(id);
    return null;
  }
  db.prepare('UPDATE sessions SET last_seen_at = ?, idle_expires_at = ? WHERE id = ?').run(
    nowIso(),
    new Date(now + SESSION_IDLE_MINUTES * 60_000).toISOString(),
    id
  );
  return { admin, session: row };
}

export function destroySession(token) {
  if (!token) return;
  db.prepare('DELETE FROM sessions WHERE id = ?').run(sha256(token));
}

export function destroyAdminSessions(adminId) {
  db.prepare('DELETE FROM sessions WHERE admin_id = ?').run(adminId);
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
  db.prepare('INSERT INTO login_attempts (ip, kind, success, ts) VALUES (?, ?, ?, ?)').run(
    ip || 'unknown',
    kind,
    success ? 1 : 0,
    nowIso()
  );
  db.prepare("DELETE FROM login_attempts WHERE ts < ?").run(
    new Date(Date.now() - 86_400_000).toISOString()
  );
}

export function loginLockStatus(ip) {
  const windowStart = new Date(Date.now() - LOGIN_WINDOW_MINUTES * 60_000).toISOString();
  const row = db
    .prepare(
      'SELECT COUNT(*) AS failures, MAX(ts) AS last FROM login_attempts WHERE ip = ? AND success = 0 AND ts > ?'
    )
    .get(ip || 'unknown', windowStart);
  const failures = row?.failures || 0;
  if (failures < MAX_LOGIN_FAILURES) {
    return { locked: false, failures, remaining: MAX_LOGIN_FAILURES - failures, retryAfterSeconds: 0 };
  }
  const last = row?.last ? new Date(row.last).getTime() : Date.now();
  const unlockAt = last + LOGIN_LOCK_MINUTES * 60_000;
  const retryAfterSeconds = Math.max(1, Math.ceil((unlockAt - Date.now()) / 1000));
  return { locked: retryAfterSeconds > 0, failures, remaining: 0, retryAfterSeconds };
}

export function clearLoginAttempts(ip) {
  db.prepare('DELETE FROM login_attempts WHERE ip = ?').run(ip || 'unknown');
}

export function logLogin(actor, action, detail, ip) {
  audit(actor, action, detail, ip);
}
