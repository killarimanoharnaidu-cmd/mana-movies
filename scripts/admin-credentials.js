#!/usr/bin/env node
/**
 * Rotates the administrator credential from the server console.
 * The new 1000-character password is printed once, in this terminal only,
 * and stored as a bcrypt hash. All existing admin sessions are invalidated.
 *
 *   npm run admin:reset
 */
import { get, run } from '../server/db.js';
import { generateAdminPassword, hashPassword } from '../server/security.js';
import { ADMIN_USERNAME } from '../server/config.js';

const admin = get('SELECT * FROM admins WHERE username = ?', [ADMIN_USERNAME]);
if (!admin) {
  console.error('Administrator account does not exist yet. Start the server once to prepare it.');
  process.exit(1);
}

const password = generateAdminPassword(1000);
run('UPDATE admins SET password_hash = ?, totp_secret = NULL, totp_enabled = 0, updated_at = ? WHERE id = ?', [
  hashPassword(password),
  new Date().toISOString(),
  admin.id
]);
run('DELETE FROM sessions WHERE admin_id = ?', [admin.id]);
run('DELETE FROM login_attempts', []);

console.log('\nNew administrator password (store it in a password manager NOW):\n');
console.log(password);
console.log(`\nLength: ${password.length} characters. All admin sessions and 2FA were reset.\n`);
