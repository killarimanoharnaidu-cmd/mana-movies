import { useCallback, useEffect, useState } from 'react';
import { Link, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { adminApi } from '../lib/api.js';
import { ToastProvider, useToast } from './ui.jsx';
import LoginScreen from './LoginScreen.jsx';
import Dashboard from './Dashboard.jsx';
import ManageMovies from './ManageMovies.jsx';
import MovieForm from './MovieForm.jsx';
import Trash from './Trash.jsx';
import Settings from './Settings.jsx';
import Logo from '../components/Logo.jsx';
import {
  GridIcon,
  FilmIcon,
  PlusIcon,
  UploadIcon,
  TrashIcon,
  SettingsIcon,
  LogoutIcon,
  MenuIcon,
  ShieldIcon
} from '../components/icons.jsx';

const NAV = [
  { to: '/admin', label: 'Dashboard', icon: GridIcon, end: true },
  { to: '/admin/movies/new', label: 'Add Movie', icon: PlusIcon, end: true },
  { to: '/admin/movies', label: 'Manage Movies', icon: FilmIcon, end: true },
  { to: '/admin/trash', label: 'Deleted Movies', icon: TrashIcon, end: true },
  { to: '/admin/settings', label: 'Settings', icon: SettingsIcon, end: true }
];

const TITLES = [
  { match: /^\/admin$/, title: 'Dashboard' },
  { match: /^\/admin\/movies\/new$/, title: 'Add Movie' },
  { match: /^\/admin\/movies\/[^/]+\/edit$/, title: 'Edit Movie' },
  { match: /^\/admin\/movies$/, title: 'Manage Movies' },
  { match: /^\/admin\/trash$/, title: 'Deleted Movies' },
  { match: /^\/admin\/settings$/, title: 'Admin Settings' }
];

function AdminShell({ session, network, onLogout }) {
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const title = TITLES.find((entry) => entry.match.test(location.pathname))?.title || 'Admin';

  useEffect(() => {
    setOpen(false);
  }, [location.pathname]);

  return (
    <div className="admin-shell">
      {open ? <div className="admin-backdrop" onClick={() => setOpen(false)} role="presentation" /> : null}
      <aside className={`admin-sidebar${open ? ' open' : ''}`}>
        <Link to="/admin" className="admin-brand">
          <Logo compact markOnly asLink={false} />
          <div>
            <div className="admin-brand-name">Mana Movies</div>
            <div className="admin-brand-tag">Admin control room</div>
          </div>
        </Link>

        <div className="admin-sidebar-upload">
          <Link to="/admin/movies/new" className="btn btn-primary btn-block">
            <UploadIcon width="16" height="16" /> Upload movie
          </Link>
        </div>

        <nav className="admin-nav" aria-label="Admin navigation">
          <div className="admin-nav-label">Catalogue</div>
          {NAV.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink key={item.to} to={item.to} end={item.end} className="admin-link">
                <Icon width="17" height="17" />
                {item.label}
              </NavLink>
            );
          })}
          <div className="admin-nav-label">Public site</div>
          <Link to="/" target="_blank" rel="noreferrer" className="admin-link">
            <GridIcon width="17" height="17" />
            Open public website
          </Link>
        </nav>

        <div className="admin-sidebar-foot">
          <div className="admin-user">
            <div className="admin-avatar">{(session?.admin?.username || 'A').slice(0, 1).toUpperCase()}</div>
            <div>
              <div className="admin-user-name">{session?.admin?.username || 'administrator'}</div>
              <div className="admin-user-role">
                {session?.admin?.totpEnabled ? '2FA active' : 'Password only'}
              </div>
            </div>
          </div>
          <button type="button" className="admin-link" onClick={onLogout} style={{ width: '100%' }}>
            <LogoutIcon width="17" height="17" />
            Sign out
          </button>
          {network?.allowlistConfigured ? (
            <p className="admin-vpn">
              <ShieldIcon width="13" height="13" /> VPN allowlist active
            </p>
          ) : (
            <p className="admin-vpn admin-vpn-off">
              <ShieldIcon width="13" height="13" /> Allowlist not configured
            </p>
          )}
        </div>
      </aside>

      <div className="admin-main">
        <header className="admin-topbar">
          <button type="button" className="admin-menu-btn" onClick={() => setOpen(true)} aria-label="Open menu">
            <MenuIcon width="20" height="20" />
          </button>
          <h1>{title}</h1>
          <span className="spacer" />
          <Link to="/admin/movies/new" className="btn btn-primary btn-sm admin-topbar-upload">
            <UploadIcon width="15" height="15" /> Upload movie
          </Link>
        </header>
        <div className="admin-content">
          <Routes>
            <Route index element={<Dashboard />} />
            <Route path="movies" element={<ManageMovies />} />
            <Route path="movies/new" element={<MovieForm />} />
            <Route path="movies/:id/edit" element={<MovieForm />} />
            <Route path="trash" element={<Trash />} />
            <Route path="settings" element={<Settings />} />
            <Route path="*" element={<Navigate to="/admin" replace />} />
          </Routes>
        </div>
      </div>
    </div>
  );
}

function AdminGate() {
  const toast = useToast();
  const [state, setState] = useState({ loading: true, session: null, account: null, network: null, error: '' });

  const bootstrap = useCallback(async () => {
    try {
      const [status, session] = await Promise.all([
        adminApi.network().catch(() => null),
        adminApi.session().catch(() => null)
      ]);
      setState({
        loading: false,
        account: status?.account || null,
        session: session?.authenticated ? session : null,
        network: session?.network || status?.network || null,
        error: ''
      });
    } catch (err) {
      setState({ loading: false, session: null, account: null, network: null, error: err.message });
    }
  }, []);

  useEffect(() => {
    bootstrap();
  }, [bootstrap]);

  const logout = async () => {
    try {
      await adminApi.logout();
    } catch {
      /* session already gone */
    }
    setState((prev) => ({ ...prev, session: null }));
    toast.push('Signed out of the admin portal.');
  };

  if (state.loading) {
    return (
      <div className="auth-wrap">
        <div className="auth-card">
          <div className="auth-brand">
            <Logo compact asLink={false} />
          </div>
          <p className="auth-sub">Checking administrator session…</p>
        </div>
      </div>
    );
  }

  if (!state.session) {
    return (
      <LoginScreen
        account={state.account}
        network={state.network}
        onAuthenticated={(data) =>
          setState((prev) => ({
            ...prev,
            session: { authenticated: true, admin: data.admin, session: data.session },
            network: data.network || prev.network
          }))
        }
      />
    );
  }

  return <AdminShell session={state.session} network={state.network} onLogout={logout} />;
}

export default function AdminApp() {
  return (
    <ToastProvider>
      <AdminGate />
    </ToastProvider>
  );
}
