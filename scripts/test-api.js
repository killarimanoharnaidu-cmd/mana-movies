/**
 * End-to-end regression check for the Mana Movies platform.
 *
 * Boots the real Express server against a throwaway DATA_DIR and exercises the
 * full admin + public workflow over HTTP:
 *   username+password login -> upload -> public visibility -> admin-only URL
 *   -> case-insensitive search -> edit -> trash/restore -> permanent delete
 *   -> unauthenticated rejection -> VPN allowlist enforcement.
 *
 * Run with: npm run test:api
 */
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==',
  'base64'
);

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mana-test-'));
let passed = 0;
const ok = (label) => {
  passed += 1;
  console.log(`  ✓ ${label}`);
};

function boot({ port, allowlist = '', env = {} }) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['server/index.js'], {
      env: {
        ...process.env,
        PORT: String(port),
        HOST: '127.0.0.1',
        DATA_DIR: dataDir,
        ADMIN_IP_ALLOWLIST: allowlist,
        SESSION_IDLE_MINUTES: '30',
        ...env
      },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    let log = '';
    let settled = false;
    const settle = () => {
      if (settled) return;
      settled = true;
      resolve({ child, log: () => log });
    };
    const onData = (chunk) => {
      log += chunk.toString();
      if (/listening on/i.test(log)) settle();
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', (chunk) => {
      log += chunk.toString();
    });
    child.on('exit', (code) => {
      if (!settled) reject(new Error(`server exited (${code}) before it was ready:\n${log}`));
    });
    setTimeout(() => {
      if (!settled) reject(new Error(`server not ready within 25s:\n${log}`));
    }, 25000);
  });
}

const base = (port) => `http://127.0.0.1:${port}`;

