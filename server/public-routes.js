import express from 'express';
import { all, get, normalizeText, toPublicMovie } from './db.js';
import { YEARS } from './config.js';

const router = express.Router();

/* Small response cache so repeat public traffic never re-queries the database.
   Every admin mutation calls invalidatePublicCache(), which revalidates the
   whole website immediately (home page, collections, search, suggestions). */
let version = 0;
const cache = new Map();

export function invalidatePublicCache() {
  version += 1;
  cache.clear();
}

function cached(key, producer) {
  const cacheKey = `${version}:${key}`;
  if (cache.has(cacheKey)) return cache.get(cacheKey);
  const value = producer();
  cache.set(cacheKey, value);
  if (cache.size > 200) {
    const firstKey = cache.keys().next().value;
    cache.delete(firstKey);
  }
  return value;
}

const PUBLIC_FILTER = "deleted_at IS NULL AND status = 'published'";

function likeTerm(query) {
  return `%${normalizeText(query).replace(/[%_]/g, (m) => `\\${m}`)}%`;
}

function buildWhere({ query = '', year = '', genre = '', language = '' } = {}) {
  const clauses = [PUBLIC_FILTER];
  const params = [];
  const term = normalizeText(query);
  if (term) {
    clauses.push("search_blob LIKE ? ESCAPE '\\'");
    params.push(likeTerm(term));
  }
  const yearNumber = Number(year);
  if (year && YEARS.includes(yearNumber)) {
    clauses.push('release_year = ?');
    params.push(yearNumber);
  }
  if (genre) {
    clauses.push('lower(genre) = ?');
    params.push(normalizeText(genre));
  }
  if (language) {
    clauses.push('lower(language) = ?');
    params.push(normalizeText(language));
  }
  return { where: `WHERE ${clauses.join(' AND ')}`, params };
}

function orderBy(sort) {
  switch (sort) {
    case 'title':
      return 'ORDER BY lower(title) ASC';
    case 'year_asc':
      return 'ORDER BY release_year ASC, created_at DESC';
    case 'year_desc':
      return 'ORDER BY release_year DESC, created_at DESC';
    case 'oldest':
      return 'ORDER BY created_at ASC';
    default:
      return 'ORDER BY created_at DESC';
  }
}

function publicMovies(rows) {
  return rows.map(toPublicMovie);
}

router.get('/health', (req, res) => {
  const row = get('SELECT COUNT(*) AS total FROM movies');
  res.json({ ok: true, service: 'mana-movies', totalMovies: Number(row?.total || 0) });
});

router.get('/meta', (req, res) => {
  const payload = cached('meta', () => {
    const yearRows = all(
      `SELECT release_year AS year, COUNT(*) AS count FROM movies WHERE ${PUBLIC_FILTER} GROUP BY release_year`
    );
    const counts = new Map(yearRows.map((row) => [Number(row.year), Number(row.count)]));
    const genres = all(
      `SELECT DISTINCT genre FROM movies WHERE ${PUBLIC_FILTER} ORDER BY lower(genre) ASC`
    ).map((row) => row.genre);
    const languages = all(
      `SELECT DISTINCT language FROM movies WHERE ${PUBLIC_FILTER} ORDER BY lower(language) ASC`
    ).map((row) => row.language);
    const total = Number(get(`SELECT COUNT(*) AS c FROM movies WHERE ${PUBLIC_FILTER}`)?.c || 0);
    return {
      years: YEARS.map((year) => ({ year, count: counts.get(year) || 0 })),
      genres,
      languages,
      stats: {
        published: total,
        genres: genres.length,
        languages: languages.length,
        yearsCovered: YEARS.filter((year) => (counts.get(year) || 0) > 0).length
      }
    };
  });
  res.json(payload);
});

router.get('/home', (req, res) => {
  const payload = cached('home', () => {
    const latest = all(
      `SELECT * FROM movies WHERE ${PUBLIC_FILTER} ORDER BY release_year DESC, created_at DESC LIMIT 12`
    );
    const recent = all(
      `SELECT * FROM movies WHERE ${PUBLIC_FILTER} ORDER BY created_at DESC LIMIT 10`
    );
    const heroRow = get(
      `SELECT * FROM movies WHERE ${PUBLIC_FILTER} ORDER BY created_at DESC LIMIT 1`
    );
    const yearRows = all(
      `SELECT release_year AS year, COUNT(*) AS count FROM movies WHERE ${PUBLIC_FILTER} GROUP BY release_year`
    );
    const counts = new Map(yearRows.map((row) => [Number(row.year), Number(row.count)]));
    const collections = YEARS.map((year) => ({
      year,
      count: counts.get(year) || 0,
      movies: publicMovies(
        all(
          `SELECT * FROM movies WHERE ${PUBLIC_FILTER} AND release_year = ? ORDER BY created_at DESC LIMIT 8`,
          [year]
        )
      )
    }));
    const total = Number(get(`SELECT COUNT(*) AS c FROM movies WHERE ${PUBLIC_FILTER}`)?.c || 0);
    return {
      hero: toPublicMovie(heroRow),
      latest: publicMovies(latest),
      recent: publicMovies(recent),
      collections,
      stats: {
        published: total,
        years: YEARS.length,
        yearCounts: YEARS.map((year) => ({ year, count: counts.get(year) || 0 }))
      }
    };
  });
  res.json(payload);
});

router.get('/movies', (req, res) => {
  const query = String(req.query.q ?? req.query.search ?? '');
  const year = String(req.query.year ?? '');
  const genre = String(req.query.genre ?? '');
  const language = String(req.query.language ?? '');
  const sort = String(req.query.sort ?? 'latest');
  const page = Math.max(1, Number(req.query.page) || 1);
  const pageSize = Math.min(60, Math.max(1, Number(req.query.limit) || 24));
  const offset = (page - 1) * pageSize;

  const key = `movies:${query}|${year}|${genre}|${language}|${sort}|${page}|${pageSize}`;
  const payload = cached(key, () => {
    const { where, params } = buildWhere({ query, year, genre, language });
    const total = Number(get(`SELECT COUNT(*) AS c FROM movies ${where}`, params)?.c || 0);
    const rows = all(
      `SELECT * FROM movies ${where} ${orderBy(sort)} LIMIT ? OFFSET ?`,
      [...params, pageSize, offset]
    );
    return {
      movies: publicMovies(rows),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
      query: query.trim()
    };
  });
  res.json(payload);
});

router.get('/movies/:id', (req, res) => {
  const row = get(`SELECT * FROM movies WHERE id = ? AND ${PUBLIC_FILTER}`, [req.params.id]);
  if (!row) {
    return res.status(404).json({ error: 'not_found', message: 'This movie is no longer available.' });
  }
  const related = all(
    `SELECT * FROM movies WHERE ${PUBLIC_FILTER} AND release_year = ? AND id != ? ORDER BY created_at DESC LIMIT 4`,
    [row.release_year, row.id]
  );
  res.json({ movie: toPublicMovie(row), related: publicMovies(related) });
});

export default router;
