import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { get, run, all, buildSearchBlob } from './db.js';
import { POSTER_DIR } from './config.js';

const escapeXml = (value) =>
  String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

function wrapTitle(title, maxChars = 12) {
  const words = String(title).split(/\s+/);
  const lines = [];
  let line = '';
  for (const word of words) {
    if (!line) line = word;
    else if ((line + ' ' + word).length <= maxChars) line += ' ' + word;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, 4);
}

/**
 * Generates an original poster artwork (SVG) so the seeded sample catalogue has
 * imagery without shipping any third-party / copyrighted artwork.
 */
function posterSvg({ title, releaseYear, genre, accent, seed }) {
  const lines = wrapTitle(title);
  const startY = 470 - (lines.length - 1) * 44;
  const text = lines
    .map(
      (line, i) =>
        `<text x="300" y="${startY + i * 88}" text-anchor="middle" font-family="Helvetica Neue,Arial,sans-serif" font-size="72" font-weight="800" letter-spacing="1" fill="#ffffff">${escapeXml(line)}</text>`
    )
    .join('');
  const bars = Array.from({ length: 26 })
    .map((_, i) => {
      const h = 4 + ((seed * (i + 3)) % 26);
      return `<rect x="${40 + i * 20}" y="${820 - h}" width="9" height="${h}" fill="${accent}" opacity="${0.12 + ((i * 7) % 5) / 40}"/>`;
    })
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="900" viewBox="0 0 600 900" role="img" aria-label="${escapeXml(title)} poster">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#160a0c"/>
      <stop offset="0.5" stop-color="#241014"/>
      <stop offset="1" stop-color="#080808"/>
    </linearGradient>
    <radialGradient id="glow" cx="0.5" cy="0.3" r="0.62">
      <stop offset="0" stop-color="${accent}" stop-opacity="0.55"/>
      <stop offset="0.6" stop-color="${accent}" stop-opacity="0.12"/>
      <stop offset="1" stop-color="${accent}" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="fade" x1="0" y1="0.45" x2="0" y2="1">
      <stop offset="0" stop-color="#000000" stop-opacity="0"/>
      <stop offset="1" stop-color="#000000" stop-opacity="0.82"/>
    </linearGradient>
  </defs>
  <rect width="600" height="900" fill="url(#bg)"/>
  <rect width="600" height="900" fill="url(#glow)"/>
  <g opacity="0.5">
    <circle cx="300" cy="270" r="150" fill="none" stroke="${accent}" stroke-width="1.5" opacity="0.5"/>
    <circle cx="300" cy="270" r="196" fill="none" stroke="#ffffff" stroke-width="0.6" opacity="0.22"/>
    <circle cx="300" cy="270" r="96" fill="none" stroke="#ffffff" stroke-width="0.6" opacity="0.16"/>
  </g>
  ${bars}
  <rect width="600" height="900" fill="url(#fade)"/>
  ${text}
  <text x="300" y="${startY + lines.length * 88 + 6}" text-anchor="middle" font-family="Helvetica Neue,Arial,sans-serif" font-size="26" letter-spacing="8" fill="#E32636">${escapeXml(genre).toUpperCase()}</text>
  <text x="300" y="${startY + lines.length * 88 + 58}" text-anchor="middle" font-family="Helvetica Neue,Arial,sans-serif" font-size="30" letter-spacing="10" fill="#d8d8d8" opacity="0.85">${escapeXml(releaseYear)}</text>
  <text x="40" y="862" font-family="Helvetica Neue,Arial,sans-serif" font-size="18" letter-spacing="5" fill="#ffffff" opacity="0.65">MANA MOVIES</text>
  <rect x="40" y="30" width="64" height="4" fill="${accent}"/>
</svg>`;
}

const SAMPLES = [
  {
    title: 'Vetaala Realm',
    releaseYear: 2027,
    language: 'Telugu',
    genre: 'Fantasy',
    description:
      'A cursed kingdom wakes beneath the Deccan plateau when a young archaeologist unearths a seal that should have stayed buried.',
    accent: '#E32636'
  },
  {
    title: 'Simha Garjana',
    releaseYear: 2027,
    language: 'Telugu',
    genre: 'Action',
    description:
      'A retired army officer returns to his village and finds the local syndicate has taken everything he once protected.',
    accent: '#c81f2d'
  },
  {
    title: 'Kaala Chakra',
    releaseYear: 2026,
    language: 'Telugu',
    genre: 'Sci-Fi',
    description:
      'Two scientists in Visakhapatnam discover their research has already been published — thirty years in the future.',
    accent: '#e05a2b'
  },
  {
    title: 'Vajra Kavacham',
    releaseYear: 2026,
    language: 'Telugu, Tamil',
    genre: 'Action',
    description:
      'An armoured courier must cross three states in one night to deliver evidence that can topple a cartel.',
    accent: '#b81828'
  },
  {
    title: 'Prema Yatra',
    releaseYear: 2026,
    language: 'Telugu',
    genre: 'Romance',
    description:
      'A temple-town photographer and a travelling singer keep meeting on the same overnight bus, season after season.',
    accent: '#e2574c'
  },
  {
    title: 'Mana Oori Katha',
    releaseYear: 2025,
    language: 'Telugu',
    genre: 'Drama',
    description:
      'Three generations of a weaver family fight to keep a dying craft alive in a town that has already moved on.',
    accent: '#d9762f'
  },
  {
    title: 'Nakshatra',
    releaseYear: 2025,
    language: 'Telugu',
    genre: 'Thriller',
    description:
      'A late-night radio host starts receiving calls that describe crimes before they happen.',
    accent: '#9f1f2f'
  },
  {
    title: 'Bhairava',
    releaseYear: 2025,
    language: 'Telugu, Hindi',
    genre: 'Action',
    description:
      'A temple guardian with a violent past is the only thing standing between a relic and the men who want it.',
    accent: '#E32636'
  },
  {
    title: 'Ghatam',
    releaseYear: 2024,
    language: 'Telugu',
    genre: 'Crime',
    description:
      'A pottery town hides a decade of secrets inside the clay, and one inspector finally starts digging.',
    accent: '#c0392b'
  },
  {
    title: 'Ragile Rajyam',
    releaseYear: 2024,
    language: 'Telugu',
    genre: 'Historical',
    description:
      'A minor chieftain in the Kakatiya court chooses between loyalty to a crumbling empire and the people who feed him.',
    accent: '#b06a2c'
  },
  {
    title: 'Sitaara',
    releaseYear: 2023,
    language: 'Telugu',
    genre: 'Family',
    description:
      'A ten-year-old girl trades her school uniform for a telescope and changes the night sky of her entire colony.',
    accent: '#e0483f'
  },
  {
    title: 'Vennela',
    releaseYear: 2023,
    language: 'Telugu',
    genre: 'Romance',
    description:
      'Two childhood friends promise to meet on the same bridge every full moon, and one of them actually keeps it.',
    accent: '#d94f70'
  },
  {
    title: 'Bhoomi',
    releaseYear: 2022,
    language: 'Telugu',
    genre: 'Drama',
    description:
      'A farmer takes on a land acquisition order with nothing but a ledger, a lawyer and an old tractor.',
    accent: '#b8541f'
  },
  {
    title: 'Kotha Jeevitham',
    releaseYear: 2022,
    language: 'Telugu',
    genre: 'Comedy',
    description:
      'A failed caterer reinvents himself as a wedding planner and accidentally becomes the most wanted man in the city.',
    accent: '#e07b39'
  }
];

const slug = (title) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');

/** Every seeded sample movie carries this private-URL prefix, so demo rows are
 *  identifiable without a schema change. */
const DEMO_URL_PREFIX = 'https://vault.example.com/watch/';

/**
 * Removes the seeded demo catalogue (rows + poster files). Real movies uploaded
 * through the admin portal never use the demo URL prefix, so they are untouched.
 */
export function purgeDemoCatalogue() {
  const rows = all('SELECT id, poster_file FROM movies WHERE private_url LIKE ?', [
    `${DEMO_URL_PREFIX}%`
  ]);
  if (!rows.length) return { purged: 0 };

  for (const row of rows) {
    if (row.poster_file) {
      try {
        fs.unlinkSync(path.join(POSTER_DIR, row.poster_file));
      } catch {
        /* poster already gone */
      }
    }
    run('DELETE FROM movies WHERE id = ?', [row.id]);
  }

  console.log(`[seed] removed ${rows.length} demo movies`);
  return { purged: rows.length };
}

/** Seeds an original sample catalogue the first time the database is empty. */
export function seedIfEmpty() {
  const { count } = get('SELECT COUNT(*) AS count FROM movies');
  if (Number(count) > 0) return { seeded: 0 };

  const insertSql = `INSERT INTO movies (id, title, release_year, language, genre, description, private_url,
      poster_file, poster_mime, status, search_blob, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

  const base = Date.now() - SAMPLES.length * 36 * 60 * 60 * 1000;
  let seeded = 0;

  SAMPLES.forEach((sample, index) => {
    const id = crypto.randomUUID();
    const seed = index + 7;
    const svg = posterSvg({ ...sample, seed });
    const posterFile = `${slug(sample.title)}-${sample.releaseYear}.svg`;
    fs.writeFileSync(path.join(POSTER_DIR, posterFile), svg, 'utf8');
    const created = new Date(base + index * 36 * 60 * 60 * 1000).toISOString();
    const movie = {
      id,
      title: sample.title,
      release_year: sample.releaseYear,
      language: sample.language,
      genre: sample.genre,
      description: sample.description,
      private_url: `https://vault.example.com/watch/${slug(sample.title)}-${sample.releaseYear}`,
      poster_file: posterFile,
      poster_mime: 'image/svg+xml',
      status: 'published',
      created_at: created,
      updated_at: created
    };
    run(insertSql, [
      movie.id,
      movie.title,
      movie.release_year,
      movie.language,
      movie.genre,
      movie.description,
      movie.private_url,
      movie.poster_file,
      movie.poster_mime,
      movie.status,
      buildSearchBlob(movie),
      movie.created_at,
      movie.updated_at
    ]);
    seeded += 1;
  });

  console.log(`[seed] inserted ${seeded} sample Telugu movies`);
  return { seeded };
}