async function waitForHealth(port) {
  for (let i = 0; i < 80; i += 1) {
    try {
      const res = await fetch(`${base(port)}/api/public/health`);
      if (res.ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('server did not become healthy');
}

const cookieFrom = (res) => (res.headers.getSetCookie?.() || [res.headers.get('set-cookie') || ''])
  .map((value) => String(value).split(';')[0])
  .filter(Boolean)
  .join('; ');

async function main() {
  const ADMIN_USERNAME = 'mana-movies';
  const ADMIN_PASSWORD = 'TestAdmin!2026-verify';

  // The committed built-in account must exist on a fresh database with no token hand-off.
  const builtIn = await boot({ port: 3411 });
  assert.ok(!/Paste:\s*[a-f0-9]{64}/.test(builtIn.log()), 'no setup token is printed on first boot');
  const builtInStatus = await (await fetch(base(3411) + '/api/admin/network')).json();
  assert.equal(builtInStatus.account.accountExists, true, 'built-in administrator exists');
  assert.equal(builtInStatus.account.username, 'mana-movies', 'built-in username is mana-movies');
  builtIn.child.kill();

  const PORT = 3412;
  const server = await boot({ port: PORT, env: { ADMIN_USERNAME, ADMIN_PASSWORD } });
  const API = `${base(PORT)}/api`;
  let cookie = '';
  const auth = () => ({ cookie, 'content-type': 'application/json' });
  const fail = [];

  try {
    await waitForHealth(PORT);

    /* ---------- public portal ---------- */
    const home = await fetch(`${API}/public/home`);
    assert.equal(home.status, 200);
    const homeBody = await home.json();
    assert.ok(Array.isArray(homeBody.latest), 'home returns latest movies');
    assert.ok(homeBody.collections.length === 6, 'six year collections');
    ok('public home payload with year collections');

    const publicList = await fetch(`${API}/public/movies?limit=60`);
    const publicRaw = await publicList.text();
    assert.ok(!/privateUrl"|private_url"|\.m3u8/.test(publicRaw), 'public payload must not expose private URLs');
    ok('public movie API never returns private URLs');

    /* ---------- unauthenticated admin access ---------- */
    const denied = await fetch(`${API}/admin/stats`);
    assert.equal(denied.status, 401);
    const deniedPage = await fetch(`${base(PORT)}/admin`, { redirect: 'manual' });
    assert.ok([200, 401, 403, 302].includes(deniedPage.status));
    ok('admin API rejects unauthenticated requests');

    /* ---------- administrator sign in ---------- */
    const network = await (await fetch(API + '/admin/network')).json();
    assert.equal(network.account.accountExists, true, 'administrator account is ready');
    assert.equal(network.account.username, ADMIN_USERNAME);
    const setupStatus = await fetch(API + '/admin/setup/status');
    assert.equal(setupStatus.status, 404, 'setup-token endpoints are removed');
    const setupClaim = await fetch(API + '/admin/setup/claim', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: 'x', username: 'y', password: 'z' })
    });
    assert.equal(setupClaim.status, 404, 'setup claim endpoint is removed');
    ok('username + password account; setup-token endpoints removed');

    /* ---------- login ---------- */
    const badLogin = await fetch(`${API}/admin/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: ADMIN_USERNAME, password: 'wrong-password' })
    });
    assert.equal(badLogin.status, 401);
    const unknownUser = await fetch(API + '/admin/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'not-an-admin', password: ADMIN_PASSWORD })
    });
    assert.equal(unknownUser.status, 401, 'unknown username is rejected');
    ok('unknown username and wrong password are rejected');
    const login = await fetch(`${API}/admin/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: ADMIN_USERNAME, password: ADMIN_PASSWORD })
    });
    assert.equal(login.status, 200);
    cookie = cookieFrom(login);
    assert.ok(cookie.includes('mm_admin_session'), 'session cookie issued');
    const session = await (await fetch(`${API}/admin/session`, { headers: { cookie } })).json();
    assert.equal(session.authenticated, true);
    ok('admin login issues an authenticated session');

    /* ---------- upload a movie ---------- */
    const form = new FormData();
    form.set('title', 'Regression Saga');
    form.set('releaseYear', '2025');
    form.set('language', 'Telugu');
    form.set('genre', 'Action, Drama');
    form.set('description', 'Created by the automated regression check.');
    form.set('privateUrl', 'https://private.example.com/watch/regression-saga');
    form.set('status', 'published');
    form.set('poster', new Blob([PNG], { type: 'image/png' }), 'poster.png');
    const created = await fetch(`${API}/admin/movies`, { method: 'POST', headers: { cookie }, body: form });
    assert.equal(created.status, 201, `create movie failed: ${await created.clone().text()}`);
    const createdBody = await created.json();
    const movie = createdBody.movie;
    assert.ok(movie.id, 'movie id returned');
    assert.ok(movie.posterUrl, 'poster url returned to admin');
    assert.ok(!JSON.stringify(createdBody).includes('watch/regression-saga'), 'create response masks private URL');
    ok('admin poster upload + publish creates a movie');

    const posterFile = path.join(dataDir, 'posters', path.basename(movie.posterUrl));
    assert.ok(fs.existsSync(posterFile), 'poster file written to disk');

    /* ---------- published movie is public ---------- */
    const detail = await fetch(`${API}/public/movies/${movie.id}`);
    assert.equal(detail.status, 200);
    const detailRaw = await detail.text();
    assert.ok(detailRaw.includes('Regression Saga'));
    assert.ok(!detailRaw.includes('private.example.com'), 'detail page hides the private URL');
    ok('published movie appears publicly without its private URL');

    /* ---------- case-insensitive, whitespace-tolerant search ---------- */
    for (const term of ['REGRESSION SAGA', 'regression saga', '   Regression   Saga   ', 'regr']) {
      const res = await fetch(`${API}/public/movies?q=${encodeURIComponent(term)}`);
      const body = await res.json();
      assert.ok(
        body.movies.some((m) => m.id === movie.id),
        `search "${term}" should match the movie`
      );
    }
    ok('search is case-insensitive and ignores extra spaces');

    const byYear = await (await fetch(`${API}/public/movies?year=2025`)).json();
    assert.ok(byYear.movies.every((m) => m.releaseYear === 2025));
    assert.ok(byYear.movies.some((m) => m.id === movie.id));
    ok('movie appears in its release-year category');

    /* ---------- admin-only private URL ---------- */
    const anonUrl = await fetch(`${API}/admin/movies/${movie.id}/url`);
    assert.equal(anonUrl.status, 401);
    const adminUrl = await fetch(`${API}/admin/movies/${movie.id}/url`, { headers: { cookie } });
    assert.equal(adminUrl.status, 200);
    const urlBody = await adminUrl.json();
    assert.equal(urlBody.url, 'https://private.example.com/watch/regression-saga');
    ok('private URL is readable only by the authenticated admin');

    /* ---------- edit ---------- */
    const edit = new FormData();
    edit.set('title', 'Regression Saga Remastered');
    edit.set('description', 'Updated description from the regression check.');
    edit.set('releaseYear', '2026');
    const patched = await fetch(`${API}/admin/movies/${movie.id}`, {
      method: 'PATCH',
      headers: { cookie },
      body: edit
    });
    assert.equal(patched.status, 200, `patch failed: ${await patched.clone().text()}`);
    const afterEdit = await (await fetch(`${API}/public/movies/${movie.id}`)).json();
    assert.equal(afterEdit.movie.title, 'Regression Saga Remastered');
    assert.equal(afterEdit.movie.releaseYear, 2026);
    ok('edit updates the public record immediately');

    /* ---------- trash + restore ---------- */
    const trashed = await fetch(`${API}/admin/movies/${movie.id}/trash`, { method: 'POST', headers: { cookie } });
    assert.equal(trashed.status, 200);
    assert.equal((await fetch(`${API}/public/movies/${movie.id}`)).status, 404);
    const trashList = await (await fetch(`${API}/admin/movies?view=trash`, { headers: { cookie } })).json();
    assert.ok(trashList.movies.some((m) => m.id === movie.id));
    const restored = await fetch(`${API}/admin/movies/${movie.id}/restore`, { method: 'POST', headers: { cookie } });
    assert.equal(restored.status, 200);
    assert.equal((await fetch(`${API}/public/movies/${movie.id}`)).status, 200);
    ok('trash hides the movie and restore brings it back');

    /* ---------- permanent delete ---------- */
    const removed = await fetch(`${API}/admin/movies/${movie.id}`, { method: 'DELETE', headers: { cookie } });
    assert.equal(removed.status, 200);
    assert.equal((await fetch(`${API}/public/movies/${movie.id}`)).status, 404);
    assert.equal((await fetch(`${API}/admin/movies/${movie.id}`, { headers: { cookie } })).status, 404);
    const active = await (await fetch(`${API}/admin/movies`, { headers: { cookie } })).json();
    const trash = await (await fetch(`${API}/admin/movies?view=trash`, { headers: { cookie } })).json();
    assert.ok(!active.movies.some((m) => m.id === movie.id), 'gone from manage list');
    assert.ok(!trash.movies.some((m) => m.id === movie.id), 'gone from trash');
    const searchAfter = await (await fetch(`${API}/public/movies?q=Regression%20Saga`)).json();
    assert.ok(!searchAfter.movies.some((m) => m.id === movie.id), 'gone from search');
    const homeAfter = await (await fetch(`${API}/public/home`)).json();
    const homeIds = [
      ...homeAfter.latest.map((m) => m.id),
      ...homeAfter.recent.map((m) => m.id),
      ...homeAfter.collections.flatMap((c) => c.movies.map((m) => m.id))
    ];
    assert.ok(!homeIds.includes(movie.id), 'gone from public home');
    assert.ok(!fs.existsSync(posterFile), 'poster file deleted from storage');
    ok('permanent delete removes record, poster file and every listing');

    /* ---------- logout ---------- */
    const logout = await fetch(`${API}/admin/logout`, { method: 'POST', headers: { cookie } });
    assert.equal(logout.status, 200);
    assert.equal((await fetch(`${API}/admin/session`, { headers: { cookie } })).status, 401);
    ok('logout invalidates the session');
  } finally {
    server.child.kill('SIGTERM');
  }

  /* ---------- VPN allowlist enforcement ---------- */
  const vpnPort = 3412;
  const guarded = await boot({ port: vpnPort, allowlist: '10.99.0.0/24,100.64.0.0/10' });
  try {
    await waitForHealth(vpnPort);
    const adminBlocked = await fetch(`${base(vpnPort)}/api/admin/session`);
    assert.equal(adminBlocked.status, 403, 'admin API blocked outside the allowlist');
    const pageBlocked = await fetch(`${base(vpnPort)}/admin/movies`);
    assert.equal(pageBlocked.status, 403, 'admin pages blocked outside the allowlist');
    const publicOk = await fetch(`${base(vpnPort)}/api/public/movies?limit=3`);
    assert.equal(publicOk.status, 200, 'public portal stays open without VPN');
    ok('VPN allowlist blocks admin routes while the public site stays open');
  } finally {
    guarded.child.kill('SIGTERM');
  }

  /* ---------- environment-provided administrator credential ---------- */
  const envPort = 3413;
  const envUser = 'mana-movies';
  const envPassword = `Env-Managed!Pass-2026-${'q7#Lz'.repeat(12)}`;
  const managed = await boot({
    port: envPort,
    env: { ADMIN_USERNAME: envUser, ADMIN_PASSWORD: envPassword }
  });
  try {
    await waitForHealth(envPort);
    const managedBase = base(envPort);
    const managedStatus = await (await fetch(`${managedBase}/api/admin/setup/status`)).json();
    assert.equal(managedStatus.setupRequired, false, 'no one-time setup when ADMIN_PASSWORD is set');
    assert.equal(managedStatus.completed, true);

    const wrongLogin = await fetch(`${managedBase}/api/admin/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password: 'definitely-not-the-password' })
    });
    assert.equal(wrongLogin.status, 401, 'wrong password is still rejected');

    const rightLogin = await fetch(`${managedBase}/api/admin/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password: envPassword })
    });
    assert.equal(rightLogin.status, 200, `env credential login failed: ${await rightLogin.clone().text()}`);
    const rightBody = await rightLogin.json();
    assert.equal(rightBody.admin.username, envUser, 'configured username is adopted');

    const managedCookie = cookieFrom(rightLogin);
    const settings = await (
      await fetch(`${managedBase}/api/admin/settings`, { headers: { cookie: managedCookie } })
    ).json();
    assert.match(settings.security.credentialSource, /environment/);
    assert.equal(settings.environment.credentialManagedByEnv, true);
    ok('environment-provided credential (ADMIN_USERNAME/ADMIN_PASSWORD) drives the login');
  } finally {
    managed.child.kill('SIGTERM');
  }

  /* ---------- owner-chosen credential via the one-time setup token ---------- */
  const claimPort = 3414;
  const claimDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mana-claim-'));
  const claimUser = 'mana-movies';
  const claimPassword = `Owner!Chosen-${'Zx9#k'.repeat(30)}`;
  const claim = await boot({ port: claimPort, env: { DATA_DIR: claimDir } });
  try {
    assert.ok(claim.token, 'fresh database prints a setup token for the claim flow');
    await waitForHealth(claimPort);
    const claimBase = base(claimPort);

    const weak = await fetch(`${claimBase}/api/admin/setup/claim`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: claim.token, username: claimUser, password: 'short' })
    });
    assert.equal(weak.status, 400, 'a short password is rejected');

    const claimed = await fetch(`${claimBase}/api/admin/setup/claim`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: claim.token, username: claimUser, password: claimPassword })
    });
    assert.equal(claimed.status, 200, `claim failed: ${await claimed.clone().text()}`);
    const claimedBody = await claimed.json();
    assert.equal(claimedBody.username, claimUser);
    assert.ok(!claimedBody.password, 'the claim response never echoes the password');

    const claimLogin = await fetch(`${claimBase}/api/admin/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password: claimPassword })
    });
    assert.equal(claimLogin.status, 200, `owner-chosen login failed: ${await claimLogin.clone().text()}`);
    const claimBody = await claimLogin.json();
    assert.equal(claimBody.admin.username, claimUser, 'the owner-chosen username is adopted');

    const reused = await fetch(`${claimBase}/api/admin/setup/claim`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: claim.token, username: 'someone-else', password: claimPassword })
    });
    assert.equal(reused.status, 400, 'the setup token cannot be reused after claiming');

    const claimCookie = cookieFrom(claimLogin);
    const claimSettings = await (
      await fetch(`${claimBase}/api/admin/settings`, { headers: { cookie: claimCookie } })
    ).json();
    assert.equal(claimSettings.admin.username, claimUser);
    ok('owner-chosen username and password can be set with the setup token');
  } finally {
    claim.child.kill('SIGTERM');
    fs.rmSync(claimDir, { recursive: true, force: true });
  }

  fs.rmSync(dataDir, { recursive: true, force: true });
  console.log(`\nAll ${passed} checks passed.\n`);
}

main().catch((error) => {
  console.error('\nFAILED:', error.message);
  fs.rmSync(dataDir, { recursive: true, force: true });
  process.exit(1);
});
