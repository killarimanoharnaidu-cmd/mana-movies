import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { adminApi, timeAgo } from '../lib/api.js';
import { ConfirmDialog, useToast } from './ui.jsx';
import { TrashIcon, UploadIcon, PlusIcon } from '../components/icons.jsx';

export default function Trash() {
  const toast = useToast();
  const [rows, setRows] = useState(null);
  const [target, setTarget] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const data = await adminApi.movies({ view: 'trash' });
      setRows(data.movies);
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const restore = async (movie) => {
    try {
      await adminApi.restoreMovie(movie.id);
      setRows((list) => list.filter((row) => row.id !== movie.id));
      toast.push(`"${movie.title}" restored.`);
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

  return (
    <div className="stack">
      <div className="panel">
        <div className="panel-head">
          <h2>Deleted movies</h2>
          <span className="panel-sub">Hidden from both portals · restore or erase permanently</span>
        </div>

        {error ? <div className="notice warn">{error}</div> : null}

        {rows && rows.length === 0 ? (
          <div className="empty-state">
            <h3>Trash is empty</h3>
            <p>Movies moved to trash appear here. Permanent deletion removes the record, poster file and private URL.</p>
            <Link to="/admin/movies" className="btn btn-ghost">
              <UploadIcon width="15" height="15" /> Back to catalogue
            </Link>
          </div>
        ) : (
          <div className="scroll-x">
            <table className="data">
              <thead>
                <tr>
                  <th>Movie</th>
                  <th>Year</th>
                  <th>Deleted</th>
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
                          <small>
                            {movie.language} · {movie.genre}
                          </small>
                        </div>
                      </div>
                    </td>
                    <td>{movie.releaseYear}</td>
                    <td>{movie.trashedAt ? timeAgo(movie.trashedAt) : '—'}</td>
                    <td>
                      <div className="row-actions">
                        <button type="button" className="btn btn-quiet btn-sm" onClick={() => restore(movie)}>
                          Restore
                        </button>
                        <button type="button" className="btn btn-danger btn-sm" onClick={() => setTarget(movie)}>
                          <TrashIcon width="14" height="14" /> Delete forever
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

      <div className="notice">
        <strong>Permanent deletion</strong>
        <p style={{ marginTop: 6 }}>
          Permanently deleting a movie removes its database record, stored poster file and private URL. It disappears from
          the admin lists, the public home page, year collections, search results and recently added rails.
        </p>
        <p style={{ marginTop: 8 }}>
          <Link to="/admin/movies/new" className="link-btn">
            <PlusIcon width="13" height="13" /> Add a movie instead
          </Link>
        </p>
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
