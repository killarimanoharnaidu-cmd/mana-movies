import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { publicApi } from '../lib/api.js';
import { MovieGrid } from '../components/MovieCard.jsx';
import { ChevronRight } from '../components/icons.jsx';

export default function MovieDetail() {
  const { id } = useParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    publicApi
      .movie(id)
      .then((payload) => alive && setData(payload))
      .catch((err) => alive && setError(err.status === 404 ? 'This movie is no longer available.' : err.message))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [id]);

  if (loading) {
    return (
      <div className="shell section">
        <div className="detail-hero skeleton">
          <div className="detail-poster" />
          <div className="detail-copy">
            <span className="sk-line" />
            <span className="sk-line short" />
          </div>
        </div>
      </div>
    );
  }

  if (error || !data?.movie) {
    return (
      <div className="shell section">
        <div className="empty-state">
          <h3>Movie not available</h3>
          <p>{error || 'This movie is no longer available.'}</p>
          <Link to="/movies" className="btn btn-primary">
            Back to catalogue
          </Link>
        </div>
      </div>
    );
  }

  const { movie, related } = data;

  return (
    <div className="movie-detail">
      <div className="detail-backdrop" aria-hidden="true">
        {movie.posterUrl ? <img src={movie.posterUrl} alt="" /> : null}
      </div>
      <div className="shell">
        <nav className="crumbs" aria-label="Breadcrumb">
          <Link to="/">Home</Link>
          <ChevronRight width="14" height="14" />
          <Link to="/movies">Telugu Movies</Link>
          <ChevronRight width="14" height="14" />
          <Link to={`/year/${movie.releaseYear}`}>{movie.releaseYear}</Link>
        </nav>

        <div className="detail-hero">
          <div className="detail-poster">
            {movie.posterUrl ? (
              <img src={movie.posterUrl} alt={`${movie.title} poster`} />
            ) : (
              <div className="poster-fallback">No poster</div>
            )}
          </div>
          <div className="detail-copy">
            <span className="eyebrow">
              <span className="eyebrow-dot" /> {movie.releaseYear} · Telugu Cinema
            </span>
            <h1>{movie.title}</h1>
            <div className="detail-chips">
              <span className="detail-chip">{movie.releaseYear}</span>
              <span className="detail-chip">{movie.language}</span>
              <span className="detail-chip accent">{movie.genre}</span>
            </div>
            <p className="detail-description">{movie.description}</p>
            <dl className="detail-facts">
              <div>
                <dt>Release Year</dt>
                <dd>
                  <Link to={`/year/${movie.releaseYear}`}>{movie.releaseYear}</Link>
                </dd>
              </div>
              <div>
                <dt>Language</dt>
                <dd>{movie.language}</dd>
              </div>
              <div>
                <dt>Genre</dt>
                <dd>{movie.genre}</dd>
              </div>
            </dl>
            <div className="detail-actions">
              <Link to={`/year/${movie.releaseYear}`} className="btn btn-primary">
                More from {movie.releaseYear}
              </Link>
              <Link to="/movies" className="btn btn-ghost">
                Browse catalogue
              </Link>
            </div>
          </div>
        </div>

        {related?.length ? (
          <section className="section section-flush">
            <div className="section-head">
              <div>
                <span className="section-kicker">More like this</span>
                <h2 className="section-title">Related Movies</h2>
              </div>
              <Link to={`/year/${movie.releaseYear}`} className="link-more">
                View {movie.releaseYear} collection <ChevronRight width="16" height="16" />
              </Link>
            </div>
            <MovieGrid movies={related} />
          </section>
        ) : null}
      </div>
    </div>
  );
}
