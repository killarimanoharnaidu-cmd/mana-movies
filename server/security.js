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
  const url = `${baseUrl || `http://localhost:${process.env.PORT || 3000}`}/admin/setup`;
  const line = '='.repeat(74);
  console.log(
    `\n${line}\n MANA MOVIES · ONE-TIME ADMINISTRATOR CREDENTIAL SETUP\n${line}\n` +
      ` 1. Open : ${url}\n 2. Paste: ${token}\n\n` +
      ` The generated 1000-character administrator password is released once,\n` +
      ` when the token above is submitted. The token appears in the server log\n` +
      ` only and is invalidated after the first successful reveal.\n` +
      ` Lost it? Run:  npm run admin:credentials\n${line}\n`
  );
}

/** Marks the one-time hand-off as finished so /admin shows the login screen. */
function markSetupComplete(ts) {
  run(
    `INSERT INTO admin_setup (id, token_hash, enc_credential, created_at, revealed_at, attempts)
     VALUES (1, ?, 'ENVIRONMENT', ?, ?, 0)
     ON CONFLICT(id) DO UPDATE SET token_hash = excluded.token_hash,
       enc_credential = excluded.enc_credential, created_at = excluded.created_at,
       revealed_at = excluded.revealed_at, attempts = 0`,
    [sha256(crypto.randomBytes(32).toString('hex')), ts, ts]
  );
}

/**
 * Adopts the credential supplied by ADMIN_USERNAME / ADMIN_PASSWORD.
 * Only the bcrypt hash of the SHA-256 digest is stored, so the plaintext is
 * never written to the database or the log. Safe to run on every boot: when
 * the stored hash already verifies, existing sessions are preserved.
 */
function adoptEnvCredential() {
  const ts = nowIso();
  const current = get('SELECT * FROM admins WHERE username = ?', [ADMIN_USERNAME]);
  const setup = get('SELECT revealed_at FROM admin_setup WHERE id = 1');

  if (current && verifyPassword(ADMIN_PASSWORD, current.password_hash)) {
    if (!setup || !setup.revealed_at) markSetupComplete(ts);
    return { ready: true, setupPending: false, rotated: false, source: 'environment', username: ADMIN_USERNAME };
  }

  const passwordHash = hashPassword(ADMIN_PASSWORD);
  const fallback = current ? null : get('SELECT * FROM admins ORDER BY id LIMIT 1');
  if (current) {
    run('UPDATE admins SET password_hash = ?, updated_at = ? WHERE id = ?', [passwordHash, ts, current.id]);
  } else if (fallback) {
    // The configured username changed: keep the account id, adopt the new name.
    run('UPDATE admins SET username = ?, password_hash = ?, updated_at = ? WHERE id = ?', [
      ADMIN_USERNAME,
      passwordHash,
      ts,
      fallback.id
    ]);
  } else {
    run('INSERT INTO admins (username, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?)', [
      ADMIN_USERNAME,
      passwordHash,
      ts,
      ts
    ]);
  }
  run('DELETE FROM admins WHERE username != ?', [ADMIN_USERNAME]);
  run('DELETE FROM sessions');
  markSetupComplete(ts);
  return { ready: true, setupPending: false, rotated: Boolean(current || fallback), source: 'environment', username: ADMIN_USERNAME };
}

/**
 * Creates the administrator account and the one-time credential hand-off.
 * Re-running before the credential has been revealed rotates it and prints a
 * fresh token, so a restart can never lock the owner out permanently.
 */
export function ensureAdminCredentials({ rotate = false, baseUrl = '' } = {}) {
  // An explicitly configured password always wins over the generated one.
  if (ADMIN_PASSWORD) return adoptEnvCredential();

  const admin = get('SELECT * FROM admins WHERE username = ?', [ADMIN_USERNAME]);
  const setup = get('SELECT * FROM admin_setup WHERE id = 1');

  if (admin && setup && setup.revealed_at && !rotate) {
    return { ready: true, setupPending: false, rotated: false };
  }

  const password = generateAdminPassword(1000);
  const token = crypto.randomBytes(32).toString('hex');
  const passwordHash = hashPassword(password);
  const ts = nowIso();

  if (!admin) {
    run('INSERT INTO admins (username, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?)', [
      ADMIN_USERNAME,
      passwordHash,
      ts,
      ts
    ]);
  } else {
    run('UPDATE admins SET password_hash = ?, updated_at = ? WHERE id = ?', [
      passwordHash,
      ts,
      admin.id
    ]);
    run('DELETE FROM sessions');
  }

  const payload = encryptCredential(password, token);
  run(
    `INSERT INTO admin_setup (id, token_hash, enc_credential, created_at, revealed_at, attempts)
     VALUES (1, ?, ?, ?, NULL, 0)
     ON CONFLICT(id) DO UPDATE SET token_hash = excluded.token_hash,
       enc_credential = excluded.enc_credential, created_at = excluded.created_at,
       revealed_at = NULL, attempts = 0`,
    [sha256(token), payload, ts]
  );

  printSetupBanner(token, baseUrl);
  return { ready: false, setupPending: true, rotated: Boolean(admin) };
}

