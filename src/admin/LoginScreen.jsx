import { useEffect, useState } from 'react';
import { adminApi, copyText } from '../lib/api.js';
import { useToast } from './ui.jsx';
import Logo from '../components/Logo.jsx';
import { CopyIcon, ShieldIcon, ClockIcon, EyeIcon } from '../components/icons.jsx';

function SetupPanel({ onDone, network }) {
  const toast = useToast();
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [credential, setCredential] = useState(null);
  const [error, setError] = useState('');
  const [ownMode, setOwnMode] = useState(false);
  const [ownUser, setOwnUser] = useState('');
  const [ownPass, setOwnPass] = useState('');
  const [ownPass2, setOwnPass2] = useState('');

  const reveal = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const data = await adminApi.revealCredential(token.trim());
      setCredential(data);
      toast.push('Administrator credential released.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const claim = async (event) => {
    event.preventDefault();
    setError('');
    if (ownPass !== ownPass2) {
      setError('The two passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const data = await adminApi.claimCredential(token.trim(), ownUser.trim(), ownPass);
      setOwnPass('');
      setOwnPass2('');
      toast.push(`Administrator account set for ${data.username}.`);
      onDone();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    const ok = await copyText(credential.password);
    toast.push(ok ? 'Administrator password copied.' : 'Copy failed — select the text manually.', ok ? 'success' : 'error');
  };

  if (credential) {
    return (
      <div className="auth-card auth-card-wide">
        <h2>One-time administrator credential</h2>
        <p className="auth-note">
          Copy this password now and store it in a password manager. It is released exactly once and the server keeps
          only a bcrypt hash.
        </p>
        <div className="credential-box">
          <div className="credential-head">
            <span>Username: <strong>{credential.username}</strong></span>
            <span>{credential.password.length} characters</span>
          </div>
          <textarea readOnly value={credential.password} rows={6} spellCheck="false" aria-label="Administrator password" />
        </div>
        <div className="auth-actions">
          <button type="button" className="btn btn-primary" onClick={copy}>
            <CopyIcon width="16" height="16" /> Copy password
          </button>
          <button type="button" className="btn btn-ghost" onClick={onDone}>
            Continue to sign in
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="auth-card">
      <h2>Administrator setup</h2>
      <p className="auth-note">
        The platform generated a 1000-character password. Enter the one-time setup token printed in the server console
        to release it, or use the same token to set your own username and password. The token is valid once.
      </p>
      {network?.allowlistConfigured ? (
        <p className="auth-net">
          <ShieldIcon width="15" height="15" /> Network allowlist active · your IP {network.ip}
        </p>
      ) : null}
      <form onSubmit={reveal} className="auth-form">
        <label htmlFor="setup-token">Setup token</label>
        <input
          id="setup-token"
          value={token}
          onChange={(event) => setToken(event.target.value)}
          placeholder="Paste the token from the server log"
          autoComplete="off"
          spellCheck="false"
          required
        />
        {error ? <p className="form-error">{error}</p> : null}
        <button type="submit" className="btn btn-primary" disabled={busy || !token.trim()}>
          {busy ? 'Verifying…' : 'Reveal credential'}
        </button>
      </form>
      <button
        type="button"
        className="btn btn-ghost"
        onClick={() => {
          setOwnMode((value) => !value);
          setError('');
        }}
      >
        {ownMode ? 'Use the generated password instead' : 'Set my own username and password'}
      </button>
      {ownMode ? (
        <form onSubmit={claim} className="auth-form">
          <label htmlFor="own-username">Username</label>
          <input
            id="own-username"
            value={ownUser}
            onChange={(event) => setOwnUser(event.target.value)}
            placeholder="mana-movies"
            autoComplete="username"
            spellCheck="false"
            required
          />
          <label htmlFor="own-password">New password</label>
          <input
            id="own-password"
            type="password"
            value={ownPass}
            onChange={(event) => setOwnPass(event.target.value)}
            autoComplete="new-password"
            minLength={12}
            required
          />
          <label htmlFor="own-password-confirm">Confirm password</label>
          <input
            id="own-password-confirm"
            type="password"
            value={ownPass2}
            onChange={(event) => setOwnPass2(event.target.value)}
            autoComplete="new-password"
            minLength={12}
            required
          />
          {error ? <p className="form-error">{error}</p> : null}
          <button
            type="submit"
            className="btn btn-primary"
            disabled={busy || !token.trim() || !ownUser.trim() || !ownPass || !ownPass2}
          >
            {busy ? 'Saving…' : 'Save my credentials'}
          </button>
        </form>
      ) : null}
      <p className="auth-foot">
        Lost the token? Run <code>npm run admin:credentials</code> on the server to generate a new one.
      </p>
    </div>
  );
}

export default function LoginScreen({ setup, network, onAuthenticated, onSetupComplete }) {
  const toast = useToast();
  const [mode, setMode] = useState(setup?.setupRequired ? 'setup' : 'login');
  const [password, setPassword] = useState('');
  const [totp, setTotp] = useState('');
  const [needsTotp, setNeedsTotp] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (setup?.setupRequired) setMode('setup');
  }, [setup?.setupRequired]);

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const data = await adminApi.login(password, totp);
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

        {mode === 'setup' ? (
          <SetupPanel
            network={network}
            onDone={() => {
              onSetupComplete();
              setMode('login');
            }}
          />
        ) : (
          <div className="auth-card">
            <h2>Administrator sign in</h2>
            <p className="auth-note">Enter the 1000-character administrator password issued during setup.</p>
            <form onSubmit={submit} className="auth-form">
              <label htmlFor="admin-password">Administrator password</label>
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
              <button type="submit" className="btn btn-primary" disabled={busy || !password}>
                {busy ? 'Signing in…' : 'Sign in'}
              </button>
            </form>
            {setup?.setupRequired ? (
              <p className="auth-foot">
                First run? <button type="button" className="link-btn" onClick={() => setMode('setup')}>Complete credential setup</button>
              </p>
            ) : (
              <p className="auth-foot">Protected route. Unauthorized access attempts are logged.</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
