import Database from 'better-sqlite3';
import { DB_FILE } from './config.js';

/** Real SQLite database (file backed, WAL mode) for the whole platform. */
const db = new Database(DB_FILE);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');

db.exec(`
CREATE TABLE IF NOT EXISTS admins (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  totp_secret   TEXT,
  totp_enabled  INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

-- One-time administrator credential hand-off. The generated password is only
-- stored AES-256-GCM encrypted under the setup token, and the ciphertext is
-- destroyed as soon as the credential has been revealed once.
CREATE TABLE IF NOT EXISTS admin_setup (
  id                INTEGER PRIMARY KEY CHECK (id = 1),
  token_hash        TEXT NOT NULL,
  enc_credential    TEXT NOT NULL,
  created_at        TEXT NOT NULL,
  revealed_at       TEXT,
  attempts          INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS sessions (
  id                  TEXT PRIMARY KEY,
  admin_id            INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
  ip                  TEXT,
  user_agent          TEXT,
  created_at          TEXT NOT NULL,
  last_seen_at        TEXT NOT NULL,
  idle_expires_at     TEXT NOT NULL,
  absolute_expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS login_attempts (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  ip      TEXT NOT NULL,
  kind    TEXT NOT NULL,
  success INTEGER NOT NULL,
  ts      TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS movies (
  id            TEXT PRIMARY KEY,
  title         TEXT NOT NULL,
  release_year  INTEGER NOT NULL,
  language      TEXT NOT NULL,
  genre         TEXT NOT NULL,
  description   TEXT NOT NULL,
  private_url   TEXT NOT NULL,
  poster_file   TEXT,
  poster_mime   TEXT,
  status        TEXT NOT NULL DEFAULT 'draft',
  search_blob   TEXT NOT NULL DEFAULT '',
  deleted_at    TEXT,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_movies_year ON movies(release_year);
CREATE INDEX IF NOT EXISTS idx_movies_status ON movies(status, deleted_at);
CREATE INDEX IF NOT EXISTS idx_movies_created ON movies(created_at DESC);

CREATE TABLE IF NOT EXISTS audit_log (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  actor   TEXT,
  action  TEXT NOT NULL,
  detail  TEXT,
  ip      TEXT,
  ts      TEXT NOT NULL
);
`);

/** Lowercase, collapse whitespace, trim: the canonical search form. */
export function normalizeText(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildSearchBlob(movie) {
  return normalizeText(
    [movie.title, movie.genre, movie.language, movie.description, movie.release_year]
      .filter(Boolean)
      .join(' ')
  );
}

const nowIso = () => new Date().toISOString();

export function audit(actor, action, detail, ip) {
  db.prepare(
    'INSERT INTO audit_log (actor, action, detail, ip, ts) VALUES (?, ?, ?, ?, ?)'
  ).run(actor || null, action, detail || null, ip || null, nowIso());
}

export function recentAudit(limit = 8) {
  return db
    .prepare('SELECT id, actor, action, detail, ts FROM audit_log ORDER BY id DESC LIMIT ?')
    .all(limit);
}

/* ------------------------------------------------------------------ *
 * Public-facing serialisation: an explicit allow-list of fields.
 * The private movie URL is NEVER part of a public response.
 * ------------------------------------------------------------------ */
export function toPublicMovie(row) {
  if (!row) return null;
  return {
    id: row.id,
    title: row.title,
    releaseYear: row.release_year,
    language: row.language,
    genre: row.genre,
    description: row.description,
    posterUrl: row.poster_file ? `/media/posters/${row.poster_file}` : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

export function maskUrl(url) {
  if (!url) return '';
  try {
    const parsed = new URL(url);
    const tail = parsed.pathname.replace(/\/+$/, '').slice(-4) || parsed.hostname.slice(-4);
    return `${parsed.protocol}//${parsed.hostname}/…${tail}`;
  } catch {
    return '••••••••';
  }
}

/** Admin serialisation: everything except the raw private URL. */
export function toAdminMovie(row) {
  if (!row) return null;
  return {
    ...toPublicMovie(row),
    status: row.status,
    privateUrlMasked: maskUrl(row.private_url),
    hasPrivateUrl: Boolean(row.private_url),
    trashedAt: row.deleted_at,
    deleted: Boolean(row.deleted_at)
  };
}

export default db;
