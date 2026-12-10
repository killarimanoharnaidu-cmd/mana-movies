import { Link } from 'react-router-dom';

export default function MovieCard({ movie, showOverlay = true }) {
  if (!movie) return null;
  return (
    <Link to={`/movie/${movie.id}`} className="movie-card" aria-label={`${movie.title} (${movie.releaseYear})`}>
      <div className="poster-wrap">
        {movie.posterUrl ? (
          <img src={movie.posterUrl} alt={`${movie.title} poster`} loading="lazy" />
        ) : (
          <div className="poster-fallback">No poster</div>
        )}
        <span className="year-badge">{movie.releaseYear}</span>
        {showOverlay && movie.description ? (
          <div className="poster-overlay">
            <p>{movie.description}</p>
          </div>
        ) : null}
      </div>
      <div className="card-body">
        <h3 className="card-title">{movie.title}</h3>
        <div className="card-meta">
          <span>{movie.releaseYear}</span>
          <span className="dot" />
          <span>{movie.language}</span>
        </div>
        <div className="card-genre">{movie.genre}</div>
      </div>
    </Link>
  );
}

export function MovieGrid({ movies, emptyTitle = 'No Movies Found', emptyMessage, showOverlay = true }) {
  if (!movies?.length) {
    return (
      <div className="empty-state">
        <div className="empty-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.8">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.2-3.2" strokeLinecap="round" />
          </svg>
        </div>
        <h3>{emptyTitle}</h3>
        <p>{emptyMessage || 'Try a different title, genre, language or release year.'}</p>
      </div>
    );
  }
  return (
    <div className="movie-grid">
      {movies.map((movie) => (
        <MovieCard key={movie.id} movie={movie} showOverlay={showOverlay} />
      ))}
    </div>
  );
}
