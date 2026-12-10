import { useCallback, useEffect, useState } from 'react';
import { adminApi, copyText, timeAgo } from '../lib/api.js';
import { useToast } from './ui.jsx';
import { ShieldIcon, CopyIcon, CheckIcon, ClockIcon, FilmIcon } from '../components/icons.jsx';

export default function Settings() {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [audit, setAudit] = useState([]);
  const [error, setError] = useState('');
  const [twoFactor, setTwoFactor] = useState(null);
  const [code, setCode] = useState('');
  const [disablePassword, setDisablePassword] = useState('');
  const [disableCode, setDisableCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [newPassword, setNewPassword] = useState('');

  const load = useCallback(async () => {
    try {
      const [settings, log] = await Promise.all([adminApi.settings(), adminApi.audit(20)]);
      setData(settings);
      setAudit(log.entries || []);
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const startTwoFactor = async () => {
    setBusy(true);
    try {
      const result = await adminApi.setup2fa();
      setTwoFactor(result);
      toast.push('Scan the secret in your authenticator app.');
    } catch (err) {
      toast.push(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const enableTwoFactor = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      await adminApi.enable2fa(code.trim());
      toast.push('Two-factor authentication enabled.');
      setTwoFactor(null);
      setCode('');
      await load();
    } catch (err) {
      toast.push(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const disableTwoFactor = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      await adminApi.disable2fa(disablePassword, disableCode.trim());
      toast.push('Two-factor authentication disabled.');
      setDisablePassword('');
      setDisableCode('');
      await load();
    } catch (err) {
      toast.push(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const rotate = async () => {
    setBusy(true);
    try {
      const result = await adminApi.rotatePassword();
      setNewPassword(result.password);
      toast.push('New administrator password generated. Store it safely.');
    } catch (err) {
      toast.push(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const copyNewPassword = async () => {
    const ok = await copyText(newPassword);
    toast.push(ok ? 'Administrator password copied.' : 'Copy failed — select the text manually.', ok ? 'success' : 'error');
  };

  if (error) return <div className="notice warn">{error}</div>;
  if (!data) return <div className="notice">Loading settings…</div>;

  const { admin, security, storage, environment } = data;

  return (
    <div className="stack">
      <div className="two-col">
        <section className="panel">
          <div className="panel-head">
            <h2>
              <ShieldIcon width="17" height="17" /> Administrator
            </h2>
          </div>
          <dl className="kv">
            <dt>Username</dt>
            <dd>{admin.username}</dd>
            <dt>Password</dt>
            <dd>{security.passwordLength}-character generated password</dd>
            <dt>Hashing</dt>
            <dd>{security.passwordHashing}</dd>
            <dt>Two-factor</dt>
            <dd>{admin.totpEnabled ? 'Enabled (TOTP)' : 'Not enabled'}</dd>
          </dl>

          {admin.totpEnabled ? (
            <form onSubmit={disableTwoFactor} className="settings-form">
              <h3>Disable two-factor</h3>
              <div className="field">
                <label htmlFor="disable-password">Administrator password</label>
                <input
                  id="disable-password"
                  className="input"
                  type="password"
                  value={disablePassword}
                  onChange={(event) => setDisablePassword(event.target.value)}
                  autoComplete="current-password"
                />
              </div>
              <div className="field">
                <label htmlFor="disable-code">Authenticator code</label>
                <input
                  id="disable-code"
                  className="input"
                  value={disableCode}
                  onChange={(event) => setDisableCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                  inputMode="numeric"
                />
              </div>
              <button type="submit" className="btn btn-ghost btn-sm" disabled={busy || !disablePassword || !disableCode}>
                Disable two-factor
              </button>
            </form>
          ) : twoFactor ? (
            <form onSubmit={enableTwoFactor} className="settings-form">
              <h3>Finish two-factor setup</h3>
              <p className="field-hint">Add this secret to your authenticator app, then enter the 6-digit code.</p>
              <code className="secret-code">{twoFactor.secret}</code>
              <div className="url-cell">
                <code className="url-mono">{twoFactor.otpauth}</code>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Copy otpauth URI"
                  onClick={async () => {
                    const ok = await copyText(twoFactor.otpauth);
                    toast.push(ok ? 'otpauth URI copied.' : 'Copy failed.', ok ? 'success' : 'error');
                  }}
                >
                  <CopyIcon width="15" height="15" />
                </button>
              </div>
              <div className="field">
                <label htmlFor="enable-code">Authenticator code</label>
                <input
                  id="enable-code"
                  className="input"
                  value={code}
                  onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                  inputMode="numeric"
                  placeholder="123456"
                />
              </div>
              <button type="submit" className="btn btn-primary btn-sm" disabled={busy || code.length < 6}>
                <CheckIcon width="14" height="14" /> Enable two-factor
              </button>
            </form>
          ) : (
            <button type="button" className="btn btn-ghost btn-sm" onClick={startTwoFactor} disabled={busy}>
              Start two-factor setup
            </button>
          )}
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2>
              <ClockIcon width="17" height="17" /> Sessions &amp; rate limits
            </h2>
          </div>
          <dl className="kv">
            <dt>Idle timeout</dt>
            <dd>{security.sessionIdleMinutes} minutes</dd>
            <dt>Absolute timeout</dt>
            <dd>{security.sessionAbsoluteHours} hours</dd>
            <dt>Login rate limit</dt>
            <dd>{security.rateLimit}</dd>
            <dt>Cookie</dt>
            <dd>HttpOnly · SameSite=Strict · Secure on HTTPS</dd>
          </dl>
          <div className="notice" style={{ marginTop: 16 }}>
            <strong>Rotate the administrator password</strong>
            <p style={{ marginTop: 6 }}>
              Generates a fresh 1000-character password, invalidates every session and shows the new credential once.
            </p>
            {newPassword ? (
              <>
                <code className="secret-code">{newPassword}</code>
                <button type="button" className="btn btn-primary btn-sm" onClick={copyNewPassword}>
                  <CopyIcon width="14" height="14" /> Copy new password
                </button>
              </>
            ) : (
              <button type="button" className="btn btn-ghost btn-sm" onClick={rotate} disabled={busy}>
                Rotate password now
              </button>
            )}
          </div>
        </section>
      </div>

      <div className="two-col">
        <section className="panel">
          <div className="panel-head">
            <h2>
              <ShieldIcon width="17" height="17" /> VPN / network allowlist
            </h2>
            <span className="panel-sub">{security.vpn.configured ? 'Enforced' : 'Not configured'}</span>
          </div>
          <dl className="kv">
            <dt>Status</dt>
            <dd>{security.vpn.configured ? 'Admin access restricted to approved networks' : 'Open — configure before production'}</dd>
            <dt>Your IP</dt>
            <dd>{security.vpn.clientIp}</dd>
            <dt>Allowlist</dt>
            <dd>{security.vpn.allowlist.length ? security.vpn.allowlist.join(', ') : '—'}</dd>
            <dt>Environment</dt>
            <dd>
              <code>{security.vpn.envVar}</code> · {environment.vpnAllowlistRaw}
            </dd>
            <dt>Public site</dt>
            <dd>{storage.publicSiteAccess}</dd>
          </dl>
          <div className="notice" style={{ marginTop: 16 }}>
            <strong>How enforcement works</strong>
            <p style={{ marginTop: 6 }}>
              Set <code>ADMIN_IP_ALLOWLIST</code> to your WireGuard / OpenVPN / Tailscale address or CIDR range (for
              example <code>10.8.0.0/24,100.64.0.0/10</code>). The server then rejects every <code>/admin</code> page and
              admin API call from other addresses with HTTP 403, while the public website stays open.
            </p>
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2>
              <FilmIcon width="17" height="17" /> Storage
            </h2>
          </div>
          <dl className="kv">
            <dt>Database</dt>
            <dd>{storage.database}</dd>
            <dt>Posters</dt>
            <dd>
              <code>{storage.posterDirectory}</code>
            </dd>
            <dt>Private URLs</dt>
            <dd>Server-side only · admin reads are audited</dd>
          </dl>
        </section>
      </div>

      <section className="panel">
        <div className="panel-head">
          <h2>Audit trail</h2>
          <span className="panel-sub">Last {audit.length} events</span>
        </div>
        {audit.length === 0 ? (
          <p className="panel-empty">No events recorded yet.</p>
        ) : (
          <div className="scroll-x">
            <table className="data">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Action</th>
                  <th>Detail</th>
                  <th>Actor</th>
                  <th>IP</th>
                </tr>
              </thead>
              <tbody>
                {audit.map((entry) => (
                  <tr key={entry.id}>
                    <td>{timeAgo(entry.created_at || entry.createdAt)}</td>
                    <td>{entry.action}</td>
                    <td>{entry.detail || '—'}</td>
                    <td>{entry.actor || '—'}</td>
                    <td>{entry.ip || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
