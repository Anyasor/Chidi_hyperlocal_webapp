# LocalPros — Engineering Intelligence Log

Working notes for the hardening effort. One section per phase.

- **Repo:** `hyperlocal_app/` (Node 18+·Express 4·EJS·PostgreSQL/PostGIS·Socket.IO, ES modules, no ORM, hand-written parameterized SQL via `pg`)
- **Audit date:** 2026-10-14/15
- **Local runtime observed:** Node `v24.15.0`
- **Ground rules:** one phase at a time; audit before changing; small reversible changes; tests for every fix; ask before adding any dependency not pre-approved.

---

## Phase 0 — Audit (no code changes)

**Outcome:** No files modified.

**Environment caveat:** `psql` is **not installed** and no local Postgres/PostGIS is reachable (`localhost:5432` → `ECONNREFUSED`; `.env` `DB_PORT=3000` does not answer as Postgres). Therefore **item 5's `EXPLAIN ANALYZE` could not be executed** — findings there are static analysis of index expressions vs. query predicates, with the exact command to run once a DB exists.

### VERIFY items — results

| # | Item | Result | Key evidence |
|---|------|--------|--------------|
| 1 | Signup `role` whitelisted (never admin) | **PASS** | `controllers/authController.js:40` |
| 2 | Socket.IO shares session + authorizes room joins | **FAIL** | `server.js:41`, `:210-213`; `public/js/chat.js` has no socket calls |
| 3 | Ownership checks on job / booking / messages | **FAIL (messages) / PASS (jobs·dashboards) / RISK** | no `/messages/:bookingId` server route (`server.js:138`); `routes/viewRoutes.js:54-56` `?userId=` fallback |
| 4 | `/api/search` lat/lng/radius validated & capped | **PASS (cap) / FAIL (no pagination)** | `controllers/searchController.js:22,31-32,36`; hard LIMIT at `:23,:109` |
| 5 | `trust proxy` set; GiST index matches geography casts | **FAIL (both)**; EXPLAIN not run | no `trust proxy` in `server.js`; `docs/sql/schema.sql:38,58,87` vs `searchController.js:73-77`, `controllers/spatialController.js:55-59` |
| 6 | Money column type safe (no float) | **PASS** | `docs/sql/schema.sql:69-70` `NUMERIC(12,2)` |

### Detail per item

1. **Role whitelist — PASS.** `authController.js:40` → `const userRole = role === 'provider' ? 'provider' : 'customer';`, inserted as a bound param at `:49-52`. `admin` is unreachable via signup.
   - Minor: `skill` is accepted (`:28`) and echoed (`:66`) but never persisted (no column) — dead field.
   - No email/OTP gate on signup (Phase 2 scope).

2. **Socket.IO — FAIL.** `server.js:41` creates `io` with no engine middleware (no session sharing). Handler `server.js:210-213` only logs connect/disconnect — no `socket.join`, no auth, no booking room. `public/js/chat.js` never opens a socket (client-side simulation over seed data: `chat.js:251`, `:950`). No chat authorization exists.

3. **Ownership — FAIL / PASS / RISK.**
   - No `/jobs/:id`, `/bookings/:id`, or `/messages/:bookingId` server routes. Only chat route is `server.js:138` `app.get("/messages", requireAuth, ...)`; booking id resolved client-side (`chat.js:251-259`).
   - Listing routes correctly scoped: `viewRoutes.js:258` (`customer_id = $1`), `:311` (`provider_id = $1`).
   - Job creation binds session identity: `jobController.js:116` + `:292`.
   - `/admin` gated by `requireAdmin` (`server.js:147`, `middleware/auth.js:61`).
   - **RISK / latent IDOR:** `viewRoutes.js:54-56` `currentUserId()` falls back to `req.session?.userId || req.query?.userId`. A `?userId=` param is accepted as identity. Not exploitable today (requireAuth runs first) but a confused-deputy pattern. Recommend deleting the `req.query.userId` branch.

4. **Search — PASS cap / FAIL pagination.** `MAX_RADIUS_KM = 50` (`:22`), clamped at `:36`. Coord range checks `isValidLat`/`isValidLng` (`:31-32`), both required (`:39`). Fully parameterized SQL (`:60-112`). **No pagination** — hard `LIMIT ${MAX_RESULTS}` = 50 (`:23,:109`), no page/offset/cursor.

5. **trust proxy + GiST — FAIL (both).**
   - No `app.set('trust proxy', ...)` anywhere in `server.js` (grep: 0 matches). `req.ip`/rate-limit/secure-cookie-behind-proxy all unreliable.
   - Index expressions are **geometry**: `schema.sql:38,58,87` `USING GIST (ST_SetSRID(ST_MakePoint(lng,lat),4326))`. Queries filter on **geography**: `searchController.js:73-77`, `spatialController.js:55-59` `ST_DWithin(ST_MakePoint(...)::geography, ...)`. Geography predicate can't use a geometry GiST index → expect seq scans.
   - Ordering uses `ST_DistanceSphere(...::geometry)` (`searchController.js:79-83`, `spatialController.js:44-48`) — not KNN-indexable regardless.
   - **EXPLAIN not run** (no DB). Command to run once DB is up:
     ```sql
     EXPLAIN (ANALYZE, BUFFERS)
     SELECT u.id FROM users u
     JOIN provider_services ps ON ps.provider_id = u.id
     WHERE u.role = 'provider'
       AND u.lat IS NOT NULL AND u.lng IS NOT NULL
       AND ST_DWithin(ST_MakePoint(u.lng,u.lat)::geography,
                      ST_MakePoint(7.4837,9.0623)::geography, 5000);
     ```
     Expected: `Seq Scan on users`. Fix: index the geography expression (e.g. `USING GIST ((ST_SetSRID(ST_MakePoint(lng,lat),4326))::geography)`) and/or a stored `geography(Point,4326)` column.

