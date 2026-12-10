import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { adminApi, copyText } from '../lib/api.js';
import { ConfirmDialog, useToast } from './ui.jsx';
import { SearchIcon, EditIcon, TrashIcon, CopyIcon, EyeIcon, PlusIcon, UploadIcon } from '../components/icons.jsx';

const YEARS = [2027, 2026, 2025, 2024, 2023, 2022];

export default function ManageMovies() {
  const toast = useToast();
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [year, setYear] = useState('');
  const [status, setStatus] = useState('');
  const [rows, setRows] = useState(null);
  const [urls, setUrls] = useState({});
  const [target, setTarget] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query.trim()), 260);
    return () => clearTimeout(timer);
  }, [query]);

  const load = useCallback(async () => {
    try {
      setError('');
      const data = await adminApi.movies({ view: 'active', q: debounced, year, status });
      setRows(data.movies);
    } catch (err) {
      setError(err.message);
      toast.push(err.message, 'error');
    }
  }, [debounced, year, status, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const revealUrl = async (movie) => {
    if (urls[movie.id]) {
      setUrls((prev) => {
        const next = { ...prev };
        delete next[movie.id];
        return next;
      });
      return;
    }
    try {
      const data = await adminApi.movieUrl(movie.id);
      setUrls((prev) => ({ ...prev, [movie.id]: data.url }));
    } catch (err) {
      toast.push(err.message, 'error');
    }
  };

  const copyUrl = async (movie) => {
    try {
      const data = urls[movie.id] ? { url: urls[movie.id] } : await adminApi.movieUrl(movie.id);
      setUrls((prev) => ({ ...prev, [movie.id]: data.url }));
      const ok = await copyText(data.url);
      toast.push(ok ? 'Movie URL Copied Successfully!' : 'Copy failed — reveal the URL and copy manually.', ok ? 'success' : 'error');
    } catch (err) {
      toast.push(err.message, 'error');
    }
  };

  const toggleStatus = async (movie) => {
    const next = movie.status === 'published' ? 'draft' : 'published';
    try {
      await adminApi.setStatus(movie.id, next);
      setRows((list) => list.map((row) => (row.id === movie.id ? { ...row, status: next } : row)));
      toast.push(next === 'published' ? 'Movie published to the public site.' : 'Movie moved to drafts.');
    } catch (err) {
      toast.push(err.message, 'error');
    }
  };

  const moveToTrash = async (movie) => {
    try {
      await adminApi.trashMovie(movie.id);
      setRows((list) => list.filter((row) => row.id !== movie.id));
      toast.push(`"${movie.title}" moved to trash.`);
    } catch (err) {
      toast.push(err.message, 'error');
    }
  };

  const confirmDelete = async () => {
    if (!target) return;
    setBusy(true);
    try {
      await adminApi.deleteMovie(target.id);
      setRows((list) => list.filter((row) => row.id !== target.id));
      toast.push('Movie Permanently Deleted Successfully!');
      setTarget(null);
    } catch (err) {
      toast.push(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const empty = useMemo(() => rows !== null && rows.length === 0, [rows]);

  return (
    <div className="stack">
      <div className="panel">
        <div className="panel-head">
          <h2>Manage movies</h2>
          <span className="panel-sub">{rows ? `${rows.length} record(s) shown` : 'Loading…'}</span>
          <span className="spacer" />
          <Link to="/admin/movies/new" className="btn btn-primary btn-sm">
            <PlusIcon width="15" height="15" /> Add movie
          </Link>
        </div>

        <div className="toolbar">
          <div className="search-inline">
            <SearchIcon width="16" height="16" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search title, genre, language…"
              aria-label="Search movies"
            />
          </div>
          <select className="select select-sm" value={year} onChange={(event) => setYear(event.target.value)} aria-label="Filter by year">
            <option value="">All years</option>
            {YEARS.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
          <select className="select select-sm" value={status} onChange={(event) => setStatus(event.target.value)} aria-label="Filter by status">
            <option value="">All statuses</option>
            <option value="published">Published</option>
            <option value="draft">Draft</option>
          </select>
        </div>

        {error ? <div className="notice warn">{error}</div> : null}

        {empty ? (
          <div className="empty-state">
            <h3>No movies match this view</h3>
            <p>Adjust the filters or upload a new Telugu movie.</p>
            <Link to="/admin/movies/new" className="btn btn-primary">
              <UploadIcon width="15" height="15" /> Upload a movie
            </Link>
          </div>
        ) : (
          <div className="scroll-x">
            <table className="data">
              <thead>
                <tr>
                  <th>Movie</th>
                  <th>Year</th>
                  <th>Language</th>
                  <th>Genre</th>
                  <th>Private URL</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {(rows || []).map((movie) => (
                  <tr key={movie.id}>
                    <td>
                      <div className="cell-title">
                        {movie.posterUrl ? (
                          <img src={movie.posterUrl} alt="" className="cell-thumb" loading="lazy" />
                        ) : (
                          <div className="cell-thumb" />
                        )}
                        <div>
                          <strong>{movie.title}</strong>
                          <small>{movie.hasPrivateUrl ? 'Private URL on file' : 'No URL yet'}</small>
                        </div>
                      </div>
                    </td>
                    <td>{movie.releaseYear}</td>
                    <td>{movie.language}</td>
                    <td>{movie.genre}</td>
                    <td>
                      <div className="url-cell">
                        <code className="url-mono">{urls[movie.id] || movie.privateUrlMasked || '—'}</code>
                        <button
                          type="button"
                          className="icon-btn"
                          onClick={() => revealUrl(movie)}
                          title={urls[movie.id] ? 'Hide URL' : 'Reveal URL'}
                          aria-label={urls[movie.id] ? 'Hide URL' : 'Reveal URL'}
                        >
                          <EyeIcon width="15" height="15" />
                        </button>
                        <button type="button" className="icon-btn" onClick={() => copyUrl(movie)} title="Copy URL" aria-label="Copy URL">
                          <CopyIcon width="15" height="15" />
                        </button>
                      </div>
                    </td>
                    <td>
                      <button
                        type="button"
                        className={`status-pill status-${movie.status}`}
                        onClick={() => toggleStatus(movie)}
                        title="Toggle publish status"
                      >
                        {movie.status}
                      </button>
                    </td>
                    <td>
                      <div className="row-actions">
                        <Link to={`/admin/movies/${movie.id}/edit`} className="btn btn-quiet btn-sm">
                          <EditIcon width="14" height="14" /> Edit
                        </Link>
                        <button type="button" className="btn btn-quiet btn-sm" onClick={() => moveToTrash(movie)}>
                          <TrashIcon width="14" height="14" /> Trash
                        </button>
                        <button type="button" className="btn btn-danger btn-sm" onClick={() => setTarget(movie)}>
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(target)}
        title="Permanently delete movie?"
        message="Are you sure you want to permanently delete this movie?"
        confirmLabel="PERMANENTLY DELETE"
        busy={busy}
        onCancel={() => setTarget(null)}
        onConfirm={confirmDelete}
      />
    </div>
  );
}
