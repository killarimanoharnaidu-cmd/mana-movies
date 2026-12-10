# Mana Movies — Telugu Movie Management Platform

A production-style Telugu movie catalogue with **two completely separate portals**:

| Portal | URL | Access |
| --- | --- | --- |
| **Public website** | `/` | Open to everyone, no VPN, no admin UI anywhere |
| **Private admin portal** | `/admin` | Backend-authenticated, optional VPN/IP allowlist |

Both portals are served by one Express server on `0.0.0.0:$PORT`, with the React client built by Vite into `dist/`.

---

## Feature map

### Public portal
* Cinematic black / dark-grey / cinematic-red design, fully responsive (desktop, laptop, tablet, Android, iPhone).
* Navigation: Home, Telugu Movies, 2027, 2026, 2025, 2024, 2023, 2022.
* Movie poster grid, Latest Movies, Recently Added, year-wise collections.
* One instant search bar over title, genre and language across every year — case-insensitive and whitespace-tolerant (`PUSHPA` = `Pushpa` = `pushpa`).
* Movie detail pages.
* **No admin link, no admin button, no admin route in any public markup.**
* **Private movie URLs never appear** in public HTML, public JavaScript state or public API responses. The public API is served by `toPublicMovie()`, which whitelists fields and never selects the URL column.

### Admin portal (`/admin`)
* One-time credential setup with a randomly generated **1000-character** password (uppercase, lowercase, digits, special characters).
* bcrypt password hashing (cost 12), optional TOTP two-factor authentication, login rate limiting and account lockout, idle + absolute session expiry, `HttpOnly`/`SameSite=Strict` cookies, and backend authorization on every admin route.
* Dashboard: total / published / draft / trashed counts, movies by year, recently uploaded, recent activity log.
* Add movie: poster upload with preview (JPG, JPEG, PNG, WebP), title, year, language, genre, description, private URL, publish or save as draft.
* Manage movies: search, filter by year and status, edit any field, replace poster, publish/unpublish, trash.
* Admin-only **Movie URL** reveal plus **Copy URL** with a success notification.
* Delete: confirmation dialog with **Cancel** / **Permanently Delete**. Permanent deletion removes the database row, the stored poster file, the private URL, the metadata, and invalidates the public cache — so the movie disappears from every list, year category, search result and suggestion.
* Settings: 2FA enrolment, VPN status, password rotation, audit log.

---

## Local development

```bash
npm install
npm run dev        # Vite dev server + API (see scripts/dev.js)
```

Production-style run:

```bash
npm run build
npm start          # Express on http://0.0.0.0:3000
```

Checks:

```bash
npm run build      # client bundle
npm run test:api   # 16 end-to-end checks against a throwaway database
```

`npm run test:api` boots the real server on a temporary `DATA_DIR` and verifies: public payloads contain no private URLs, admin routes reject unauthenticated callers, the 1000-character credential is revealed exactly once, login issues a session, upload + publish makes a movie public, search is case-insensitive, year categories are correct, the private URL is readable only by the admin, edit updates the public record, trash/restore works, permanent delete removes record + poster file + every listing, logout invalidates the session, and the VPN allowlist blocks admin routes while the public site stays open.

---

## Setting your own administrator username and password

Instead of the generated credential you can pin the administrator login with two
environment variables:

```bash
ADMIN_USERNAME="mana-movies"
ADMIN_PASSWORD="<your long password>"
```

