import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { publicApi } from '../lib/api.js';
import { SearchIcon } from './icons.jsx';

export default function SearchBar({
  id = 'movie-search',
  initialValue = '',
  placeholder = 'Search movies, genres, languages…',
}) {
  const [value, setValue] = useState(initialValue);
  const [results, setResults] = useState(null);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const wrapRef = useRef(null);
  const requestId = useRef(0);

  useEffect(() => {
    setValue(initialValue);
  }, [initialValue]);

  useEffect(() => {
    const term = value.trim();
    if (!term) {
      setResults(null);
      setLoading(false);
      return undefined;
    }
    setLoading(true);
    const id = ++requestId.current;
    const timer = setTimeout(async () => {
      try {
        const data = await publicApi.movies({ q: term, limit: 6 });
        if (id === requestId.current) {
          setResults(data.movies || []);
          setOpen(true);
        }
      } catch {
        if (id === requestId.current) setResults([]);
      } finally {
        if (id === requestId.current) setLoading(false);
      }
    }, 220);
    return () => clearTimeout(timer);
  }, [value]);

  useEffect(() => {
    const onClick = (event) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target)) setOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  const submit = (event) => {
    event.preventDefault();
    const term = value.trim();
    setOpen(false);
    navigate(term ? `/movies?q=${encodeURIComponent(term)}` : '/movies');
  };

  return (
    <div className="search" ref={wrapRef}>
      <form className="search-field" role="search" onSubmit={submit}>
        <SearchIcon aria-hidden="true" />
        <label className="sr-only" htmlFor={id}>
          Search movies
        </label>
        <input
          id={id}
          type="search"
          value={value}
          autoComplete="off"
          placeholder={placeholder}
          onChange={(event) => setValue(event.target.value)}
          onFocus={() => results && setOpen(true)}
        />
        {value ? (
          <button
            type="button"
            className="search-clear"
            aria-label="Clear search"
            onClick={() => {
              setValue('');
              setResults(null);
              setOpen(false);
            }}
          >
            ×
          </button>
        ) : null}
      </form>

      {open && results ? (
        <div className="search-results" role="listbox" aria-label="Search results">
          <div className="search-results-head">
            <span>{results.length ? `${results.length} match${results.length === 1 ? '' : 'es'}` : 'No matches'}</span>
            <span>Press Enter for all results</span>
          </div>
          {results.length === 0 ? (
            <div className="search-empty">
              <strong>No Movies Found</strong>
              <span>No movie matches “{value.trim()}”. Check the spelling or try another genre.</span>
            </div>
          ) : (
            results.map((movie) => (
              <button
                type="button"
                key={movie.id}
                className="search-result"
                role="option"
                aria-selected="false"
                onClick={() => {
                  setOpen(false);
                  navigate(`/movie/${movie.id}`);
                }}
                style={{ width: '100%', background: 'none', border: 0, textAlign: 'left', color: 'inherit', cursor: 'pointer' }}
              >
                {movie.posterUrl ? (
                  <img src={movie.posterUrl} alt="" />
                ) : (
                  <span className="no-poster" />
                )}
                <span>
                  <span className="search-result-title">{movie.title}</span>
                  <span className="search-result-meta">
                    {movie.releaseYear} · {movie.language} · {movie.genre}
                  </span>
                </span>
              </button>
            ))
          )}
        </div>
      ) : null}
      {loading ? <span className="sr-only" role="status">Searching…</span> : null}
    </div>
  );
}
