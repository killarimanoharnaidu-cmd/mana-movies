import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { publicApi } from '../lib/api.js';
import MovieCard, { MovieGrid } from '../components/MovieCard.jsx';
import SearchBar from '../components/SearchBar.jsx';
import { ChevronRight, PlayIcon } from '../components/icons.jsx';

const YEARS = [2027, 2026, 2025, 2024, 2023, 2022];

function SkeletonGrid({ count = 6 }) {
  return (
    <div className="movie-grid">
      {Array.from({ length: count }).map((_, index) => (
        <div className="movie-card-skeleton skeleton" key={index} aria-hidden="true">
          <div className="poster-wrap" />
          <div className="card-body">
            <span className="sk-line" />
            <span className="sk-line short" />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function Home() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [activeYear, setActiveYear] = useState(null);

  useEffect(() => {
    let alive = true;
    publicApi
      .home()
      .then((payload) => {
        if (!alive) return;
        setData(payload);
        const firstWithMovies = payload.collections?.find((collection) => collection.count > 0);
        setActiveYear(firstWithMovies ? firstWithMovies.year : YEARS[0]);
      })
      .catch((err) => alive && setError(err.message));
    return () => {
      alive = false;
    };
  }, []);

  const activeCollection = useMemo(() => {
    if (!data) return null;
    return data.collections?.find((collection) => collection.year === activeYear) || null;
  }, [data, activeYear]);

  if (error) {
    return (
      <div className="shell section">
        <div className="empty-state">
          <h3>We couldn’t load the collection</h3>
          <p>{error}</p>
          <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
            Try again
          </button>
        </div>
      </div>
    );
  }

  return (
    <>
      <section className="hero">
        <div className="hero-backdrop" aria-hidden="true">
          {data?.hero?.posterUrl ? <img src={data.hero.posterUrl} alt="" /> : null}
        </div>
        <div className="shell hero-inner">
          <div className="hero-copy">
            <span className="eyebrow">
              <span className="eyebrow-dot" /> Telugu Cinema · Curated
            </span>
            <h1 className="hero-title">
              Every Telugu film.
              <br />
              <em>One cinematic archive.</em>
            </h1>
            <p className="hero-text">
              Explore a hand-curated catalogue of Telugu movies organised by release year, genre and language. Search
              instantly, dive into details, and discover your next watch.
            </p>
            <div className="hero-actions">
              <Link to="/movies" className="btn btn-primary">
                <PlayIcon width="16" height="16" /> Explore Movies
              </Link>
              <Link to="/year/2026" className="btn btn-ghost">
                Upcoming 2026 <ChevronRight width="16" height="16" />
              </Link>
            </div>
            <div className="hero-search">
              <SearchBar id="hero-search" placeholder="Try “Pushpa”, “action”, “Telugu”…" />
            </div>
            <div className="hero-stats">
              <div>
                <strong>{data?.stats?.published ?? '—'}</strong>
                <span>Movies</span>
              </div>
              <div>
                <strong>{data?.stats?.years ?? 6}</strong>
                <span>Year Collections</span>
              </div>
              <div>
                <strong>{data?.stats?.yearCounts?.reduce((sum, item) => sum + (item.count > 0 ? 1 : 0), 0) ?? '—'}</strong>
                <span>Active Years</span>
              </div>
            </div>
          </div>

          <div className="hero-feature">
            {data?.hero ? (
              <Link to={`/movie/${data.hero.id}`} className="hero-card">
                <div className="hero-card-poster">
                  {data.hero.posterUrl ? <img src={data.hero.posterUrl} alt={`${data.hero.title} poster`} /> : null}
                  <span className="hero-card-tag">Latest Addition</span>
                </div>
                <div className="hero-card-body">
                  <h2>{data.hero.title}</h2>
                  <div className="card-meta">
                    <span>{data.hero.releaseYear}</span>
                    <span className="dot" />
                    <span>{data.hero.language}</span>
                    <span className="dot" />
                    <span>{data.hero.genre}</span>
                  </div>
                  <p>{data.hero.description}</p>
                </div>
              </Link>
            ) : (
              <div className="hero-card hero-card-placeholder">
                <div className="hero-card-poster" />
                <div className="hero-card-body">
                  <span className="sk-line" />
                  <span className="sk-line short" />
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="section" id="collections">
        <div className="shell">
          <div className="section-head">
            <div>
              <span className="section-kicker">Browse by year</span>
              <h2 className="section-title">Year-wise Collections</h2>
            </div>
            <Link to="/movies" className="link-more">
              All movies <ChevronRight width="16" height="16" />
            </Link>
          </div>

          <div className="year-tabs" role="tablist" aria-label="Release year collections">
            {YEARS.map((year) => {
              const collection = data?.collections?.find((item) => item.year === year);
              return (
                <button
                  key={year}
                  type="button"
                  role="tab"
                  aria-selected={activeYear === year}
                  className={`year-tab${activeYear === year ? ' is-active' : ''}`}
                  onClick={() => setActiveYear(year)}
                >
                  <span className="year-tab-number">{year}</span>
                  <span className="year-tab-count">{collection?.count ?? 0} movies</span>
                </button>
              );
            })}
          </div>

          <div className="section-body">
            {!data ? (
              <SkeletonGrid />
            ) : activeCollection && activeCollection.movies.length ? (
              <>
                <div className="collection-head">
                  <h3>
                    {activeCollection.year} <span>Telugu Movies</span>
                  </h3>
                  <Link to={`/year/${activeCollection.year}`} className="link-more">
                    View all {activeCollection.count} <ChevronRight width="16" height="16" />
                  </Link>
                </div>
                <MovieGrid movies={activeCollection.movies} />
              </>
            ) : (
              <div className="empty-state">
                <h3>No Movies Found</h3>
                <p>No movies have been published for {activeYear} yet. Check another year collection.</p>
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="section section-alt">
        <div className="shell">
          <div className="section-head">
            <div>
              <span className="section-kicker">Fresh on the platform</span>
              <h2 className="section-title">Latest Movies</h2>
            </div>
            <Link to="/movies?sort=year_desc" className="link-more">
              View all <ChevronRight width="16" height="16" />
            </Link>
          </div>
          {!data ? <SkeletonGrid count={8} /> : <MovieGrid movies={data.latest} />}
        </div>
      </section>

      <section className="section">
        <div className="shell">
          <div className="section-head">
            <div>
              <span className="section-kicker">Just added</span>
              <h2 className="section-title">Recently Added Movies</h2>
            </div>
            <Link to="/movies" className="link-more">
              Browse catalogue <ChevronRight width="16" height="16" />
            </Link>
          </div>
          {!data ? (
            <SkeletonGrid count={6} />
          ) : data.recent.length ? (
            <div className="rail">
              {data.recent.map((movie) => (
                <div className="rail-item" key={movie.id}>
                  <MovieCard movie={movie} />
                </div>
              ))}
            </div>
          ) : (
            <div className="empty-state">
              <h3>No Movies Found</h3>
              <p>Newly published movies will appear here automatically.</p>
            </div>
          )}
        </div>
      </section>

      <section className="section">
        <div className="shell cta-band">
          <div>
            <span className="section-kicker">Explore the archive</span>
            <h2>Search across every year, genre and language.</h2>
            <p>One search bar covers the entire Telugu catalogue — results appear instantly as you type.</p>
          </div>
          <Link to="/movies" className="btn btn-primary">
            Open the catalogue <ChevronRight width="16" height="16" />
          </Link>
        </div>
      </section>
    </>
  );
}
