# Deploying LocalPros to Render

This app is an Express + EJS service with PostgreSQL/PostGIS, Passport sessions,
Socket.IO, and WebRTC signaling. Host it as a **Web Service**, not a Static Site.

## 1. Prepare the repository

Commit and push the `hyperlocal_app` folder as the repository root:

```bash
cd "C:\Users\p\OneDrive\Desktop\Cheku&Chidi webapp\hyperlocal_app"
git init
git add .
git commit -m "Prepare LocalPros for Render"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/YOUR_REPO.git
git push -u origin main
```

`.env` is gitignored. Never commit it. `render.yaml` and `.env.example` are
committed.

Existing secrets in the local `.env` should be rotated before going live.

## 2. Deploy with the Blueprint

1. Go to Render Dashboard → **New +** → **Blueprint**.
2. Connect the GitHub repository.
3. Render reads `render.yaml` and creates:
   - web service `localpros`
   - Postgres database `localpros-db`
4. Fill the values Render prompts for:

| Variable | Value |
|---|---|
| `APP_BASE_URL` | `https://localpros.onrender.com` or your custom domain |
| `SESSION_SECRET` | random string, at least 32 characters |
| `SMTP_HOST` | your SMTP host |
| `SMTP_USER` | your SMTP username |
| `SMTP_PASSWORD` | your SMTP password |
| `MAIL_FROM` | e.g. `LocalPros <no-reply@yourdomain.com>` |
| `GOOGLE_CLIENT_ID` | Google OAuth client ID |
| `GOOGLE_CLIENT_SECRET` | Google OAuth client secret |
| `GOOGLE_CALLBACK_URL` | `https://localpros.onrender.com/auth/google/callback` |
| `TURN_URL` | optional TURN server URL |
| `TURN_USERNAME` | optional TURN username |
| `TURN_CREDENTIAL` | optional TURN credential |

Leave `TURN_*` blank if you only need STUN.

## 3. Database bootstrap

The start command is:

```bash
npm run db:bootstrap && npm run migrate:up && npm run seed:categories && npm start
```

`db:bootstrap` applies `docs/sql/schema.sql` only when the baseline tables are
missing, so a fresh Render database works automatically and an existing database
is untouched. Pending migrations then run on every deploy. `seed:categories`
inserts the six active booking categories needed by `/jobs/new`; it is idempotent
and never adds demo users or sample jobs.

Optional sample data can still be applied manually once:

```bash
psql "$DATABASE_URL" -f docs/sql/seed.sql
```

## 4. Google OAuth

In Google Cloud Console → Credentials → OAuth client, add:

```text
Authorized origin:
https://localpros.onrender.com

Authorized redirect URI:
https://localpros.onrender.com/auth/google/callback
```

Use your custom domain instead if you add one.

## 5. Render settings that matter

- Health check path: `/healthz`
- Blueprint plans are currently `free` for demo/testing.
- Free web services sleep after ~15 minutes idle; upgrade before real traffic.
- Free Postgres expires 30 days after creation; upgrade before storing real data.
- Instance count: **1** until a Redis adapter is added for Socket.IO.
- `TRUST_PROXY=1` is already set in `render.yaml`.
- `DB_SSL=true` and `DB_SSL_REJECT_UNAUTHORIZED=false` are already set for
  Render's managed Postgres.

## 6. Verify

Visit:

```text
https://localpros.onrender.com/healthz
```

It should return:

```text
ok
```

Then test:

- homepage
- local signup/login
- Google login
- customer dashboard
- provider dashboard
- chat
- call availability
- password reset email

## Local development is unchanged

Your local `.env` should keep:

```env
NODE_ENV=development
APP_BASE_URL=http://localhost:5000
GOOGLE_CALLBACK_URL=http://localhost:5000/auth/google/callback
DB_SSL=false
```