6. **Money type — PASS.** `schema.sql:69-70` `budget_min/budget_max NUMERIC(12,2)`; also `rating NUMERIC(3,2)` (`:32`), `service_radius_km NUMERIC(6,2)` (`:30,:74`). No float money.
   - Caveat: `pg` returns NUMERIC as strings; code coerces with `Number()` for display (`viewRoutes.js:144,:158-159`). Avoid float arithmetic until Phase 2 migrates to integer **kobo**.

### Additional findings (feed Phase 1)

- No `helmet`/CSP/SRI; CDN tags are bare (`views/partials/head.ejs:27-28`, `views/index.ejs:28,30-31`).
- No CSRF, no rate limiting (neither dependency installed).
- **Logout is GET + POST** (`routes/authRoutes.js:31-32`; GET linked from `views/partials/navbar.ejs:93`, `views/partials/account-menu.ejs:38`).
- Error enumeration: signup leaks account existence via `409` (`authController.js:71-72`); login is generic but **not timing-equalized** (bcrypt only runs when a user is found — `config/passport.js:35-39`).
- Session store is default **in-memory** (`server.js:54-66`); no `connect-pg-simple`.
- Mock fallbacks are **always on** (`viewRoutes.js:186-222,276-278,327-329,374-376`; `server.js:159-204`); client search simulation always active (`public/js/search.js:12-23`).
- `public/sw.js:63-69` caches **any** same-origin `GET` 200 (`basic`) response — including authenticated HTML.
- `jsonwebtoken` is declared in `package.json` but unused in source (grep hits only `node_modules`).
- `engines.node` is `>=18` (`package.json`) — target `>=22`.
- No tests, no Dockerfile/docker-compose, no `.env.example`, no CI, no logger, no `/healthz`.
- `.env` DB name is `chideHyperlocal` while `config/db.js:13` defaults to `localpros` — README inconsistency (fix in Phase 3).

### Risks carried forward
- GiST/geography mismatch and missing pagination are **unverified at runtime** (no DB here). Stand up the PostGIS Docker container in Phase 2/3 so `EXPLAIN ANALYZE` + integration tests become executable.

---

## Open decisions (blocking Phase 1 start)

1. **Approve Phase 1 dependencies?** `helmet`, `csrf-csrf`, `express-rate-limit`, `connect-pg-simple`, and `cookie-parser`. (No dependency added without approval.)
2. **CDN/SRI approach for Bootstrap 5.3.3:**
   - (a) vendor locally under `public/` (best for CSP + SRI), or
   - (b) keep jsDelivr + add `integrity`/`crossorigin` with pinned `5.3.3` hashes.
   - Note: Google Fonts CSS is dynamic and is not SRI-able.

**Status:** Phase 0 complete. Awaiting go-ahead + the two decisions above before Phase 1.

---

## Phase 1 — Security and correctness

_Not started._ Planned scope:
1. Fix audit failures (role whitelist confirm, ownership checks, Socket.IO auth).
2. `helmet` + CSP allowing only needed CDNs; SRI on CDN tags.
3. CSRF (`csrf-csrf`) + `express-rate-limit` on `/login`, `/signup`, `/api/search`.
4. Logout POST-only; non-enumerable signup/login errors.
5. `connect-pg-simple` session store; set `trust proxy` for production.
6. Gate mock fallbacks behind `DEMO_MODE=true`; production → 503 page + logged error; remove client search simulation in prod.
7. Cap search radius at 50 km, validate coordinate ranges, paginate results.
8. `sw.js` caches only the static shell, never authenticated HTML; clear caches on logout.
9. Remove unused `jsonwebtoken`; set `engines.node >= 22`.

## Phase 2 — Core marketplace integrity

_Not started._ Planned scope: `node-pg-migrate`; new tables (messages, quotes, payments/ledger in kobo, reviews, kyc_documents, notifications, provider_availability, disputes, audit_log); job state machine service layer with atomic claims + `pg-boss` expiry; persisted chat with booking-party authz; email/phone OTP, password reset, login lockout.

## Phase 3 — Quality and operations

_Not started._ Planned scope: Zod validators + service/repository layers; unit + PostGIS-Docker integration tests + CI (lint, tests, `npm audit`); `pino` logging + request IDs + `/healthz` + graceful shutdown; Dockerfile + docker-compose (app + PostGIS), committed `.env.example`, fix README DB-name inconsistency.
