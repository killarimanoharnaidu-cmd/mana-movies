import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();

/** Storage locations (overridable with DATA_DIR for tests / volumes). */
export const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(rootDir, 'data');
export const POSTER_DIR = path.join(DATA_DIR, 'posters');
export const DB_FILE = path.join(DATA_DIR, 'mana-movies.db');
export const DIST_DIR = path.join(rootDir, 'dist');

export const PORT = Number(process.env.PORT || 3000);
export const HOST = process.env.HOST || '0.0.0.0';

/** The fixed release-year categories managed by the platform. */
export const YEARS = [2027, 2026, 2025, 2024, 2023, 2022];

/** Session policy: sliding idle timeout plus a hard absolute lifetime. */
export const SESSION_IDLE_MINUTES = Number(process.env.SESSION_IDLE_MINUTES || 30);
export const SESSION_ABSOLUTE_HOURS = Number(process.env.SESSION_ABSOLUTE_HOURS || 8);
export const SESSION_COOKIE = 'mm_admin_session';

/** Brute-force protection. */
export const MAX_LOGIN_FAILURES = Number(process.env.MAX_LOGIN_FAILURES || 5);
export const LOGIN_WINDOW_MINUTES = Number(process.env.LOGIN_WINDOW_MINUTES || 15);
export const LOGIN_LOCK_MINUTES = Number(process.env.LOGIN_LOCK_MINUTES || 15);

/** Number of reverse-proxy hops in front of the app (AppJet edge = 1). */
export const TRUST_PROXY = process.env.TRUST_PROXY ?? '1';

/**
 * Comma separated list of VPN / trusted networks allowed to reach the admin
 * portal. Empty string means "not configured" and admin access is not
 * IP-restricted (public website is never restricted either way).
 */
export const ADMIN_IP_ALLOWLIST = process.env.ADMIN_IP_ALLOWLIST || '';

export const POSTER_MAX_BYTES = 5 * 1024 * 1024;
export const ADMIN_USERNAME = process.env.ADMIN_USERNAME || 'mana-movies';

/**
 * Optional fixed administrator password supplied through the environment.
 * When present it replaces the generated one-time credential: only its bcrypt
 * hash is stored, and it survives redeploys because the environment is
 * re-applied on every boot.
 */
export const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';

fs.mkdirSync(POSTER_DIR, { recursive: true });
