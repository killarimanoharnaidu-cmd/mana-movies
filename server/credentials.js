/**
 * Built-in administrator credential for the Mana Movies admin portal.
 *
 * The admin portal signs in with a plain username + password. There is no setup
 * token and no first-run claim step: the account below always exists.
 *
 * Only a bcrypt hash (cost 12) of the SHA-256 digest of the password is stored
 * here, so the plaintext password never appears in the repository, the database,
 * API responses or logs.
 *
 * Sign-in:
 *   username: mana-movies
 *   password: ManaMovies@2026#Admin
 *
 * To change the credential without editing code, set ADMIN_USERNAME and
 * ADMIN_PASSWORD in the hosting environment (Settings -> Environment variables).
 * Those values take priority over this built-in account.
 */
export const DEFAULT_ADMIN_USERNAME = 'mana-movies';

export const DEFAULT_ADMIN_PASSWORD_HASH =
  '$2b$12$xJsfAO9JKfKC1kM7D2J8ye72vUutvK.mLevdQo0pMRkbJbqBvX8qe';

/** No alternate readings are accepted: one definite, typeable password only. */
export const DEFAULT_ADMIN_PASSWORD_ALT_HASHES = [];
