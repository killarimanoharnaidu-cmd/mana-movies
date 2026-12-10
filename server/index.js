import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import './db.js';
import { DIST_DIR, HOST, PORT, POSTER_DIR, SESSION_COOKIE } from './config.js';
import { seedIfEmpty } from './seed.js';
import { ensureAdminCredentials } from './security.js';
import { vpnGuard } from './net.js';
import publicRoutes from './public-routes.js';
import adminRoutes from './admin-routes.js';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', Number(process.env.TRUST_PROXY ?? 1));

/* Security headers for every response. */
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "img-src 'self' data: blob:",
      "style-src 'self' 'unsafe-inline'",
      "script-src 'self'",
      "connect-src 'self'",
      "font-src 'self' data:",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'"
    ].join('; ')
  );
  if (req.path.startsWith('/api/admin')) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  }
  next();
});

app.use(express.json({ limit: '256kb' }));

/* Posters are served from secure storage. Filenames are random UUIDs and the
   private movie URLs are never written to disk next to the posters. */
app.use(
  '/media/posters',
  express.static(POSTER_DIR, {
    index: false,
    fallthrough: true,
    maxAge: '1d',
    setHeaders: (res) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "default-src 'none'");
    }
  })
);

app.use('/api/public', publicRoutes);

/* Admin API + admin pages are gated by the VPN / IP allowlist before any auth
   logic runs, so unauthorized networks never reach the login form. */
app.use('/api/admin', vpnGuard, adminRoutes);
app.use('/admin', vpnGuard);

app.use('/api', (req, res) => {
  res.status(404).json({ error: 'not_found', message: 'Unknown API endpoint.' });
});

/* Built client (Vite output). */
if (fs.existsSync(path.join(DIST_DIR, 'assets'))) {
  app.use(
    '/assets',
    express.static(path.join(DIST_DIR, 'assets'), { immutable: true, maxAge: '1y' })
  );
}
app.use(express.static(DIST_DIR, { index: false, maxAge: '1h' }));

/* Single page application fallback for the public and admin portals. */
app.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  const indexFile = path.join(DIST_DIR, 'index.html');
  if (!fs.existsSync(indexFile)) {
    return res
      .status(503)
      .type('text/plain')
      .send('Client build missing. Run "npm run build" before starting the server.');
  }
  res.sendFile(indexFile);
});

/* Central error handler (multer limits, JSON parse errors, unexpected faults). */
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error?.type === 'entity.too.large' || error?.code === 'LIMIT_FILE_SIZE') {
    return res
      .status(413)
      .json({ error: 'payload_too_large', message: 'The uploaded file is too large (max 8 MB).' });
  }
  if (error?.code === 'LIMIT_UNEXPECTED_FILE') {
    return res
      .status(400)
      .json({ error: 'invalid_upload', message: 'Unexpected upload field. Use the "poster" field.' });
  }
  if (error?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'invalid_json', message: 'Malformed JSON payload.' });
  }
  console.error('[server] unhandled error:', error);
  res.status(500).json({ error: 'server_error', message: 'Something went wrong. Please retry.' });
});

/* Bootstrap: seed an original sample catalogue on a fresh database and make
   sure the one-time administrator credential process has been prepared. */
const seedResult = seedIfEmpty();
const credential = ensureAdminCredentials({ baseUrl: process.env.PUBLIC_URL || '' });

const server = app.listen(PORT, HOST, () => {
  console.log(`Mana Movies listening on http://${HOST}:${PORT}`);
  console.log(`Public portal: /  |  Private admin portal: /admin  (cookie: ${SESSION_COOKIE})`);
  if (seedResult.seeded) console.log(`Seeded ${seedResult.seeded} sample movies.`);
  if (credential.source === 'environment') {
    console.log(
      `Administrator credential managed by ADMIN_PASSWORD for user "${credential.username}" (bcrypt hash only; plaintext never stored).`
    );
  }
  if (credential.setupToken) {
    console.log('\n================ ADMINISTRATOR ONE-TIME SETUP ================');
    console.log(`Setup URL: ${credential.setupUrl || `/admin?setup=${credential.setupToken}`}`);
    console.log(`Setup token: ${credential.setupToken}`);
    console.log('Open the URL once to reveal the 1000-character password.');
    console.log('The password is stored only as a bcrypt hash and is never sent to the browser.');
    console.log('==============================================================\n');
  }
});

const shutdown = () => {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

export default app;
