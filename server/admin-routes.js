import express from 'express';
import crypto from 'node:crypto';
import { all, get, run, audit, buildSearchBlob, normalizeText, toAdminMovie, recentAudit } from './db.js';
import { ADMIN_IP_ALLOWLIST, ADMIN_PASSWORD, ADMIN_USERNAME, SESSION_ABSOLUTE_HOURS, SESSION_IDLE_MINUTES, YEARS } from './config.js';
import { clientIp, parseAllowlist } from './net.js';
import { deletePoster, posterUpload, savePoster } from './upload.js';
import {
  clearLoginAttempts,
  completeSetupWithOwnCredential,
  createSession,
  destroySession,
  generateAdminPassword,
  getSession,
  hashPassword,
  loginLockStatus,
  recordLoginAttempt,
  revealCredential,
  sessionTokenFrom,
  setSessionCookie,
  clearSessionCookie,
  setupStatus,
  verifyPassword
} from './security.js';
import { generateTotpSecret, otpauthUri, verifyTotp } from './totp.js';
import { invalidatePublicCache } from './public-routes.js';

const router = express.Router();

const isSecureRequest = (req) =>
  req.secure || String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';

function requireAdmin(req, res, next) {
  const token = sessionTokenFrom(req);
  const result = getSession(token);
  if (!result) {
    return res.status(401).json({
      error: 'unauthorized',
      message: 'Administrator authentication required.'
    });
  }
  req.admin = result.admin;
  req.adminSession = result.session;
  req.sessionToken = token;
  next();
}

function networkInfo(req) {
  const allowlist = parseAllowlist();
  return {
    ip: clientIp(req),
    allowlistConfigured: allowlist.length > 0,
    allowlist: allowlist.map((rule) => rule.entry),
    allowed: req.network?.allowed !== false
  };
}

/* ------------------------------------------------------------------ *
 * Session / authentication
 * ------------------------------------------------------------------ */
router.get('/setup/status', (req, res) => {
  res.json({ ...setupStatus(), network: networkInfo(req) });
});

router.post('/setup/reveal', (req, res) => {
  const ip = clientIp(req);
  const lock = loginLockStatus(ip);
  if (lock.locked) {
    return res.status(429).json({
      error: 'rate_limited',
      message: `Too many attempts. Try again in ${Math.ceil(lock.retryAfterSeconds / 60)} minute(s).`,
      retryAfterSeconds: lock.retryAfterSeconds
    });
  }
  const result = revealCredential(String(req.body?.token ?? '').trim());
  if (!result.ok) {
    recordLoginAttempt(ip, 'setup', false);
    audit(null, 'setup_failed', result.error, ip);
    return res.status(result.error === 'too_many_attempts' ? 429 : 400).json({
      error: result.error,
      message: result.message
    });
  }
  recordLoginAttempt(ip, 'setup', true);
  audit(ADMIN_USERNAME, 'setup_completed', 'Administrator credential revealed once', ip);
  res.json({
    ok: true,
    username: result.username,
    password: result.password,
    message: 'Credential released. Store it safely - it will not be shown again.'
  });
});

router.post('/setup/claim', (req, res) => {
  const ip = clientIp(req);
  const lock = loginLockStatus(ip);
  if (lock.locked) {
    return res.status(429).json({
      error: 'rate_limited',
      message: `Too many attempts. Try again in ${Math.ceil(lock.retryAfterSeconds / 60)} minute(s).`,
      retryAfterSeconds: lock.retryAfterSeconds
    });
  }
  const result = completeSetupWithOwnCredential({
    token: String(req.body?.token ?? '').trim(),
    username: req.body?.username,
    password: req.body?.password
  });
  if (!result.ok) {
    recordLoginAttempt(ip, 'setup', false);
    audit(null, 'setup_failed', result.error, ip);
    return res.status(result.error === 'too_many_attempts' ? 429 : 400).json({
      error: result.error,
      message: result.message
    });
  }
  recordLoginAttempt(ip, 'setup', true);
  audit(result.username, 'setup_completed', 'Administrator chose their own username and password', ip);
  res.json({
    ok: true,
    username: result.username,
    message: 'Administrator account created. Sign in with your new credentials.'
  });
});

