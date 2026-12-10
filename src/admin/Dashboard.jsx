import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { adminApi, timeAgo } from '../lib/api.js';
import { useToast } from './ui.jsx';
import { FilmIcon, CheckIcon, PlusIcon, TrashIcon, ChartIcon, ChevronRight, UploadIcon } from '../components/icons.jsx';

function StatCard({ label, value, hint, icon: Icon, tone }) {
  return (
    <div className={`stat-card${tone ? ` stat-${tone}` : ''}`}>
      <div className="stat-icon">
        <Icon width="18" height="18" />
      </div>
      <div>
        <div className="stat-value">{value}</div>
        <div className="stat-label">{label}</div>
        {hint ? <div className="stat-hint">{hint}</div> : null}
      </div>
    </div>
  );
}

export default function Dashboard() {
  const toast = useToast();
  const [stats, setStats] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    adminApi
      .stats()
      .then((data) => {
        if (active) setStats(data);
      })
      .catch((err) => {
        if (!active) return;
        setError(err.message);
        toast.push(err.message, 'error');
      });
    return () => {
      active = false;
    };
  }, [toast]);

  if (error) {
    return <div className="notice warn">{error}</div>;
  }

  if (!stats) {
    return (
      <div className="stat-grid">
        {[0, 1, 2, 3].map((key) => (
          <div key={key} className="stat-card skeleton-card" />
        ))}
      </div>
    );
  }

  const maxYear = Math.max(1, ...stats.byYear.map((row) => row.count));

  return (
    <div className="stack">
      <section className="admin-upload-hero">
        <div>
          <span className="admin-upload-eyebrow">Movie upload</span>
          <h2>Upload a Telugu movie</h2>
          <p>
            Pick a poster (JPG, JPEG, PNG or WebP up to 5 MB), fill in the title, year, language, genre,
            description and the private URL, then publish — the movie appears on the public site and in its
            year collection immediately.
          </p>
        </div>
        <div className="admin-upload-hero-actions">
          <Link to="/admin/movies/new" className="btn btn-primary">
            <UploadIcon width="16" height="16" /> Upload a movie
          </Link>
          <Link to="/admin/movies" className="btn btn-ghost">
            Manage catalogue
          </Link>
        </div>
      </section>

      <div className="stat-grid">
        <StatCard label="Total movies" value={stats.totals.all} hint="Live catalogue records" icon={FilmIcon} />
        <StatCard label="Published" value={stats.totals.published} hint="Visible on the public site" icon={CheckIcon} tone="ok" />
        <StatCard label="Drafts" value={stats.totals.drafts} hint="Saved but not public" icon={UploadIcon} />
        <StatCard label="In trash" value={stats.totals.trashed} hint="Hidden from both portals" icon={TrashIcon} tone="danger" />
      </div>

      <div className="two-col">
        <section className="panel">
          <div className="panel-head">
            <h2>
              <ChartIcon width="17" height="17" /> Movies by year
            </h2>
            <span className="panel-sub">Published and draft records</span>
          </div>
          <div className="year-bars">
            {stats.byYear.map((row) => (
              <div key={row.year} className="year-bar-row">
                <span className="year-bar-label">{row.year}</span>
                <div className="year-bar-track">
                  <div className="year-bar-fill" style={{ width: `${Math.max(3, (row.count / maxYear) * 100)}%` }} />
                </div>
                <span className="year-bar-count">{row.count}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2>Quick actions</h2>
          </div>
          <div className="quick-actions">
            <Link to="/admin/movies/new" className="quick-action">
              <span className="quick-icon">
                <PlusIcon width="17" height="17" />
              </span>
              <span>
                <strong>Add a new movie</strong>
                <small>Upload a poster and publish instantly</small>
              </span>
              <ChevronRight width="16" height="16" />
            </Link>
            <Link to="/admin/movies" className="quick-action">
              <span className="quick-icon">
                <FilmIcon width="17" height="17" />
              </span>
              <span>
                <strong>Manage the catalogue</strong>
                <small>Edit titles, posters, status and private URLs</small>
              </span>
              <ChevronRight width="16" height="16" />
            </Link>
            <Link to="/admin/trash" className="quick-action">
              <span className="quick-icon">
                <TrashIcon width="17" height="17" />
              </span>
              <span>
                <strong>Review deleted movies</strong>
                <small>Restore or permanently erase a record</small>
              </span>
              <ChevronRight width="16" height="16" />
            </Link>
          </div>
        </section>
      </div>

      <div className="two-col">
        <section className="panel">
          <div className="panel-head">
            <h2>Recently uploaded</h2>
            <Link to="/admin/movies" className="link-more">
              Manage all <ChevronRight width="14" height="14" />
            </Link>
          </div>
          {stats.recentlyUploaded.length === 0 ? (
            <div className="empty-state">
              <h3>No movies yet</h3>
              <p>Upload your first Telugu movie to populate the public catalogue.</p>
              <Link to="/admin/movies/new" className="btn btn-primary">
                <PlusIcon width="15" height="15" /> Add movie
              </Link>
            </div>
          ) : (
            <ul className="recent-list">
              {stats.recentlyUploaded.map((movie) => (
                <li key={movie.id} className="recent-item">
                  {movie.posterUrl ? (
                    <img src={movie.posterUrl} alt="" className="recent-thumb" loading="lazy" />
                  ) : (
                    <div className="recent-thumb recent-thumb-empty" />
                  )}
                  <div className="recent-copy">
                    <strong>{movie.title}</strong>
                    <small>
                      {movie.releaseYear} · {movie.language} · {movie.genre}
                    </small>
                  </div>
                  <span className={`status-pill status-${movie.status}`}>{movie.status}</span>
                  <Link to={`/admin/movies/${movie.id}/edit`} className="btn btn-quiet btn-sm">
                    Edit
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2>Recent admin activity</h2>
            <span className="panel-sub">Audit trail</span>
          </div>
          {stats.recentActivity.length === 0 ? (
            <p className="panel-empty">No admin activity recorded yet.</p>
          ) : (
            <ul className="activity-list">
              {stats.recentActivity.map((entry) => (
                <li key={entry.id}>
                  <span className={`activity-dot activity-${entry.action?.startsWith('movie.delete') ? 'danger' : 'ok'}`} />
                  <div>
                    <strong>{entry.action}</strong>
                    <small>
                      {entry.detail || '—'} · {timeAgo(entry.created_at || entry.createdAt)}
                    </small>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
