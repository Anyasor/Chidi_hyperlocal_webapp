# Phase 1 — Security & correctness hardening

Branch: `hardening/phase-1` (nothing pushed). One commit per numbered item plus a
tests commit and a docs commit. Working tree clean. `npm test` → **19/19 passing**.

## Changes per item

### 1 — Socket.IO auth/origin + identity fallback (`d24e492`)
- Share the Express session/passport with engine.io via `io.engine.use(sessionMiddleware)`.
- Reject unauthenticated socket connections.
- Origin allowlist from `ALLOWED_ORIGINS`, else same-origin. No rooms yet (Phase 2).
- listen-only-when-main guard; exports `{ app, server, io, sessionMiddleware, originAllowed }`.
- Deleted the `req.query.userId` fallback in `viewRoutes.js` `currentUserId()`.

### 2 — helmet + strict CSP + vendored assets (`494bbfa`)
- CSP with no `unsafe-inline` (script/style/font/connect/img `'self'`,
  `script-src-attr 'none'`); `upgrade-insecure-requests` only in prod.
- Vendored Bootstrap 5.3.3 CSS/JS and self-hosted Inter (7 woff2 subsets) under
  `public/vendor/`; removed all CDN links/preconnects.
- Replaced 26 inline `style=` attributes with utility classes and externalized
  `error.ejs`'s `<style>` + `javascript:` link (`public/css/error.css`, `public/js/error.js`).

### 3 — CSRF + rate limiting (`0dc1510`)
- `csrf-csrf` double-submit cookie bound to the session id.
- Token exposed via `res.locals.csrfToken`, `<meta name="csrf-token">`, and
  `GET /csrf-token`; sent as `x-csrf-token` (fetch) or `_csrf` (forms).
- `express-rate-limit` on `/login`, `/signup`, `/api/search`.
- Central error handler: JSON for API/auth, error page otherwise.

### 4 — Logout + auth hardening (`c2e846d`)
- POST-only logout with CSRF; GET links in `navbar.ejs` / `account-menu.ejs` /
  `admin.ejs` → POST forms; `Clear-Site-Data`.
- Session regeneration on login (session fixation).
- Dummy bcrypt compare when the user is absent (timing).
- `SESSION_SECRET` fail-fast at boot (no fallback).
- Generic duplicate-email signup response (reduces account enumeration).

### 5 — Session store + proxy (`6b2adeb`)
- `connect-pg-simple` session store (SQL migration `004`).
- Memory store under `NODE_ENV=test` / `DEMO_MODE`.
- `TRUST_PROXY` env (off by default).

### 6 — DEMO_MODE gating (`98eab97`)
- Mock routes + view-route fixtures only when `DEMO_MODE=true`.
- Otherwise: log the error + render a 503 error page.
- Client search simulation only in demo mode; `<meta name="lp-demo">`.

### 7 — Search pagination + PostGIS fix (`99eff06`)
- `page` / `limit` (max **20**) with stable `ORDER BY` (`id` tiebreak); returns
  `total` / `hasMore`.
- `EXISTS` replaces the `DISTINCT ON` join.
- Stored generated `geography(Point,4326)` columns + GiST indexes on
  `users` / `addresses` / `jobs` (migration `003`, `schema.sql` updated);
  queries filter on the column and order with `<->`.

### 8 — Service worker (`02a2b73`)
- Static allowlist only (`/css`, `/js`, `/vendor`, `/assets`, manifest,
  `offline.html`); navigations never cached (network-only + `offline.html` fallback).
- Cache version bumped; `CLEAR_CACHES` message; caches cleared on logout via
  `/?signedout=1`.

### 9 — Deps / env (`268e00a`)
- Removed unused `jsonwebtoken` (−14 transitive packages, 0 vulns).
- `engines.node >= 22`.
- Confirmed `.env` is git-ignored.

### Tests (`97d8eda`)
- `tests/` with `node:test` + global `fetch` (`npm test`).
- Covers: role whitelist, CSRF rejection, rate limiting, search
  validation/pagination, logout. **No supertest** (used `app.listen(0)` + `fetch`).

### Docs (`9b28062`)
- Recorded Phase 1 completion in `intell.md`.