On AppJet: **Settings → Environment variables**. On every boot the server adopts
these values: it hashes the password (bcrypt cost 12 over a SHA-256 digest, so
passwords longer than bcrypt's 72-byte limit still count in full), renames the
administrator account to `ADMIN_USERNAME`, drops other admin accounts and all
sessions, and marks the one-time hand-off as complete so `/admin` shows the
normal login screen. Only the hash is stored — the plaintext is never written to
the database, the browser or the logs.

* Changing `ADMIN_PASSWORD` later logs everyone out on the next restart.
* Unset `ADMIN_PASSWORD` to fall back to the generated one-time credential flow.
* The admin Settings page shows `credentialSource` so you can confirm which mode is active.

### Setting your own credentials without Settings values

You do not need any environment variable to choose your own administrator
username and password. Open `/admin` on the running app, read the one-time setup
token from the runtime logs, paste it into the setup panel and choose **Set my own
username and password**. The claim is guarded by the same single-use token (five
attempts, then the encrypted hand-off is destroyed), applies the same validation
(3–32 character username, 12+ character password) and the same bcrypt cost 12 over
a SHA-256 digest, and immediately becomes the only administrator account. The
generated 1000-character password is not used in that case.

---

## Administrator credential setup (one time)

1. Start the server. On first boot it creates the administrator account and prints a **one-time setup token**:

   ```
   === ADMINISTRATOR CREDENTIAL SETUP ===
   Paste: <64-hex-token>
   Open /admin and paste this token to reveal the password exactly once.
   ```

   On AppJet hosting, open the app's **runtime logs** to read this token (it is printed on first boot only).

2. Open `/admin`, paste the token into the **One-time credential setup** panel, then either reveal the generated password or choose **Set my own username and password** to claim the account with credentials you pick.
3. The generated 1000-character password is displayed **once**. Copy it into a password manager immediately — only its bcrypt hash is stored.

Rotate the password at any time from the server console:

```bash
npm run admin:reset     # prints a new 1000-character password once, resets 2FA and all sessions
```

The database never stores the plaintext password, and the one-time hand-off record is AES-256-GCM encrypted under the setup token, which exists only in the server log.

---

## VPN / network restriction for the admin portal

Admin access is restricted at the **server**, not by hiding buttons. Set an IP/CIDR allowlist:

```bash
ADMIN_IP_ALLOWLIST="10.8.0.0/24,100.64.0.0/10,203.0.113.7"
```

* Empty/unset → admin portal reachable from any IP (still requires the password and optional 2FA).
* Set → `/admin` and `/api/admin/*` return **403 `network_blocked`** for every other address. The public website is unaffected.
* `100.64.0.0/10` is Tailscale's CGNAT range; `10.8.0.0/24` is a typical WireGuard subnet; OpenVPN commonly uses `10.8.0.0/24` or `192.168.255.0/24`.
* Behind a reverse proxy, `TRUST_PROXY` (default `1`) makes the server use `X-Forwarded-For`.

This app enforces the allowlist itself; the VPN tunnels are provided by your existing WireGuard / OpenVPN / Tailscale setup. There is no simulated VPN feature — if the allowlist is configured, an unauthorized public IP is genuinely rejected by the backend.

### Recommended VPN flow
1. Bring up WireGuard / OpenVPN / Tailscale and note the client address the server sees.
2. Put that subnet in `ADMIN_IP_ALLOWLIST` (Settings → Environment variables on AppJet).
3. Verify: `curl -i https://<your-app>/api/admin/session` from outside the VPN → `403 network_blocked`; from inside → `401 not_authenticated` (i.e. the network gate passed).

---

## Environment variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port (platform-provided on AppJet) |
| `HOST` | `0.0.0.0` | Bind address |
| `DATA_DIR` | `./data` | SQLite database + uploaded posters |
| `ADMIN_USERNAME` | `admin` | Administrator account name |
| `ADMIN_PASSWORD` | *(empty)* | Fixed administrator password; when set it replaces the generated one-time credential |
| `ADMIN_IP_ALLOWLIST` | *(empty)* | Comma-separated IP/CIDR allowlist for the admin portal |
| `SESSION_IDLE_MINUTES` | see `server/config.js` | Idle session timeout |
| `TRUST_PROXY` | `1` | Trust `X-Forwarded-For` from a reverse proxy |

---

## Data & storage

* **Database:** real SQLite (file-backed, via `sql.js`) at `$DATA_DIR/mana-movies.db`, with tables for admins, sessions, login attempts, movies, audit log and the one-time credential hand-off.
* **Poster storage:** `$DATA_DIR/posters`, served from `/media/posters/...` with type/size validation (max size in `server/config.js`). Posters are generated as original artwork for the seeded demo catalogue — no third-party copyrighted material is bundled.
* **Private URLs** live in the `movies.private_url` column and are only ever read by authenticated admin endpoints.

> **Hosting note:** on the Free AppJet plan there is no persistent disk, so the database and posters live in the container's writable layer. They survive restarts and redeploys of the same image but are cleared when the container is recreated. Persistent disks are available on Starter/Pro (Settings → Billing). Locally, `data/` persists normally.

---

## Deployment

The included `Dockerfile` builds the client and runs the Express server:

```bash
docker build -t mana-movies .
docker run -p 3000:3000 -e ADMIN_IP_ALLOWLIST="10.8.0.0/24" -v "$PWD/data:/app/data" mana-movies
```

Mount `$DATA_DIR` as a volume (or use a persistent disk) if you want the catalogue and posters to outlive the container.

AppJet deploys this branch automatically; the server reads `process.env.PORT` and binds `0.0.0.0`.

---

## Security notes

* Separate public/admin API surfaces; the public one cannot return a private URL by construction.
* bcrypt hashing, rate limiting, lockout, session rotation on login, CSRF-resistant `SameSite=Strict` cookies, and `no-store` headers on admin responses.
* Content-Security-Policy, `X-Content-Type-Options`, `Referrer-Policy`, frame-ancestors denial and HSTS behind HTTPS.
* Poster uploads are validated by MIME sniffing and size limits; stored filenames are server-generated.
* Permanent deletion is a real delete (row + file), not a UI-only hide.
* Dependency scan (`run_tests` security preset): 125 packages, 0 high/critical findings at the time of the last scan.

Only add movie content and URLs you are authorised to manage.
