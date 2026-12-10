import { useState } from 'react';
import { adminApi } from '../lib/api.js';
import { useToast } from './ui.jsx';
import Logo from '../components/Logo.jsx';
import { ShieldIcon, ClockIcon, EyeIcon } from '../components/icons.jsx';

/**
 * Administrator sign in.
 *
 * The portal uses a plain username + password pair - there is no setup token
 * and no first-run claim step. Credentials are checked against the bcrypt hash
 * on the server; the password is never stored or logged in plaintext.
 */
export default function LoginScreen({ account, network, onAuthenticated }) {
  const toast = useToast();
  const [username, setUsername] = useState(account?.username || '');
  const [password, setPassword] = useState('');
  const [totp, setTotp] = useState('');
  const [needsTotp, setNeedsTotp] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const data = await adminApi.login(username.trim(), password, totp);
      setPassword('');
      setTotp('');
      toast.push('Signed in to the admin portal.');
      onAuthenticated(data);
    } catch (err) {
      if (err.code === 'totp_required' || err.code === 'invalid_totp') {
        setNeedsTotp(true);
        setError(err.message);
      } else {
        setError(
          err.payload?.remaining !== undefined && err.status === 401
            ? `${err.message} ${err.payload.remaining} attempt(s) remaining before this IP is locked.`
            : err.message
        );
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-shell">
        <div className="auth-intro">
          <Logo to="/admin" />
          <span className="badge badge-red">
            <ShieldIcon width="14" height="14" /> Private admin portal
          </span>
          <h1>Manage the Telugu movie catalogue.</h1>
          <p>
            This portal is separate from the public website and protected by administrator authentication, expiring
            sessions and an optional VPN allowlist.
          </p>
          <ul className="auth-points">
            <li>
              <ClockIcon width="16" height="16" /> Sessions expire automatically
            </li>
            <li>
              <ShieldIcon width="16" height="16" /> Rate-limited login, bcrypt hashing
            </li>
            <li>
              <EyeIcon width="16" height="16" /> Private movie URLs never reach the public site
            </li>
          </ul>
          {network?.allowlistConfigured ? (
            <p className="auth-net">
              VPN allowlist: {network.allowlist.join(', ')} · your IP {network.ip}
            </p>
          ) : null}
        </div>

        <div className="auth-card">
          <h2>Administrator sign in</h2>
          <p className="auth-note">Sign in with your administrator username and password.</p>
          <form onSubmit={submit} className="auth-form">
            <label htmlFor="admin-username">Username</label>
            <input
              id="admin-username"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              placeholder="mana-movies"
              autoComplete="username"
              spellCheck="false"
              autoCapitalize="none"
              required
            />
            <label htmlFor="admin-password">Password</label>
            <div className="password-field">
              <input
                id="admin-password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password"
                spellCheck="false"
                required
              />
              <button
                type="button"
                className="password-toggle"
                onClick={() => setShowPassword((value) => !value)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                <EyeIcon width="16" height="16" />
              </button>
            </div>
            {needsTotp ? (
              <>
                <label htmlFor="admin-totp">Two-factor code</label>
                <input
                  id="admin-totp"
                  value={totp}
                  onChange={(event) => setTotp(event.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="6-digit authenticator code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                />
              </>
            ) : null}
            {error ? <p className="form-error">{error}</p> : null}
            <button type="submit" className="btn btn-primary" disabled={busy || !username.trim() || !password}>
              {busy ? 'Signing in…' : 'Sign in'}
            </button>
          </form>
          <p className="auth-foot">
            Protected route. Unauthorized access attempts are logged.
          </p>
        </div>
      </div>
    </div>
  );
}