router.post('/login', (req, res) => {
  const ip = clientIp(req);
  const lock = loginLockStatus(ip);
  if (lock.locked) {
    return res.status(429).json({
      error: 'rate_limited',
      message: `Too many failed attempts. Try again in ${Math.ceil(lock.retryAfterSeconds / 60)} minute(s).`,
      retryAfterSeconds: lock.retryAfterSeconds
    });
  }

  const password = String(req.body?.password ?? '');
  const totp = String(req.body?.totp ?? '').trim();
  const admin = get('SELECT * FROM admins WHERE username = ?', [ADMIN_USERNAME]);

  if (!admin) {
    return res.status(409).json({
      error: 'not_configured',
      message: 'Administrator account is not configured yet.'
    });
  }

  if (!verifyPassword(password, admin.password_hash)) {
    recordLoginAttempt(ip, 'password', false);
    audit(null, 'login_failed', 'Invalid administrator password', ip);
    const after = loginLockStatus(ip);
    return res.status(401).json({
      error: 'invalid_credentials',
      message: 'Incorrect administrator password.',
      remaining: after.remaining
    });
  }

  if (Number(admin.totp_enabled) === 1) {
    if (!totp) {
      recordLoginAttempt(ip, 'totp', false);
      return res.status(401).json({
        error: 'totp_required',
        message: 'Two-factor authentication code required.'
      });
    }
    if (!verifyTotp(admin.totp_secret, totp)) {
      recordLoginAttempt(ip, 'totp', false);
      audit(null, 'login_failed', 'Invalid two-factor code', ip);
      const after = loginLockStatus(ip);
      return res.status(401).json({
        error: 'invalid_totp',
        message: 'Invalid two-factor authentication code.',
        remaining: after.remaining
      });
    }
  }

  recordLoginAttempt(ip, 'password', true);
  clearLoginAttempts(ip);
  const { token, expiresAt } = createSession(admin.id, {
    ip,
    userAgent: req.headers['user-agent'] || ''
  });
  setSessionCookie(res, token, isSecureRequest(req));
  audit(admin.username, 'login_success', 'Administrator signed in', ip);
  res.json({
    ok: true,
    admin: { username: admin.username, totpEnabled: Number(admin.totp_enabled) === 1 },
    expiresAt,
    sessionPolicy: { idleMinutes: SESSION_IDLE_MINUTES, absoluteHours: SESSION_ABSOLUTE_HOURS },
    network: networkInfo(req)
  });
});

router.post('/logout', (req, res) => {
  const token = sessionTokenFrom(req);
  destroySession(token);
  clearSessionCookie(res, isSecureRequest(req));
  res.json({ ok: true });
});

router.get('/session', requireAdmin, (req, res) => {
  res.json({
    authenticated: true,
    admin: {
      username: req.admin.username,
      totpEnabled: Number(req.admin.totp_enabled) === 1
    },
    session: {
      createdAt: req.adminSession.created_at,
      lastSeenAt: req.adminSession.last_seen_at,
      idleExpiresAt: req.adminSession.idle_expires_at,
      absoluteExpiresAt: req.adminSession.absolute_expires_at,
      idleMinutes: SESSION_IDLE_MINUTES,
      absoluteHours: SESSION_ABSOLUTE_HOURS
    },
    network: networkInfo(req)
  });
});

router.get('/network', requireAdmin, (req, res) => {
  res.json({ network: networkInfo(req), configured: parseAllowlist().length > 0 });
});

/* ------------------------------------------------------------------ *
 * Dashboard statistics
 * ------------------------------------------------------------------ */