export function setupStatus() {
  const admin = get('SELECT id FROM admins WHERE username = ?', [ADMIN_USERNAME]);
  const setup = get('SELECT revealed_at FROM admin_setup WHERE id = 1');
  return {
    accountExists: Boolean(admin),
    setupRequired: Boolean(admin) && Boolean(setup) && !setup.revealed_at,
    completed: Boolean(admin) && Boolean(setup && setup.revealed_at)
  };
}

/** One-time reveal. Invalidates the token and destroys the ciphertext. */
export function revealCredential(token) {
  const setup = get('SELECT * FROM admin_setup WHERE id = 1');
  if (!setup || setup.revealed_at) {
    return {
      ok: false,
      error: 'setup_complete',
      message: 'Credential setup has already been completed.'
    };
  }
  if (setup.attempts >= 5) {
    return {
      ok: false,
      error: 'too_many_attempts',
      message: 'Too many invalid setup tokens. Run npm run admin:credentials to generate a new token.'
    };
  }
  if (!token || sha256(token) !== setup.token_hash) {
    run('UPDATE admin_setup SET attempts = attempts + 1 WHERE id = 1');
    return { ok: false, error: 'invalid_token', message: 'Invalid setup token.' };
  }
  let password;
  try {
    password = decryptCredential(setup.enc_credential, token);
  } catch {
    return { ok: false, error: 'invalid_token', message: 'Invalid setup token.' };
  }
  run('UPDATE admin_setup SET revealed_at = ?, enc_credential = ?, token_hash = ? WHERE id = 1', [
    nowIso(),
    'REVEALED',
    sha256(crypto.randomBytes(32).toString('hex'))
  ]);
  return { ok: true, username: ADMIN_USERNAME, password };
}

const USERNAME_PATTERN = /^[A-Za-z0-9._-]{3,32}$/;
const MIN_OWN_PASSWORD = 12;
const MAX_OWN_PASSWORD = 4096;

/**
 * One-time setup where the owner supplies their own username and password
 * instead of releasing the generated credential. Protected by the same setup
 * token: single use, attempt limited, ciphertext destroyed afterwards.
 */
export function completeSetupWithOwnCredential({ token, username, password }) {
  const setup = get('SELECT * FROM admin_setup WHERE id = 1');
  if (!setup || setup.revealed_at) {
    return {
      ok: false,
      error: 'setup_complete',
      message: 'Credential setup has already been completed.'
    };
  }
  if (setup.attempts >= 5) {
    return {
      ok: false,
      error: 'too_many_attempts',
      message: 'Too many invalid setup tokens. Run npm run admin:credentials to generate a new token.'
    };
  }
  if (!token || sha256(token) !== setup.token_hash) {
    run('UPDATE admin_setup SET attempts = attempts + 1 WHERE id = 1');
    return { ok: false, error: 'invalid_token', message: 'Invalid setup token.' };
  }

  const cleanUsername = String(username ?? '').trim();
  if (!USERNAME_PATTERN.test(cleanUsername)) {
    return {
      ok: false,
      error: 'invalid_username',
      message: 'Username must be 3-32 characters using letters, digits, dot, dash or underscore.'
    };
  }
  const cleanPassword = String(password ?? '');
  if (cleanPassword.length < MIN_OWN_PASSWORD) {
    return {
      ok: false,
      error: 'weak_password',
      message: `Password must be at least ${MIN_OWN_PASSWORD} characters.`
    };
  }
  if (cleanPassword.length > MAX_OWN_PASSWORD) {
    return {
      ok: false,
      error: 'weak_password',
      message: `Password must be at most ${MAX_OWN_PASSWORD} characters.`
    };
  }

  const hash = hashPassword(cleanPassword);
  const ts = nowIso();
  run('DELETE FROM admins WHERE username <> ?', [cleanUsername]);
  const existing = get('SELECT id FROM admins WHERE username = ?', [cleanUsername]);
  if (existing) {
    run('UPDATE admins SET password_hash = ?, updated_at = ? WHERE id = ?', [hash, ts, existing.id]);
  } else {
    run(
      'INSERT INTO admins (username, password_hash, totp_enabled, created_at, updated_at) VALUES (?, ?, 0, ?, ?)',
      [cleanUsername, hash, ts, ts]
    );
  }
  run('DELETE FROM sessions');
  run('UPDATE admin_setup SET revealed_at = ?, enc_credential = ?, token_hash = ? WHERE id = 1', [
    ts,
    'OWN_CREDENTIAL',
    sha256(crypto.randomBytes(32).toString('hex'))
  ]);
  return { ok: true, username: cleanUsername };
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
