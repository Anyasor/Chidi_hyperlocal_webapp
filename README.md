<!-- Banner -->
<div align="center">

# 🏘️ LocalPros — Hyperlocal On-Demand Services Marketplace

**Find and book vetted local pros — plumbers, electricians, cleaners, technicians — within minutes of home.**

[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22-339933?logo=node.js&logoColor=white)](https://nodejs.org)
[![Express](https://img.shields.io/badge/Express-4.21-000000?logo=express&logoColor=white)](https://expressjs.com)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-PostGIS-4169E1?logo=postgresql&logoColor=white)](https://postgis.net)
[![EJS](https://img.shields.io/badge/EJS-3.1-B4CA65)](https://ejs.co)
[![Socket.IO](https://img.shields.io/badge/Socket.IO-4.8-010101?logo=socket.io&logoColor=white)](https://socket.io)
[![License: UNLICENSED](https://img.shields.io/badge/License-UNLICENSED-lightgrey)](#license)

</div>

---

## 1. Overview

LocalPros is a full-stack, server-rendered **hyperlocal services marketplace** built on Node.js, Express, EJS, PostgreSQL/PostGIS and Socket.IO. It connects **customers** who need home services with **verified nearby providers**. Operations teams get a **Super Admin** console for KYC verification, disputes, service zones and payouts — this console is currently a **UI prototype, not yet backed by data**.

> 💳 **Payments are not implemented.** The app lets customers post jobs and providers browse nearby leads, but there is no checkout, escrow, wallet or money movement. Any balance, earnings, escrow or payout figures shown in the UI are static prototype values.

**Target users**

- **Customers** — homeowners and renters who want a trusted, nearby, priced-upfront tradesperson.
- **Providers** — plumbers, electricians, cleaners, carpenters and other specialists who want local job leads and a schedule.
- **Admins / Ops** — teams handling provider verification, dispute resolution, zone configuration and commission payouts (the admin console is a UI prototype; these workflows are not yet backed by data).

**Key use cases**

- Post a job in a 3-step wizard (service → location → schedule/budget) and track it to completion.
- Discover **providers near you** with a PostGIS-backed hero search (category + coordinates + radius).
- Providers see a **distance-filtered lead feed** and their **daily schedule**, using their live service radius.
- An **in-app chat interface** with a live-updating message thread (currently a client-side prototype — messages are not relayed or persisted yet), plus rich dashboards and a PWA-installable mobile experience.

---

## 2. Core Features

### Marketplace & Booking
- **3-step job posting wizard** (`POST /jobs/new`) — service details, address/location, schedule and budget, with server-side validation for every field.
- **Draft management flow**: job title (5–120 chars), description, notes, photo references (up to 4), scheduled date/time slots (Morning/Afternoon/Evening) and fixed vs. quote-based pricing.
- **Address resolution** — chooses a saved default address, a typed "new" address, or a GPS lat/lng pin (with a machine-readable `NO_SAVED_ADDRESS` fallback code).
- **Customer dashboard** — "My Bookings" table with status pills (Pending / Confirmed / In Progress / Completed / Canceled) and an "Active job" progress tracker banner.

### Authentication & Security
- **Session-based authentication** via `express-session` + **Passport Local strategy** (login with email *or* phone).
- **bcrypt password hashing** (10 salt rounds) — plain-text passwords are never stored.
- **Role-based access control (RBAC)** — `requireAuth`, `requireRole('customer'|'provider'|'admin')` and `requireAdmin` middleware.
- **Content-aware responses** — unauthenticated API/XHR clients receive `401`/`403` JSON, while browsers are redirected to `/login` or their own dashboard.
- **Hardened sessions** — `httpOnly`, `sameSite=lax` cookies, `secure` in production, 7-day expiry; the session id is **regenerated on login** to prevent session fixation. `SESSION_SECRET` is **required at boot** (≥32 chars — the process exits if it is missing or shorter).
- **CSRF protection** — `csrf-csrf` double-submit cookie bound to the session id; the token is exposed via `<meta name="csrf-token">` and `GET /csrf-token`, and echoed as `x-csrf-token` (fetch) or the `_csrf` form field. Every unsafe request (POST/PUT/PATCH/DELETE) is protected.
- **Rate limiting** — `express-rate-limit` on `/login`, `/signup`, `/api/search` and `GET /csrf-token`.
- **Security headers / CSP** — `helmet` with a strict Content-Security-Policy (no `unsafe-inline`); Bootstrap and Inter are self-hosted so no third-party origins are allowed.
- **Signup validation** — name, RFC-ish email regex and a minimum 8-character password; duplicate emails return a **generic `400`** instead of a "user exists" message. This *reduces* account enumeration but does not eliminate it — the status still differs from a successful `201` (full parity needs an email-verification flow).
- **Uniform login timing** — a dummy bcrypt compare runs when the account is not found, so login timing differences are *reduced* (not eliminated) between a registered and an unregistered email/phone.
- **POST-only logout** — CSRF-protected, clears the session + CSRF cookies and sends `Clear-Site-Data`; there is no `GET /logout`.

### Geospatial Search & Matching
- **PostGIS-powered hero search** (`GET /api/search?category=&lat=&lng=&radius=&page=&limit=`) using `ST_DWithin` (geography, meters) for radius filtering and the GiST-index-backed KNN operator `<->` for distance ordering.
- **Generated geography columns** — `users`, `addresses` and `jobs` carry a stored generated `geography(Point,4326)` `location` column with a GiST index (migration `003`); queries filter on it directly and order with `<->`.
- **Pagination** — `page` (1-based) and `limit` (max **20**, default 10) with a stable `ORDER BY` (ties broken by id); the response includes `total` and `hasMore`.
- **Nearby-job matching** (`getNearbyJobs`) for provider lead feeds — pending jobs within the provider's service radius, sorted by distance via `<->`.
- **Graceful degradation** — unknown categories return `matched: false`; search failures return `503`. The client only falls back to its local simulation in **demo mode** — otherwise it shows an honest "unavailable" message.

### Role-Based Dashboards & UX
- **Customer dashboard** — bookings, filters, active-job tracker, location selector, notifications and account settings.
- **Provider dashboard** — online/offline availability toggle, nearby lead feed, job stepper, radius control and today's schedule. The wallet/earnings chip is a static UI prototype (no payments).
- **Super Admin console** — verification (KYC) queue, dispute desk, service zones, payouts/commission and an audit log (**UI prototype, not yet backed by data**; admin role only, `noindex`).
- **Shared EJS partials** — `head`, `navbar`, `account-menu` and `footer` with responsive, accessible markup (skip links, ARIA roles).
- **Progressive Web App** — web manifest, installable prompt (`beforeinstallprompt`) and a **service worker** (`sw.js`) that caches only a static asset allowlist (CSS/JS/vendor/icons), **never HTML**; navigations are network-only with a static `offline.html` fallback, and caches are cleared on logout.
- **Real-time foundation** — a Socket.IO server is attached to the HTTP server (session-authenticated, origin-restricted) and the client library is loaded by the shared footer; live chat delivery and job-status events are not wired up yet.
- **Location UX** — Geolocation API "Use My Location" flow plus a filterable location picker modal.

### Resilience
- **DB-first rendering with a demo-only fallback** — dashboard and job routes query PostgreSQL/PostGIS first. When the database is unreachable they render a `503` error page and log the failure, **unless `DEMO_MODE=true`**, in which case they fall back to shared fixtures in `config/mockData.js`. The explicit `/dashboard/*-mock` and `/jobs/new-mock` routes are only mounted in demo mode.
- **Real demo mode** — `DEMO_MODE=true` also switches sessions to the in-memory store and enables the client-side search simulation, so the app can run with no database at all.

---

## 3. Tech Stack

### Frontend
| Concern | Technology |
| --- | --- |
| Templating engine | **EJS 3.1** (`views/*.ejs`, `views/partials/*.ejs`) |
| UI framework / CSS | **Bootstrap 5.3.3** (vendored under `public/vendor/bootstrap/`) + hand-written CSS |
| Styling / design system | `tokens.css`, `styles.css`, `navbar.css`, `dashboard.css`, `job.css`, `chat.css`, `auth.css`, `admin.css`, `error.css`, `offline.css` |
| Fonts | **Inter**, self-hosted (`public/vendor/inter/`) |
| Client-side JS | Vanilla ES5/ES6 modules (`core.js`, `nav.js`, `location.js`, `search.js`, `carousel.js`, `pwa.js`, `main.js`, `auth.js`, `dashboard.js`, `job.js`, `chat.js`, `admin.js`) |
| Real-time client | Socket.IO client (`/socket.io/socket.io.js`) |
| PWA | `manifest.webmanifest`, `sw.js` service worker (static-asset allowlist), `offline.html`, app icons (192/512/SVG) |
| Browser APIs | Geolocation API, `beforeinstallprompt`, Fetch/XHR, Web Storage |
| Security | `helmet` strict CSP — **no `unsafe-inline`** and no third-party origins (all assets are same-origin) |

### Backend
| Concern | Technology |
| --- | --- |
| Runtime | **Node.js ≥ 22** (ES Modules — `"type": "module"`) |
| Framework | **Express 4.21.2** |
| Security headers | **helmet 8.3.0** — strict CSP (no `unsafe-inline`) |
| Sessions | **express-session 1.19.0** + **connect-pg-simple 10.0.0** (PostgreSQL store; in-memory under `NODE_ENV=test` / `DEMO_MODE`). Expired rows are pruned from `session` automatically every ~15 min (`pruneSessionInterval` default 900 s) |
| CSRF | **csrf-csrf 4.0.3** (double-submit cookie bound to the session id) |
| Rate limiting | **express-rate-limit 8.7.1** (`/login`, `/signup`, `/api/search`, `GET /csrf-token`) |
| Cookie parsing | **cookie-parser 1.4.7** |
| Auth | **Passport 0.7.0** + **passport-local 1.0.0**, **bcrypt 6.0.0** |
| Config | **dotenv 16.6.1** (`import "dotenv/config"`) |
| Real-time | **Socket.IO 4.8.1** — shares the Express session; unauthenticated sockets and disallowed origins are rejected |
| Middleware | `express.urlencoded`, `express.json`, `express.static`, `helmet`, `cookie-parser`, `express-rate-limit`, CSRF, custom `middleware/auth.js` + `middleware/security.js` |

### Database
| Concern | Technology |
| --- | --- |
| Engine | **PostgreSQL** |
| Spatial extension | **PostGIS** (`CREATE EXTENSION IF NOT EXISTS postgis`) — `ST_DWithin`, `<->` (KNN), `ST_MakePoint`, `ST_SetSRID`, generated `geography` columns, GiST indexes |
| Client / driver | **`pg` 8.23.1** (node-postgres connection `Pool`) — *no ORM; hand-written parameterized SQL* |
| Schema | `docs/sql/schema.sql` — `users`, `addresses`, `jobs`, `service_categories`, `provider_services`; generated `location geography(Point,4326)` columns + GiST indexes |
| Session store | `session` table (created by migration `004` / `connect-pg-simple`) |
| Enums | `user_role` (`customer`, `provider`, `admin`), `job_status` (`pending`, `accepted`, `assigned`, `in_progress`, `completed`, `canceled`) |
| Seed data | `docs/sql/seed.sql` |
| Migrations | `docs/sql/migrations/001_standardize_job_status.sql`, `002_job_fields_and_provider_services.sql`, `003_add_geography_columns.sql`, `004_pg_session_table.sql` (all idempotent) |

### APIs & Services
| Concern | Technology / Service |
| --- | --- |
| Geospatial queries | PostGIS spatial functions (server-side) |
| Client geolocation | Browser **Geolocation API** (`js/location.js`) |
| Static assets | **All self-hosted** under `public/` (Bootstrap 5.3.3, Inter) — no CDN requests, so the CSP allows only `'self'` |
| Real-time transport | Socket.IO over the same HTTP server (`/socket.io/`) |
| Data access API | Internal JSON endpoints (`GET /api/search`, `POST /signup`, `POST /login`, `POST /logout`, `GET /csrf-token`, `GET /me`) — no third-party REST APIs are wired in |

---

## 4. Repository Structure

```
hyperlocal_app/
├── server.js                 # Express + Socket.IO entry point; helmet/CSP, PostgreSQL-backed
│                             # sessions, CSRF, rate limiting, route mounting, view locals,
│                             # central error + 404 handlers, HTTP server bootstrap
│
├── config/                   # Configuration & shared fixtures
│   ├── db.js                 # PostgreSQL connection Pool (reads DB_* env vars)
│   ├── passport.js           # Passport Local strategy (email/phone + bcrypt, timing-equalised)
│   └── mockData.js           # Demo fixtures + template helpers (formatNaira, toTemplateUser, selectActiveJob…)
│
├── controllers/              # Request handlers (business logic)
│   ├── authController.js     # POST /signup, POST /logout, GET /me (normalizeRole helper)
│   ├── jobController.js      # POST /jobs/new — validates & persists jobs
│   ├── searchController.js   # GET /api/search — PostGIS provider search (+ parseSearchParams)
│   └── spatialController.js  # getNearbyJobs() — PostGIS nearby pending jobs
│
├── middleware/
│   ├── auth.js               # requireAuth / requireRole / requireAdmin / attachUser (RBAC)
│   └── security.js           # CSRF (double-submit) + express-rate-limit limiters
│
├── routes/                   # Express routers
│   ├── authRoutes.js         # /signup, /login, /logout (POST), /me
│   ├── viewRoutes.js         # DB-backed dashboards + job wizard (DEMO_MODE fallback)
│   └── apiRoutes.js          # /api JSON endpoints (rate-limited)
│
├── views/                    # EJS templates (server-rendered)
│   ├── partials/
│   │   ├── head.ejs          # <head>, meta (CSRF + demo mode), vendored fonts/stylesheets
│   │   ├── navbar.ejs        # Dashboard header (location pill, online switch, profile menu + logout form)
│   │   ├── account-menu.ejs  # Public navbar account dropdown / CTA buttons
│   │   └── footer.ejs        # Shared footer + page script includes
│   ├── index.ejs             # Public landing page
│   ├── login.ejs             # Sign-in page
│   ├── signup.ejs            # Registration page (customer vs provider)
│   ├── customer-dashboard.ejs
│   ├── provider-dashboard.ejs
│   ├── new-job.ejs           # 3-step job posting wizard
│   ├── messages.ejs          # In-app chat
│   ├── admin.ejs             # Super Admin operations console
│   └── error.ejs             # Error page
│
├── public/                   # Static assets served by express.static
│   ├── css/                  # tokens, styles, navbar, dashboard, job, chat, auth, admin, error, offline
│   ├── js/                   # core, nav, location, search, carousel, pwa, main,
│   │                         # auth, dashboard, job, chat, admin
│   ├── vendor/               # Self-hosted Bootstrap 5.3.3 + Inter (no CDN)
│   ├── assets/icons/         # favicon.svg, icon-192.png, icon-512.png
│   ├── manifest.webmanifest  # PWA manifest
│   ├── offline.html          # Static offline fallback for navigations
│   └── sw.js                 # Service worker — static-asset allowlist only
│
├── tests/                    # node:test suite (no third-party test tooling)
│   ├── support.mjs           # Boot app on an ephemeral port + cookie-jar fetch client
│   ├── role.test.js          # Role whitelist
│   ├── csrf.test.js          # CSRF rejection
│   ├── csrf-token.test.js    # GET /csrf-token rate limiting
│   ├── logout.test.js        # POST-only logout
│   ├── ratelimit.test.js     # Rate limiting
│   ├── secret.test.js        # SESSION_SECRET boot guard (child process)
│   └── search.test.js        # Search validation + pagination
│
├── docs/                     # Internal notes + database layer
│   ├── intell.md             # Phase 0 audit — records past security weaknesses (keep this repo private)
│   ├── intel2.md             # Phase 1 hardening report — records past security weaknesses (keep private)
│   └── sql/
│       ├── schema.sql        # Tables, enums, indexes, generated geography columns (PostGIS)
│       ├── seed.sql          # Categories, demo users, addresses, sample jobs
│       └── migrations/
│           ├── 001_standardize_job_status.sql           # cancelled → canceled (idempotent)
│           ├── 002_job_fields_and_provider_services.sql # jobs.photos/notes + provider_services bridge
│           ├── 003_add_geography_columns.sql            # generated geography(Point,4326) + GiST indexes
│           └── 004_pg_session_table.sql                 # connect-pg-simple session table
│
├── review/                   # Static design prototypes (customer/provider dashboards, job post)
├── .env                      # Local environment variables (git-ignored)
├── .gitignore
├── package.json              # Scripts, engines, dependencies
├── package-lock.json
└── README.md
```

> ⚠️ `docs/intell.md` and `docs/intel2.md` are internal audit notes. They describe **past security weaknesses** in this codebase, so **keep this repository private** (it is `UNLICENSED` / proprietary) and do not publish or fork them publicly.

---

## 5. Prerequisites & Environment Variables

### System requirements
| Requirement | Version / Notes |
| --- | --- |
| **Node.js** | `>= 22` (declared in `package.json` `engines`) |
| **npm** | Ships with Node.js |
| **PostgreSQL** | A running instance (local or hosted) |
| **PostGIS** | Installed and enabled — required for search and nearby-job matching |
| **OS** | Cross-platform (developed on Windows; runs on macOS/Linux) |

Enable PostGIS on your database (the schema also attempts this):

```bash
psql -d localpros -c "CREATE EXTENSION IF NOT EXISTS postgis;"
```

### Environment variables
Create a `.env` file in the project root (`hyperlocal_app/.env`). The app loads it via `import "dotenv/config"` and reads the keys below.

```dotenv
# ---- Server ----
PORT=5000                                   # HTTP port (defaults to 5000)
NODE_ENV=development                        # "production" enables secure (HTTPS-only) cookies + HTTPS upgrades
TRUST_PROXY=                                # set to 1 (or a CIDR/subnet) when behind a reverse proxy, so req.ip/X-Forwarded-* are honoured
DEMO_MODE=                                  # "true" runs without a database (mock fixtures + in-memory sessions). Never enable in production.
ALLOWED_ORIGINS=                            # optional comma-separated allowlist for Socket.IO / browser origins

# ---- PostgreSQL / PostGIS ----
DB_HOST=localhost                           # DB host
DB_PORT=5432                                # DB port (PostgreSQL default)
DB_NAME=localpros                           # database name
DB_USER=postgres                            # database user
DB_PASSWORD=your_db_password                # database password

# ---- Sessions / security ----
SESSION_SECRET=replace_with_a_long_random_string   # REQUIRED, >= 32 chars — the server exits if missing/short
AUTH_RATE_LIMIT_MAX=10                      # optional; login/signup requests per 15 min per IP (default 10)
SEARCH_RATE_LIMIT_MAX=30                    # optional; /api/search requests per minute per IP (default 30)
CSRF_RATE_LIMIT_MAX=30                      # optional; GET /csrf-token requests per minute per IP (default 30)
```

> ℹ️ The app uses **discrete `DB_*` variables** (see `config/db.js`) — it does **not** read a `DATABASE_URL`. `SESSION_SECRET` is **required** (≥32 characters) — the process fails fast at boot if it is missing or too short, and there is no fallback. Set `NODE_ENV=production` **only** behind HTTPS, otherwise `secure` cookies will not be sent. When behind a proxy, set `TRUST_PROXY=1` so `express-rate-limit` and secure cookies see the real client IP/protocol.

> 📶 **Rate limiting behind shared IPs.** The limiters key on the client IP address, and many mobile / carrier-grade-NAT networks (and some corporate/office networks) put **thousands of users behind a single public IP**. For those users the limits apply to *everyone behind that IP collectively*, so a busy network can hit `429`s even though no single person abused anything. Tune the thresholds per deployment:
> - `AUTH_RATE_LIMIT_MAX` — login/signup requests per 15 min per IP (default 10)
> - `SEARCH_RATE_LIMIT_MAX` — `/api/search` requests per minute per IP (default 30)
> - `CSRF_RATE_LIMIT_MAX` — `GET /csrf-token` requests per minute per IP (default 30)
>
> Set `TRUST_PROXY` correctly so the limiter sees the real client IP (not the proxy's) when the app runs behind a load balancer or reverse proxy.

Optional `.env.example` for teams (not committed by default — `.env` is git-ignored):

```dotenv
PORT=5000
NODE_ENV=development
TRUST_PROXY=
DEMO_MODE=
DB_HOST=localhost
DB_PORT=5432
DB_NAME=localpros
DB_USER=postgres
DB_PASSWORD=your_db_password
SESSION_SECRET=replace_with_a_long_random_string
AUTH_RATE_LIMIT_MAX=10
SEARCH_RATE_LIMIT_MAX=30
CSRF_RATE_LIMIT_MAX=30
```

---

## 6. Local Setup & Installation Guide

### 1. Clone the repository
```bash
git clone https://github.com/<your-org>/localpros.git
cd localpros/hyperlocal_app
```

### 2. Install dependencies
```bash
npm install
```

### 3. Set up & seed the database
Create the database, then apply the schema, migrations and seed data (in order):

```bash
# Create the database (adjust the name to match DB_NAME in .env)
createdb localpros

# Enable PostGIS (if the schema's CREATE EXTENSION is not permitted by your role)
psql -d localpros -c "CREATE EXTENSION IF NOT EXISTS postgis;"

# Apply the schema (tables, enums, generated geography columns, PostGIS indexes) and seed data
psql -d localpros -f docs/sql/schema.sql
psql -d localpros -f docs/sql/seed.sql

# Apply the incremental migrations (in numeric order; all idempotent)
psql -d localpros -f docs/sql/migrations/001_standardize_job_status.sql
psql -d localpros -f docs/sql/migrations/002_job_fields_and_provider_services.sql
psql -d localpros -f docs/sql/migrations/003_add_geography_columns.sql
psql -d localpros -f docs/sql/migrations/004_pg_session_table.sql
```

> 🧭 `003_add_geography_columns.sql` adds the stored generated `geography(Point,4326)`
> `location` columns + GiST indexes used by `/api/search` and the provider lead feed.
> Until it is applied, those endpoints return `503` (`column u.location does not exist`).
> `schema.sql` already defines the columns for brand-new databases, so `003` is a
> no-op there.
>
> ⚠️ **Migration `003` rewrites `users`, `addresses` and `jobs`** to compute the
> generated columns, which **takes write-blocking locks** — reads and writes to those
> tables are blocked while it runs (a full table rewrite, not an in-place metadata
> change). Before running it on any non-trivial dataset:
> 1. **Take a backup** — e.g. `pg_dump -Fc -d localpros -f localpros-pre003.dump`.
> 2. **Schedule a maintenance window** and expect the app to return errors (or be
>    offline) for the duration.
>
> On a large database the rewrite can take minutes to hours depending on row count
> and disk speed.

### 4. Configure the environment
```bash
# Create .env manually (see section 5), or copy your team's .env.example if you keep one
```

### 5. Start the application
```bash
# Development — auto-restarts on file changes (Node's built-in watcher)
npm run dev

# Production / plain run
npm start
```

The server boots at **http://localhost:5000** (or your configured `PORT`).

> ✅ `SESSION_SECRET` must be set (≥32 characters) before the server will start.

### 6. Run the tests
```bash
npm test        # node --test — role whitelist, CSRF, rate limiting (incl. /csrf-token), search, logout, SESSION_SECRET guard
```

The suite boots the app on an ephemeral port with an in-memory session store, so it
needs **no database**.

### 7. Creating an admin account
There is **no admin signup path** — the app never creates admins on its own. Register a
normal account at `/signup`, then promote that row directly in the database:

```sql
UPDATE users SET role = 'admin' WHERE email = 'ops@example.com';
```

> ⚠️ Run this **yourself, as a trusted operator, directly against the database**
> (e.g. via `psql`). Role assignment is **never exposed through the app**: `/signup`
> and `/login` only ever produce `customer` or `provider` accounts — `normalizeRole()`
> whitelists exactly those two, so a crafted signup body cannot self-promote.

### Useful entry points after boot
| URL | Purpose |
| --- | --- |
| `http://localhost:5000/` | Public landing page |
| `http://localhost:5000/signup` | Create a customer or provider account |
| `http://localhost:5000/login` | Sign in |
| `http://localhost:5000/customer/dashboard` | Customer dashboard (after login) |
| `http://localhost:5000/provider/dashboard` | Provider dashboard (after login) |
| `http://localhost:5000/jobs/new` | Post a job |
| `http://localhost:5000/api/search?category=Plumbing&lat=9.0623&lng=7.4837&radius=5&page=1&limit=10` | Geospatial provider search (paginated) |

> 🧪 **Demo mode without a database:** start with `DEMO_MODE=true`. Mock fixtures render when the DB is unreachable, sessions use the in-memory store, and the explicit fixture routes `/dashboard/customer-mock`, `/dashboard/provider-mock` and `/jobs/new-mock` are available. **In normal operation those routes are not mounted and a DB failure renders a `503` error page** (never mock data).
>
> 🔑 Seeded demo accounts (`docs/sql/seed.sql`) have **no password hashes**. Sign up through `/signup` to create a login-capable account, or set a `password_hash` manually.

---

## 7. API / Routing Overview

### Authentication & account
| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/signup` | Public | Create a customer/provider account (bcrypt hash, then log in). JSON: `201`, `400` (validation **or** duplicate — generic), `403` (bad CSRF), `500` |
| `POST` | `/login` | Public | Passport Local login (`identity` = email/phone + `password`); returns JSON `{ user, redirect }` or `401` |
| `POST` | `/logout` | Auth | CSRF-protected logout — destroys session, clears cookies, returns `{ message }` (JSON) or redirects to `/?signedout=1` (browser form), with `Clear-Site-Data` |
| `GET` | `/me` | Auth | Return the current session user, or `401` |
| `GET` | `/csrf-token` | Public (rate-limited) | Return `{ csrfToken }` for clients that need a token without rendering a page |

> 🔒 **CSRF:** every unsafe request (POST/PUT/PATCH/DELETE) must include the token, either as the `x-csrf-token` header (fetch/JSON) or a `_csrf` form field. Missing/forged tokens get `403`. There is **no `GET /logout`**.

### Pages (server-rendered views)
| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/` | Public | Landing page (hero search, categories, testimonials) |
| `GET` | `/login` | Public | Sign-in page (redirects logged-in users to their dashboard) |
| `GET` | `/signup` | Public | Registration page (redirects logged-in users to their dashboard) |
| `GET` | `/customer/dashboard` | Customer | DB-backed bookings + active-job tracker (falls back to mock only in DEMO_MODE; otherwise `503`) |
| `GET` | `/provider/dashboard` | Provider | DB-backed profile, PostGIS nearby leads + today's schedule |
| `GET` | `/jobs/new` | Auth | Job posting wizard (active categories + saved addresses) |
| `GET` | `/messages` | Auth | In-app chat UI (`/messages/:bookingId` resolved client-side) — **client-side prototype; messages are not yet relayed or persisted** |
| `GET` | `/admin` | Admin | Super Admin operations console (verification, disputes, zones, payouts) — **UI prototype only, not yet backed by data** |

### Jobs
| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/jobs/new` | Auth | Validate + persist a job (category, title, address/GPS, schedule, budget, photos); JSON or HTML redirect |

### JSON API
| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/search` | Public (rate-limited) | PostGIS provider search — query: `category`, `lat`, `lng`, `radius` (1–50 km), `page`, `limit` (max 20). Returns `{ query, matched, total, page, limit, hasMore, providers[] }`; `503` when the search service is unavailable |

`providers[]` items: `{ id, name, rating, verified, service_radius_km, distance_km }` (`distance_km` is `null` when no coordinates were supplied). Results are ordered by distance (`<->`) when coordinates are present, otherwise by verified → rating → id; ties are broken by id for stable pagination.

### Demo / mock routes (mounted **only** when `DEMO_MODE=true`)
| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/dashboard/customer-mock` | Customer dashboard rendered from static fixtures |
| `GET` | `/dashboard/provider-mock` | Provider dashboard rendered from static fixtures |
| `GET` | `/jobs/new-mock` | Job wizard with fixture categories/addresses |

> In normal operation these routes are **not** registered (they return `404`).

### Legacy redirects (preserve old static links)
| `GET` | Redirects to |
| --- | --- |
| `/index.html` | `/` |
| `/customer-dashboard.html` | `/customer/dashboard` |
| `/provider-dashboard.html` | `/provider/dashboard` |
| `/job-post.html` | `/jobs/new` |
| `/login.html` | `/login` |
| `/signup.html` | `/signup` |
| `/messages.html` | `/messages` |
| `/admin.html` | `/admin` |

### Real-time & errors
| Transport / Handler | Description |
| --- | --- |
| `Socket.IO` at `/socket.io/` | Connection lifecycle (chat / job status foundation); shares the Express session and **rejects unauthenticated connections and disallowed origins**; client loaded via `/socket.io/socket.io.js` |
| `GET /offline.html` | Static offline fallback served by the service worker for failed navigations |
| Error handler | Central handler: JSON (`{ error }`) for `/api`, auth and XHR clients, `error.ejs` otherwise; CSRF failures return `403`, unavailable views return `503` |
| `404` fallback | `express` catch-all → `404 — Page not found` |

---

## 8. Deployment

LocalPros is a **server-rendered app with no build step** — deploy the repository as-is and start it with `npm start`.

### Build & run
```bash
npm ci                 # deterministic install from package-lock.json
npm test               # optional gate: node --test (no DB needed)
npm start              # node server.js  (production process manager: pm2, systemd, etc.)
# NODE_ENV=production is read by server.js, not a build script — set it in the host env
```

There is **no `build` script**; EJS renders on the server and `public/` is served statically.

### Platform notes
1. **Hosting** — works on any Node host (Render, Railway, Fly.io, Heroku, or a VPS) running **Node ≥ 22**. Bind to the platform's `PORT` via the `PORT` env var.
2. **Database** — provision a managed PostgreSQL instance **with the PostGIS extension enabled**. Run `docs/sql/schema.sql`, then `docs/sql/seed.sql` (optional), then the files in `docs/sql/migrations/` in numeric order (`001`→`004`).
3. **Environment** — set `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `SESSION_SECRET` (≥32 chars, required), `PORT` and `NODE_ENV=production` in the host's environment (never commit `.env`). Set `TRUST_PROXY=1` if behind a proxy/load balancer.
4. **HTTPS** — production cookies are `secure` (`server.js`), so terminate TLS at the platform or a reverse proxy (Nginx/Caddy) and forward traffic to the Node server.
5. **WebSockets** — the app attaches **Socket.IO** to the same HTTP server; ensure the proxy/load balancer allows WebSocket upgrades on `/socket.io/`. If the public origin differs from the app origin, set `ALLOWED_ORIGINS` (comma-separated).
6. **Sessions** — sessions are stored in **PostgreSQL** via `connect-pg-simple` (table `session`, created by migration `004`), so they survive restarts and work across instances. Under `DEMO_MODE`/`NODE_ENV=test` an in-memory store is used instead.
7. **Static assets & PWA** — `public/` is served by Express. For CDN-fronted deployments, cache immutable assets aggressively but keep `sw.js` revalidated so service-worker updates roll out. The service worker caches **only** the static allowlist — never HTML.
8. **Migrations** — they are idempotent (`IF NOT EXISTS` / guarded `DO` blocks), so they can be re-run safely during deploys. `003` **rewrites `users`/`addresses`/`jobs` once** to compute the generated geography columns and **takes locks that block reads and writes while it runs** — take a `pg_dump` backup first and run it in a maintenance window.
9. **Health check / port** — the server logs `LocalPros running at http://localhost:<PORT>` on boot; use `GET /` as a basic liveness probe.
10. **Security headers** — `helmet` sets a strict CSP; keep all assets same-origin (no CDN) or update the CSP before adding third-party origins.

---

## License

`UNLICENSED` — this is a private project (see `package.json`). All rights reserved.

---

<div align="center"><em>LocalPros — Built for neighborhoods, not billboards.</em></div>