router.get('/stats', requireAdmin, (req, res) => {
  const count = (sql, params = []) => Number(get(sql, params)?.c || 0);
  const byYearRows = all(
    `SELECT release_year AS year, COUNT(*) AS count FROM movies WHERE deleted_at IS NULL GROUP BY release_year ORDER BY release_year DESC`
  );
  const counts = new Map(byYearRows.map((row) => [Number(row.year), Number(row.count)]));
  res.json({
    totals: {
      all: count('SELECT COUNT(*) AS c FROM movies WHERE deleted_at IS NULL'),
      published: count("SELECT COUNT(*) AS c FROM movies WHERE deleted_at IS NULL AND status = 'published'"),
      drafts: count("SELECT COUNT(*) AS c FROM movies WHERE deleted_at IS NULL AND status = 'draft'"),
      trashed: count('SELECT COUNT(*) AS c FROM movies WHERE deleted_at IS NOT NULL')
    },
    byYear: YEARS.map((year) => ({ year, count: counts.get(year) || 0 })),
    recentlyUploaded: all(
      'SELECT * FROM movies WHERE deleted_at IS NULL ORDER BY created_at DESC LIMIT 5'
    ).map(toAdminMovie),
    recentActivity: recentAudit(8)
  });
});

/* ------------------------------------------------------------------ *
 * Movies
 * ------------------------------------------------------------------ */
const PUBLIC_YEARS = YEARS;

function validateMovie(body) {
  const errors = [];
  const title = String(body.title ?? '').trim();
  const releaseYear = Number(body.releaseYear ?? body.release_year);
  const language = String(body.language ?? '').trim();
  const genre = String(body.genre ?? '').trim();
  const description = String(body.description ?? '').trim();
  const privateUrl = String(body.privateUrl ?? body.private_url ?? '').trim();
  const status = String(body.status ?? 'draft').toLowerCase() === 'published' ? 'published' : 'draft';

  if (!title || title.length > 200) errors.push('Movie title is required (maximum 200 characters).');
  if (!PUBLIC_YEARS.includes(releaseYear)) {
    errors.push(`Release year must be one of ${PUBLIC_YEARS.join(', ')}.`);
  }
  if (!language || language.length > 80) errors.push('Language is required (maximum 80 characters).');
  if (!genre || genre.length > 120) errors.push('Genre is required (maximum 120 characters).');
  if (!description || description.length > 4000) {
    errors.push('Description is required (maximum 4000 characters).');
  }
  let validUrl = false;
  try {
    const parsed = new URL(privateUrl);
    validUrl = ['http:', 'https:'].includes(parsed.protocol);
  } catch {
    validUrl = false;
  }
  if (!validUrl) errors.push('Movie URL must be a valid http(s) address.');

  return {
    errors,
    values: {
      title,
      release_year: releaseYear,
      language,
      genre,
      description,
      private_url: privateUrl,
      status
    }
  };
}

router.get('/movies', requireAdmin, (req, res) => {
  const view = String(req.query.view ?? 'active');
  const query = String(req.query.q ?? '');
  const year = Number(req.query.year);
  const status = String(req.query.status ?? '');
  const clauses = [view === 'trash' ? 'deleted_at IS NOT NULL' : 'deleted_at IS NULL'];
  const params = [];

  if (normalizeText(query)) {
    clauses.push("search_blob LIKE ? ESCAPE '\\'");
    params.push(`%${normalizeText(query).replace(/[%_]/g, (m) => `\\${m}`)}%`);
  }
  if (YEARS.includes(year)) {
    clauses.push('release_year = ?');
    params.push(year);
  }
  if (status === 'published' || status === 'draft') {
    clauses.push('status = ?');
    params.push(status);
  }

  const rows = all(
    `SELECT * FROM movies WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC LIMIT 500`,
    params
  );
  res.json({ movies: rows.map(toAdminMovie), total: rows.length, view });
});

router.get('/movies/:id', requireAdmin, (req, res) => {
  const row = get('SELECT * FROM movies WHERE id = ?', [req.params.id]);
  if (!row) return res.status(404).json({ error: 'not_found', message: 'Movie not found.' });
  res.json({ movie: toAdminMovie(row) });
});