## Files touched (highlights)
- `server.js`
- `middleware/security.js` (new), `middleware/auth.js`
- `routes/{authRoutes,apiRoutes,viewRoutes}.js`
- `controllers/{authController,searchController,spatialController}.js`
- `config/passport.js`
- `public/js/{core,auth,job,search,admin}.js`
- `public/sw.js`, `public/offline.html`
- `public/css/{navbar,dashboard,offline,tokens}.css`
- `views/**` (heads + logout forms)
- `docs/sql/migrations/003_add_geography_columns.sql`
- `docs/sql/migrations/004_pg_session_table.sql`
- `docs/sql/schema.sql`
- `tests/**` (new)
- `package.json` / `package-lock.json`

## Commits
```
9b28062 docs: record Phase 1 completion in intell.md
97d8eda test: add node:test suite (role whitelist, CSRF, rate limit, search, logout)
268e00a chore(deps): drop unused jsonwebtoken; require Node >=22
02a2b73 feat(pwa): restrict service worker to a static asset allowlist
99eff06 feat(search): pagination + geography columns/GiST indexes with KNN ordering
98eab97 feat(ops): gate mock fallbacks behind DEMO_MODE; 503 + log in production
6b2adeb feat(session): PostgreSQL session store (connect-pg-simple) + TRUST_PROXY env
c2e846d feat(auth): POST-only logout, generic signup errors, session fixation & timing hardening
0dc1510 feat(security): CSRF (double-submit cookie) + rate limiting
494bbfa feat(security): helmet + strict CSP; vendor Bootstrap 5.3.3 and Inter
d24e492 fix(security): authenticate & origin-restrict Socket.IO; drop ?userId identity fallback
47b2d33 chore(baseline): snapshot LocalPros before Phase 1 hardening
```

## Manual verification steps
1. `npm install && npm test` → 19 pass.
2. Apply `docs/sql/migrations/003_add_geography_columns.sql` to the DB, then run
   the `EXPLAIN (ANALYZE, BUFFERS)` commands in that file (after
   `ANALYZE users; ANALYZE jobs;`).
3. `npm start` (or `DEMO_MODE=true npm start`); check login → logout returns to
   `/?signedout=1`; DevTools shows caches cleared.
4. Confirm `GET /logout` → 404 and a bare `POST /logout` → 403.

## Verification actually run
- **GiST/geography**: DDL executed successfully on the live PostgreSQL 18.4
  inside a **rolled-back transaction** (nothing persisted). `EXPLAIN ANALYZE`
  showed `Bitmap Index Scan on idx_users_location_gix` being used for the
  `ST_DWithin` predicate — the old geometry expression index could not serve a
  geography predicate. **No speedup claimed**: tables are tiny (8 users / 7
  jobs), so planner cost is not representative.
- CSRF / logout / rate-limit behaviors verified over HTTP (403 / 302 / 429 as
  expected).

## Remaining risks / notes
- **Migration not applied.** `003` must be run for `/api/search` and nearby-jobs
  to work against the live DB — until then they return 503
  (`column u.location does not exist`). `003` / `004` are idempotent and safe to
  re-run.
- **`.env` `DB_PORT=3000`** is non-standard, but a successful connection to
  PostgreSQL on it confirms it is correct for this environment. `.env` left
  unchanged; no `.env.example` yet (deferred to Phase 3).
- **CSRF session binding**: issuing a token persists an anonymous session (so the
  id mixed into the HMAC stays stable). Minor session-row growth.
- **Logout cache clearing** relies on the `?signedout=1` client hook on
  non-secure origins; `Clear-Site-Data` covers HTTPS.
- **Enumeration**: duplicate signup now returns a generic 400, but status still
  differs from a 201 success (full parity needs an email flow — Phase 2).
- **Timing-equalized login** uses a fixed dummy hash; good enough, not a
  constant-time guarantee.
- `process.exit(1)` on missing `SESSION_SECRET` happens at import time.

## Status
Phase 1 complete. Stopped before **Phase 2** pending go-ahead.

### Open follow-ups
- (a) Apply migration `003` to the DB and run the real `EXPLAIN ANALYZE`.
- (b) Proceed to Phase 2.
