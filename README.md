<!-- Banner -->
<div align="center">

# 🏘️ LocalPros — Hyperlocal On-Demand Services Marketplace

**Find, book, and pay vetted local pros — plumbers, electricians, cleaners, technicians — within minutes of home.**

[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D18-339933?logo=node.js&logoColor=white)](https://nodejs.org)
[![Express](https://img.shields.io/badge/Express-4.21-000000?logo=express&logoColor=white)](https://expressjs.com)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-PostGIS-4169E1?logo=postgresql&logoColor=white)](https://postgis.net)
[![EJS](https://img.shields.io/badge/EJS-3.1-B4CA65)](https://ejs.co)
[![Socket.IO](https://img.shields.io/badge/Socket.IO-4.8-010101?logo=socket.io&logoColor=white)](https://socket.io)
[![License: UNLICENSED](https://img.shields.io/badge/License-UNLICENSED-lightgrey)](#license)

</div>

---

LocalPros is a full-stack, server-rendered **hyperlocal services marketplace** built on Node.js, Express, EJS, PostgreSQL/PostGIS and Socket.IO. It connects **customers** who need home services with **verified nearby providers**, and gives operations teams a **Super Admin** console for KYC verification, disputes, service zones and payouts.

**Target users**

- **Customers** — homeowners and renters who want a trusted, nearby, priced-upfront tradesperson.
- **Providers** — plumbers, electricians, cleaners, carpenters and other specialists who want local job leads, a schedule and earnings.
- **Admins / Ops** — teams handling provider verification, dispute resolution, zone configuration and commission payouts.

**Key use cases**

- Post a job in a 3-step wizard (service → location → schedule/budget) and track it to completion.
- Discover **providers near you** with a PostGIS-backed hero search (category + coordinates + radius).
- Providers see a **distance-filtered lead feed** and their **daily schedule**, using their live service radius.
- Real-time **in-app chat** between customer and provider, plus rich dashboards and a PWA-installable mobile experience.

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
- **Hardened sessions** — `httpOnly`, `sameSite=lax` cookies, `secure` in production, 7-day expiry.
- **Signup validation** — name, RFC-ish email regex and a minimum 8-character password; duplicate emails return `409`.

### Geospatial Search & Matching
- **PostGIS-powered hero search** (`GET /api/search?category=&lat=&lng=&radius=`) using `ST_DWithin` (geography, meters) for radius filtering and `ST_DistanceSphere` for great-circle distance ordering.
- **Nearby-job matching** (`getNearbyJobs`) for provider lead feeds — pending jobs within the provider's service radius, sorted by distance.
- **GiST spatial indexes** on user, address and job coordinates.
- **Graceful degradation** — unknown categories return `matched: false`, and search failures return `503` so the client can fall back to a local simulation.

### Role-Based Dashboards & UX
- **Customer dashboard** — bookings, filters, active-job tracker, location selector, notifications and account settings.
- **Provider dashboard** — online/offline availability toggle, wallet/earnings chip, nearby lead feed, job stepper, radius control and today's schedule.
- **Super Admin console** — verification (KYC) queue, dispute desk, service zones, payouts/commission and an audit log (admin role only, `noindex`).
- **Shared EJS partials** — `head`, `navbar`, `account-menu` and `footer` with responsive, accessible markup (skip links, ARIA roles).
- **Progressive Web App** — web manifest, installable prompt (`beforeinstallprompt`) and a **network-first service worker** (`sw.js`) with an offline shell.
- **Real-time layer** — Socket.IO server attached to the HTTP server and a Socket.IO client on every page.
- **Location UX** — Geolocation API "Use My Location" flow plus a filterable location picker modal.

### Resilience
- **DB-first, mock-fallback rendering** — dashboard and job routes query PostgreSQL/PostGIS first and transparently fall back to shared fixtures in `config/mockData.js`, so pages never render broken.

---

## 3. Tech Stack

### Frontend
| Concern | Technology |
| --- | --- |
| Templating engine | **EJS 3.1** (`views/*.ejs`, `views/partials/*.ejs`) |
| UI framework / CSS | **Bootstrap 5.3.3** (CDN) + hand-written CSS |
| Styling / design system | `tokens.css`, `styles.css`, `navbar.css`, `dashboard.css`, `job.css`, `chat.css`, `auth.css`, `admin.css` |
| Fonts | **Inter** via Google Fonts |
| Client-side JS | Vanilla ES5/ES6 modules (`core.js`, `nav.js`, `location.js`, `search.js`, `carousel.js`, `pwa.js`, `main.js`, `auth.js`, `dashboard.js`, `job.js`, `chat.js`, `admin.js`) |
| Real-time client | Socket.IO client (`/socket.io/socket.io.js`) |
| PWA | `manifest.webmanifest`, `sw.js` service worker, app icons (192/512/SVG) |
| Browser APIs | Geolocation API, `beforeinstallprompt`, Fetch/XHR, Web Storage |

### Backend
| Concern | Technology |
| --- | --- |
| Runtime | **Node.js ≥ 18** (ES Modules — `"type": "module"`) |
| Framework | **Express 4.21.2** |
| Sessions | **express-session 1.19.0** (in-memory store by default) |
| Auth | **Passport 0.7.0** + **passport-local 1.0.0**, **bcrypt 6.0.0** |
| Config | **dotenv 16.6.1** (`import "dotenv/config"`) |
| Real-time | **Socket.IO 4.8.1** (attached to an `http` server) |
| Declared dependency (reserved) | **jsonwebtoken 9.0.3** — present in `package.json`; the app currently uses session cookies, not JWTs |
| Middleware | `express.urlencoded`, `express.json`, `express.static`, custom `middleware/auth.js` |

### Database
| Concern | Technology |
| --- | --- |
| Engine | **PostgreSQL** |
| Spatial extension | **PostGIS** (`CREATE EXTENSION IF NOT EXISTS postgis`) — `ST_DWithin`, `ST_DistanceSphere`, `ST_MakePoint`, GiST indexes |
| Client / driver | **`pg` 8.23.1** (node-postgres connection `Pool`) — *no ORM; hand-written parameterized SQL* |
| Schema | `docs/sql/schema.sql` — `users`, `addresses`, `jobs`, `service_categories`, `provider_services` |
| Enums | `user_role` (`customer`, `provider`, `admin`), `job_status` (`pending`, `accepted`, `assigned`, `in_progress`, `completed`, `canceled`) |
| Seed data | `docs/sql/seed.sql` |
| Migrations | `docs/sql/migrations/001_standardize_job_status.sql`, `002_job_fields_and_provider_services.sql` |

### APIs & Services
| Concern | Technology / Service |
| --- | --- |
| Geospatial queries | PostGIS spatial functions (server-side) |
| Client geolocation | Browser **Geolocation API** (`js/location.js`) |
| CDN assets | **jsDelivr** (Bootstrap CSS/JS), **Google Fonts** (Inter) |
| Real-time transport | Socket.IO over the same HTTP server (`/socket.io/`) |
| Data access API | Internal JSON endpoints (`GET /api/search`, `POST /signup`, `POST /login`, `GET /me`) — no third-party REST APIs are wired in |

---

## 4. Repository Structure

```
hyperlocal_app/
├── server.js                 # Express + Socket.IO entry point; mounts routes, session,
│                             # view locals, 404 handler and starts the HTTP server
│
├── config/                   # Configuration & shared fixtures
│   ├── db.js                 # PostgreSQL connection Pool (reads DB_* env vars)
│   ├── passport.js           # Passport Local strategy (email/phone + bcrypt) + session (de)serialisation
│   └── mockData.js           # Demo fixtures + template helpers (formatNaira, toTemplateUser, selectActiveJob…)
│
├── controllers/              # Request handlers (business logic)
│   ├── authController.js     # POST /signup, POST/GET /logout, GET /me
│   ├── jobController.js      # POST /jobs/new — validates & persists jobs
│   ├── searchController.js   # GET /api/search — PostGIS provider search
│   └── spatialController.js  # getNearbyJobs() — PostGIS nearby pending jobs
│
├── middleware/
│   └── auth.js               # requireAuth / requireRole / requireAdmin / attachUser (RBAC)
│
├── routes/                   # Express routers
│   ├── authRoutes.js         # /signup, /login, /logout, /me
│   ├── viewRoutes.js         # DB-backed dashboards + job wizard (mock fallback)
│   └── apiRoutes.js          # /api JSON endpoints
│
├── views/                    # EJS templates (server-rendered)
│   ├── partials/
│   │   ├── head.ejs          # <head>, meta, fonts, stylesheets
│   │   ├── navbar.ejs        # Dashboard header (location pill, online switch, profile menu)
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
│   ├── css/                  # tokens, styles, navbar, dashboard, job, chat, auth, admin
│   ├── js/                   # core, nav, location, search, carousel, pwa, main,
│   │                         # auth, dashboard, job, chat, admin
│   ├── assets/icons/         # favicon.svg, icon-192.png, icon-512.png
│   ├── manifest.webmanifest  # PWA manifest
│   └── sw.js                 # Network-first service worker (versioned cache)
│
├── docs/sql/                 # Database layer
│   ├── schema.sql            # Tables, enums, indexes (PostGIS)
│   ├── seed.sql              # Categories, demo users, addresses, sample jobs
│   └── migrations/
│       ├── 001_standardize_job_status.sql          # cancelled → canceled (idempotent)
│       └── 002_job_fields_and_provider_services.sql # jobs.photos/notes + provider_services bridge
│
├── review/                   # Static design prototypes (customer/provider dashboards, job post)
├── .env                      # Local environment variables (git-ignored)
├── .gitignore
├── package.json              # Scripts, engines, dependencies
├── package-lock.json
└── README.md
```

---

## 5. Prerequisites & Environment Variables

### System requirements
| Requirement | Version / Notes |
| --- | --- |
| **Node.js** | `>= 18` (declared in `package.json` `engines`) |
| **npm** | Ships with Node.js |
| **PostgreSQL** | A running instance (local or hosted) |
| **PostGIS** | Installed and enabled — required for search and nearby-job matching |
| **OS** | Cross-platform (developed on Windows; runs on macOS/Linux) |

Enable PostGIS on your database (the schema also attempts this):

```bash
psql -d chideHyperlocal -c "CREATE EXTENSION IF NOT EXISTS postgis;"
```

### Environment variables
Create a `.env` file in the project root (`hyperlocal_app/.env`). The app loads it via `import "dotenv/config"` and reads the keys below.

```dotenv
# ---- Server ----
PORT=5000                                   # HTTP port (defaults to 5000)
NODE_ENV=development                        # set to "production" to enable secure (HTTPS-only) cookies

# ---- PostgreSQL / PostGIS ----
DB_HOST=localhost                           # DB host
DB_PORT=5432                                # DB port (PostgreSQL default)
DB_NAME=localpros                           # database name
DB_USER=postgres                            # database user
DB_PASSWORD=your_db_password                # database password

# ---- Sessions ----
SESSION_SECRET=replace_with_a_long_random_string
```

> ℹ️ The app uses **discrete `DB_*` variables** (see `config/db.js`) — it does **not** read a `DATABASE_URL`. `SESSION_SECRET` is required for signing session cookies. Set `NODE_ENV=production` **only** behind HTTPS, otherwise `secure` cookies will not be sent.

Optional `.env.example` for teams (not committed by default — `.env` is git-ignored):

```dotenv
PORT=5000
NODE_ENV=development
DB_HOST=localhost
DB_PORT=5432
DB_NAME=localpros
DB_USER=postgres
DB_PASSWORD=your_db_password
SESSION_SECRET=replace_with_a_long_random_string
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

# Apply the schema (tables, enums, PostGIS indexes) and seed data
psql -d localpros -f docs/sql/schema.sql
psql -d localpros -f docs/sql/seed.sql

# Apply the incremental migrations
psql -d localpros -f docs/sql/migrations/001_standardize_job_status.sql
psql -d localpros -f docs/sql/migrations/002_job_fields_and_provider_services.sql
```

### 4. Configure the environment
```bash
# Create and edit .env (see section 5)
cp .env.example .env   # or create .env manually
```

### 5. Start the application
```bash
# Development — auto-restarts on file changes (Node's built-in watcher)
npm run dev

# Production / plain run
npm start
```

The server boots at **http://localhost:5000** (or your configured `PORT`).

### Useful entry points after boot
| URL | Purpose |
| --- | --- |
| `http://localhost:5000/` | Public landing page |
| `http://localhost:5000/signup` | Create a customer or provider account |
| `http://localhost:5000/login` | Sign in |
| `http://localhost:5000/customer/dashboard` | Customer dashboard (after login) |
| `http://localhost:5000/provider/dashboard` | Provider dashboard (after login) |
| `http://localhost:5000/jobs/new` | Post a job |
| `http://localhost:5000/api/search?category=Plumbing&lat=9.0623&lng=7.4837&radius=5` | Geospatial provider search |

> 🧪 **Demo mode without a database:** the mock fallbacks render automatically when the DB is unreachable, and explicit fixtures are always available at `/dashboard/customer-mock`, `/dashboard/provider-mock` and `/jobs/new-mock`.
>
> 🔑 Seeded demo accounts (`docs/sql/seed.sql`) have **no password hashes**. Sign up through `/signup` to create a login-capable account, or set a `password_hash` manually.

---

## 7. API / Routing Overview

### Authentication & account
| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/signup` | Public | Create a customer/provider account (bcrypt hash, then log in). JSON: `201`, `400`, `409`, `500` |
| `POST` | `/login` | Public | Passport Local login (`identity` = email/phone + `password`); returns JSON `{ user, redirect }` or `401` |
| `POST` | `/logout` | Auth | Destroy session, clear cookie, return JSON `{ message }` |
| `GET` | `/logout` | Auth | Browser-friendly logout → redirect to `/` |
| `GET` | `/me` | Auth | Return the current session user, or `401` |

### Pages (server-rendered views)
| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/` | Public | Landing page (hero search, categories, testimonials) |
| `GET` | `/login` | Public | Sign-in page (redirects logged-in users to their dashboard) |
| `GET` | `/signup` | Public | Registration page (redirects logged-in users to their dashboard) |
| `GET` | `/customer/dashboard` | Customer | DB-backed bookings + active-job tracker (mock fallback) |
| `GET` | `/provider/dashboard` | Provider | DB-backed profile, PostGIS nearby leads + today's schedule |
| `GET` | `/jobs/new` | Auth | Job posting wizard (active categories + saved addresses) |
| `GET` | `/messages` | Auth | In-app chat (`/messages/:bookingId` resolved client-side) |
| `GET` | `/admin` | Admin | Super Admin operations console (verification, disputes, zones, payouts) |

### Jobs
| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/jobs/new` | Auth | Validate + persist a job (category, title, address/GPS, schedule, budget, photos); JSON or HTML redirect |

### JSON API
| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/search` | Public | PostGIS provider search — query: `category`, `lat`, `lng`, `radius`. Returns `{ query, matched, total, providers[] }`; `503` when the search service is unavailable |

### Demo / mock routes
| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/dashboard/customer-mock` | Customer dashboard rendered from static fixtures |
| `GET` | `/dashboard/provider-mock` | Provider dashboard rendered from static fixtures |
| `GET` | `/jobs/new-mock` | Job wizard with fixture categories/addresses |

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
| `Socket.IO` at `/socket.io/` | Connection lifecycle (chat / job status foundation); client loaded via `/socket.io/socket.io.js` |
| `404` fallback | `express` catch-all → `404 — Page not found` |

---

## 8. Deployment

LocalPros is a **server-rendered app with no build step** — deploy the repository as-is and start it with `npm start`.

### Build & run
```bash
npm ci                 # deterministic install from package-lock.json
npm start              # node server.js  (production process manager: pm2, systemd, etc.)
# NODE_ENV=production is read by server.js, not a build script — set it in the host env
```

There is **no `build` script**; EJS renders on the server and `public/` is served statically.

### Platform notes
1. **Hosting** — works on any Node host (Render, Railway, Fly.io, Heroku, or a VPS). Bind to the platform's `PORT` via the `PORT` env var.
2. **Database** — provision a managed PostgreSQL instance **with the PostGIS extension enabled**. Run `docs/sql/schema.sql`, then `docs/sql/seed.sql` (optional), then the files in `docs/sql/migrations/` in numeric order.
3. **Environment** — set `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `SESSION_SECRET`, `PORT` and `NODE_ENV=production` in the host's environment (never commit `.env`).
4. **HTTPS** — production cookies are `secure` (`server.js`), so terminate TLS at the platform or a reverse proxy (Nginx/Caddy) and forward traffic to the Node server.
5. **WebSockets** — the app attaches **Socket.IO** to the same HTTP server; ensure the proxy/load balancer allows WebSocket upgrades on `/socket.io/`.
6. **Sessions** — the default `express-session` store is **in-memory**, which is unsuitable for multi-instance/autoscaled deployments. For production, plug in a persistent session store (e.g. `connect-pg-simple`) and ensure sticky sessions or shared state.
7. **Static assets & PWA** — `public/` is served by Express. For CDN-fronted deployments, cache immutable assets aggressively but keep `sw.js` revalidated so service-worker updates roll out.
8. **Migrations** — they are idempotent (`IF NOT EXISTS` / guarded `DO` blocks), so they can be re-run safely during deploys.
9. **Health check / port** — the server logs `LocalPros running at http://localhost:<PORT>` on boot; use `GET /` as a basic liveness probe.

---

## License

`UNLICENSED` — this is a private project (see `package.json`). All rights reserved.

---

<div align="center"><em>LocalPros — Built for neighborhoods, not billboards.</em></div>
