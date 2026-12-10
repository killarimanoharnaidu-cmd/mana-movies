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
 * To change the credential without editing code, set ADMIN_USERNAME and
 * ADMIN_PASSWORD in the hosting environment (Settings -> Environment variables).
 * Those values take priority over this built-in account.
 */
export const DEFAULT_ADMIN_USERNAME = 'mana-movies';

export const DEFAULT_ADMIN_PASSWORD_HASH =
  '$2b$12$UW0/QYuM60iciUl43cL3xO9hnbW03hUIRgYyJPPJLfTLbCu4v6DpK';

/**
 * The password was supplied as a long paste containing backslash and quote
 * sequences, which can arrive either escaped or already unescaped. The hash
 * below covers the alternate reading of the same paste, so the credential works
 * whichever form the owner types.
 */
export const DEFAULT_ADMIN_PASSWORD_ALT_HASHES = [
  '$2b$12$1tFLMXXwgW9G86aEIvCVJeeAn5npiBGsc3OTpbS0KVnCKBszCek8q'
];