/** The ONLY endpoint that ever returns a private movie URL. Admin session required. */
router.get('/movies/:id/url', requireAdmin, (req, res) => {
  const row = get('SELECT private_url, title FROM movies WHERE id = ?', [req.params.id]);
  if (!row) return res.status(404).json({ error: 'not_found', message: 'Movie not found.' });
  audit(req.admin.username, 'url_revealed', `Private URL revealed for "${row.title}"`, clientIp(req));
  res.json({ id: req.params.id, url: row.private_url });
});

router.post('/movies', requireAdmin, posterUpload, (req, res) => {
  const { errors, values } = validateMovie(req.body);
  if (!req.file) errors.push('Movie poster is required (JPG, JPEG, PNG or WebP).');
  if (errors.length) {
    return res.status(400).json({ error: 'validation_failed', message: errors[0], errors });
  }

  let poster;
  try {
    poster = savePoster(req.file.buffer);
  } catch (error) {
    return res.status(400).json({ error: 'invalid_poster', message: error.message });
  }

  const id = crypto.randomUUID();
  const ts = new Date().toISOString();
  run(
    `INSERT INTO movies (id, title, release_year, language, genre, description, private_url,
       poster_file, poster_mime, status, search_blob, deleted_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
    [
      id,
      values.title,
      values.release_year,
      values.language,
      values.genre,
      values.description,
      values.private_url,
      poster.file,
      poster.mime,
      values.status,
      buildSearchBlob(values),
      ts,
      ts
    ]
  );
  invalidatePublicCache();
  audit(
    req.admin.username,
    values.status === 'published' ? 'movie_published' : 'movie_saved_draft',
    `${values.title} (${values.release_year})`,
    clientIp(req)
  );
  const row = get('SELECT * FROM movies WHERE id = ?', [id]);
  res.status(201).json({
    ok: true,
    movie: toAdminMovie(row),
    message:
      values.status === 'published' ? 'Movie Published Successfully!' : 'Movie saved as draft.'
  });
});

router.patch('/movies/:id', requireAdmin, posterUpload, (req, res) => {
  const existing = get('SELECT * FROM movies WHERE id = ?', [req.params.id]);
  if (!existing) return res.status(404).json({ error: 'not_found', message: 'Movie not found.' });

  // Partial edits: fall back to the stored record for any field not supplied.
  const body = req.body || {};
  const merged = {
    title: body.title ?? existing.title,
    releaseYear: body.releaseYear ?? body.release_year ?? existing.release_year,
    language: body.language ?? existing.language,
    genre: body.genre ?? existing.genre,
    description: body.description ?? existing.description,
    privateUrl: body.privateUrl ?? body.private_url ?? existing.private_url,
    status: body.status ?? existing.status
  };

  const { errors, values } = validateMovie(merged);
  if (errors.length) {
    return res.status(400).json({ error: 'validation_failed', message: errors[0], errors });
  }

  let posterFile = existing.poster_file;
  let posterMime = existing.poster_mime;
  let newPoster = null;
  if (req.file) {
    try {
      newPoster = savePoster(req.file.buffer);
    } catch (error) {
      return res.status(400).json({ error: 'invalid_poster', message: error.message });
    }
    posterFile = newPoster.file;
    posterMime = newPoster.mime;
  }

  run(
    `UPDATE movies SET title = ?, release_year = ?, language = ?, genre = ?, description = ?,
       private_url = ?, poster_file = ?, poster_mime = ?, status = ?, search_blob = ?, updated_at = ?
     WHERE id = ?`,
    [
      values.title,
      values.release_year,
      values.language,
      values.genre,
      values.description,
      values.private_url,
      posterFile,
      posterMime,
      values.status,
      buildSearchBlob(values),
      new Date().toISOString(),
      req.params.id
    ]
  );

  if (newPoster && existing.poster_file && existing.poster_file !== posterFile) {
    deletePoster(existing.poster_file);
  }
  invalidatePublicCache();
  audit(req.admin.username, 'movie_updated', `${values.title} (${values.release_year})`, clientIp(req));
  const row = get('SELECT * FROM movies WHERE id = ?', [req.params.id]);
  res.json({ ok: true, movie: toAdminMovie(row), message: 'Movie updated successfully!' });
});

router.post('/movies/:id/status', requireAdmin, (req, res) => {
  const existing = get('SELECT * FROM movies WHERE id = ?', [req.params.id]);
  if (!existing) return res.status(404).json({ error: 'not_found', message: 'Movie not found.' });
  const status = String(req.body?.status ?? '').toLowerCase();
  if (!['published', 'draft'].includes(status)) {
    return res.status(400).json({ error: 'validation_failed', message: 'Status must be published or draft.' });
  }
  run('UPDATE movies SET status = ?, updated_at = ? WHERE id = ?', [
    status,
    new Date().toISOString(),
    req.params.id
  ]);
  invalidatePublicCache();
  audit(req.admin.username, `movie_${status}`, existing.title, clientIp(req));
  res.json({
    ok: true,
    movie: toAdminMovie(get('SELECT * FROM movies WHERE id = ?', [req.params.id])),
    message: status === 'published' ? 'Movie Published Successfully!' : 'Movie unpublished.'
  });
});

/** Move to trash (recoverable). */
router.post('/movies/:id/trash', requireAdmin, (req, res) => {
  const existing = get('SELECT * FROM movies WHERE id = ?', [req.params.id]);
  if (!existing) return res.status(404).json({ error: 'not_found', message: 'Movie not found.' });
  run('UPDATE movies SET deleted_at = ?, updated_at = ? WHERE id = ?', [
    new Date().toISOString(),
    new Date().toISOString(),
    req.params.id
  ]);
  invalidatePublicCache();
  audit(req.admin.username, 'movie_trashed', existing.title, clientIp(req));
  res.json({ ok: true, message: 'Movie moved to trash.' });
});

router.post('/movies/:id/restore', requireAdmin, (req, res) => {
  const existing = get('SELECT * FROM movies WHERE id = ?', [req.params.id]);
  if (!existing) return res.status(404).json({ error: 'not_found', message: 'Movie not found.' });
  run('UPDATE movies SET deleted_at = NULL, updated_at = ? WHERE id = ?', [
    new Date().toISOString(),
    req.params.id
  ]);
  invalidatePublicCache();
  audit(req.admin.username, 'movie_restored', existing.title, clientIp(req));
  res.json({ ok: true, message: 'Movie restored.' });
});

/**
 * Permanent deletion: removes the database row, the stored poster file, the
 * private URL and every cached representation, then revalidates the public
 * cache so the movie disappears from both portals immediately.
 */
router.delete('/movies/:id', requireAdmin, (req, res) => {
  const existing = get('SELECT * FROM movies WHERE id = ?', [req.params.id]);
  if (!existing) return res.status(404).json({ error: 'not_found', message: 'Movie not found.' });
  const posterRemoved = existing.poster_file ? deletePoster(existing.poster_file) : false;
  run('DELETE FROM movies WHERE id = ?', [req.params.id]);
  invalidatePublicCache();
  audit(
    req.admin.username,
    'movie_permanently_deleted',
    `${existing.title} (${existing.release_year}) - poster removed: ${posterRemoved}`,
    clientIp(req)
  );
  res.json({
    ok: true,
    message: 'Movie Permanently Deleted Successfully!',
    deletedId: req.params.id,
    posterRemoved
  });
});

/* ------------------------------------------------------------------ *
 * Two-factor authentication
 * ------------------------------------------------------------------ */
router.post('/2fa/setup', requireAdmin, (req, res) => {
  const secret = generateTotpSecret();
  run('UPDATE admins SET totp_secret = ?, totp_enabled = 0, updated_at = ? WHERE id = ?', [
    secret,
    new Date().toISOString(),
    req.admin.id
  ]);
  res.json({
    ok: true,
    secret,
    otpauth: otpauthUri(secret, req.admin.username),
    message: 'Scan or enter the secret in your authenticator app, then confirm with a code.'
  });
});

router.post('/2fa/enable', requireAdmin, (req, res) => {
  const admin = get('SELECT * FROM admins WHERE id = ?', [req.admin.id]);
  if (!admin?.totp_secret) {
    return res.status(400).json({ error: 'no_secret', message: 'Start two-factor setup first.' });
  }
  if (!verifyTotp(admin.totp_secret, req.body?.code)) {
    return res.status(400).json({ error: 'invalid_totp', message: 'Invalid authenticator code.' });
  }
  run('UPDATE admins SET totp_enabled = 1, updated_at = ? WHERE id = ?', [
    new Date().toISOString(),
    admin.id
  ]);
  audit(admin.username, '2fa_enabled', 'Two-factor authentication enabled', clientIp(req));
  res.json({ ok: true, message: 'Two-factor authentication enabled.' });
});

router.post('/2fa/disable', requireAdmin, (req, res) => {
  const admin = get('SELECT * FROM admins WHERE id = ?', [req.admin.id]);
  if (!verifyPassword(String(req.body?.password ?? ''), admin.password_hash)) {
    return res.status(401).json({ error: 'invalid_credentials', message: 'Password is incorrect.' });
  }
  if (Number(admin.totp_enabled) === 1 && !verifyTotp(admin.totp_secret, req.body?.code)) {
    return res.status(400).json({ error: 'invalid_totp', message: 'Invalid authenticator code.' });
  }
  run('UPDATE admins SET totp_enabled = 0, totp_secret = NULL, updated_at = ? WHERE id = ?', [
    new Date().toISOString(),
    admin.id
  ]);
  audit(admin.username, '2fa_disabled', 'Two-factor authentication disabled', clientIp(req));
  res.json({ ok: true, message: 'Two-factor authentication disabled.' });
});

/* ------------------------------------------------------------------ *
 * Settings / audit
 * ------------------------------------------------------------------ */
router.get('/settings', requireAdmin, (req, res) => {
  const allowlist = parseAllowlist();
  res.json({
    admin: { username: req.admin.username, totpEnabled: Number(req.admin.totp_enabled) === 1 },
    security: {
      passwordHashing: 'bcrypt (cost 12) over SHA-256 digest',
      passwordLength: 1000,
      credentialSource: ADMIN_PASSWORD
        ? 'environment (ADMIN_USERNAME / ADMIN_PASSWORD)'
        : 'one-time generated credential',
      sessionIdleMinutes: SESSION_IDLE_MINUTES,
      sessionAbsoluteHours: SESSION_ABSOLUTE_HOURS,
      rateLimit: '5 failed attempts / 15 minutes per IP',
      vpn: {
        configured: allowlist.length > 0,
        allowlist: allowlist.map((rule) => rule.entry),
        clientIp: clientIp(req),
        envVar: 'ADMIN_IP_ALLOWLIST'
      }
    },
    storage: {
      database: 'SQLite (file backed)',
      posterDirectory: 'data/posters',
      publicSiteAccess: 'open (no VPN required)'
    },
    environment: {
      vpnAllowlistRaw: ADMIN_IP_ALLOWLIST ? 'configured' : 'not configured',
      credentialManagedByEnv: Boolean(ADMIN_PASSWORD)
    }
  });
});

router.get('/audit', requireAdmin, (req, res) => {
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
  res.json({ entries: recentAudit(limit) });
});

/** Rotates the 1000 character administrator password (session invalidation). */
router.post('/password/rotate', requireAdmin, (req, res) => {
  if (!verifyPassword(String(req.body?.password ?? ''), req.admin.password_hash)) {
    return res.status(401).json({ error: 'invalid_credentials', message: 'Current password is incorrect.' });
  }
  const password = generateAdminPassword(1000);
  run('UPDATE admins SET password_hash = ?, updated_at = ? WHERE id = ?', [
    hashPassword(password),
    new Date().toISOString(),
    req.admin.id
  ]);
  run('DELETE FROM sessions WHERE admin_id = ? AND id != ?', [
    req.admin.id,
    crypto.createHash('sha256').update(req.sessionToken).digest('hex')
  ]);
  audit(req.admin.username, 'password_rotated', 'Administrator password rotated', clientIp(req));
  res.json({ ok: true, password, message: 'New administrator password generated. Store it safely.' });
});

export default router;
