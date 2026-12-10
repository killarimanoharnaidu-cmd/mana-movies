import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { publicApi } from '../lib/api.js';
import { MovieGrid } from '../components/MovieCard.jsx';
import SearchBar from '../components/SearchBar.jsx';
import { ChevronRight } from '../components/icons.jsx';

const YEARS = [2027, 2026, 2025, 2024, 2023, 2022];

export default function Browse({ yearMode = false }) {
  const params = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const year = yearMode ? Number(params.year) : '';
  const q = yearMode ? '' : searchParams.get('q') || '';
  const genre = searchParams.get('genre') || '';
  const language = searchParams.get('language') || '';
  const sort = searchParams.get('sort') || 'latest';
  const page = Math.max(1, Number(searchParams.get('page') || 1));

  const [data, setData] = useState(null);
  const [meta, setMeta] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    publicApi.meta().then(setMeta).catch(() => {});
  }, []);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    publicApi
      .movies({ q, year, genre, language, sort, page, limit: 24 })
      .then((payload) => alive && setData(payload))
      .catch((err) => alive && setError(err.message))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [q, year, genre, language, sort, page]);

  const update = (key, value) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== 'page') next.delete('page');
    setSearchParams(next);
  };

  const heading = yearMode ? `${year} Telugu Movies` : q ? `Results for “${q}”` : 'All Telugu Movies';

  return (
    <div className="shell section browse">
      <div className="browse-head">
        <nav className="crumbs" aria-label="Breadcrumb">
          <Link to="/">Home</Link>
          <ChevronRight width="14" height="14" />
          {yearMode ? (
            <>
              <Link to="/movies">Telugu Movies</Link>
              <ChevronRight width="14" height="14" />
              <span>{year}</span>
            </>
          ) : (
            <span>Catalogue</span>
          )}
        </nav>
        <h1 className="page-title">{heading}</h1>
        <p className="page-sub">
          {yearMode
            ? `Every published Telugu movie in the ${year} collection.`
            : 'Search the complete catalogue by title, genre or language — results are case-insensitive.'}
        </p>
        {!yearMode ? (
          <div className="browse-search">
            <SearchBar id="browse-search" initialValue={q} placeholder="Search movies, genres, languages…" />
          </div>
        ) : null}
      </div>

      {!yearMode ? (
        <div className="year-chips" aria-label="Filter by release year">
          <button type="button" className={`chip${!year ? ' is-active' : ''}`} onClick={() => update('year', '')}>
            All years
          </button>
          {YEARS.map((option) => (
            <button
              key={option}
              type="button"
              className={`chip${String(year) === String(option) ? ' is-active' : ''}`}
              onClick={() => update('year', String(option))}
            >
              {option}
            </button>
          ))}
        </div>
      ) : null}

      <div className="filter-bar">
        <div className="filter-group">
          <label htmlFor="filter-genre">Genre</label>
          <select id="filter-genre" value={genre} onChange={(event) => update('genre', event.target.value)}>
            <option value="">All genres</option>
            {meta?.genres?.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </div>
        <div className="filter-group">
          <label htmlFor="filter-language">Language</label>
          <select id="filter-language" value={language} onChange={(event) => update('language', event.target.value)}>
            <option value="">All languages</option>
            {meta?.languages?.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </div>
        <div className="filter-group">
          <label htmlFor="filter-sort">Sort</label>
          <select id="filter-sort" value={sort} onChange={(event) => update('sort', event.target.value)}>
            <option value="latest">Recently added</option>
            <option value="year_desc">Newest release</option>
            <option value="year_asc">Oldest release</option>
            <option value="title">Title A – Z</option>
          </select>
        </div>
        <span className="filter-count" role="status">
          {loading ? 'Loading…' : `${data?.total ?? 0} movie${(data?.total ?? 0) === 1 ? '' : 's'}`}
        </span>
      </div>

      {error ? (
        <div className="empty-state">
          <h3>Something went wrong</h3>
          <p>{error}</p>
        </div>
      ) : loading ? (
        <div className="movie-grid">
          {Array.from({ length: 8 }).map((_, index) => (
            <div className="movie-card-skeleton skeleton" key={index} aria-hidden="true">
              <div className="poster-wrap" />
              <div className="card-body">
                <span className="sk-line" />
                <span className="sk-line short" />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <MovieGrid
          movies={data?.movies}
          emptyTitle="No Movies Found"
          emptyMessage={
            q
              ? `No movie matches “${q}”. Try a different title, genre or language.`
              : 'No movies match these filters yet. Clear a filter or explore another year collection.'
          }
        />
      )}

      {data && data.totalPages > 1 ? (
        <div className="pagination">
          <button
            type="button"
            className="btn btn-ghost"
            disabled={page <= 1}
            onClick={() => update('page', String(page - 1))}
          >
            Previous
          </button>
          <span>
            Page {data.page} of {data.totalPages}
          </span>
          <button
            type="button"
            className="btn btn-ghost"
            disabled={page >= data.totalPages}
            onClick={() => update('page', String(page + 1))}
          >
            Next
          </button>
        </div>
      ) : null}
    </div>
  );
}
