/**
 * LocalPros · server.js
 * Express application entry point.
 *
 * Configures the EJS view engine, serves static assets from /public and
 * renders the dynamic dashboards + job posting flow from /views.
 * A Socket.IO server is attached for real-time chat / job status updates.
 */
import "dotenv/config";
import path from "path";
import { fileURLToPath, pathToFileURL } from "url";
import http from "http";
import express from "express";
import helmet from "helmet";
import session from "express-session";
import connectPgSimple from "connect-pg-simple";
import cookieParser from "cookie-parser";
import { doubleCsrfProtection, csrfLimiter } from "./middleware/security.js";
import pool from "./config/db.js";
import { Server } from "socket.io";
import passport from "./config/passport.js";
import viewRoutes from "./routes/viewRoutes.js";
import authRoutes from "./routes/authRoutes.js";
import passwordResetRoutes from "./routes/passwordResetRoutes.js";
import apiRoutes from "./routes/apiRoutes.js";
import { requireAuth, requireAdmin } from "./middleware/auth.js";
import { createJob } from "./controllers/jobController.js";
import {
  users,
  customerJobs,
  providerLeads,
  providerSchedule,
  serviceCategories,
  formatBudget,
  initials,
  toTemplateUser,
  selectActiveJob,
  toActiveJob,
} from "./config/mockData.js";
import { formatNaira } from "./lib/money.js";
import { startExpiryScheduler } from "./services/expiry.js";
import { assertAppBaseUrl } from "./lib/appUrl.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const server = http.createServer(app);

/* DEMO_MODE=true enables the mock fixtures (rendered when the database is
   unreachable, plus the legacy /dashboard/*-mock routes). Never enabled in a
   real deployment. */
const demoMode = process.env.DEMO_MODE === "true";

/* ------------------------------------------------------------------ base url
   Password-reset links are built from APP_BASE_URL, never from request
   headers. In production it must be an absolute https URL. Checked before the
   session store is created so a misconfigured boot never touches the database. */
try {
  assertAppBaseUrl();
} catch (error) {
  console.error(`[config] ${error.message}`);
  process.exit(1);
}

/* ------------------------------------------------------------------ proxy
   Behind a reverse proxy / PaaS, honour X-Forwarded-* so req.ip, req.protocol
   and secure cookies work. Opt in via TRUST_PROXY (e.g. TRUST_PROXY=1, or a
   subnet/CIDR string). Off by default. */
if (process.env.TRUST_PROXY) {
  const raw = process.env.TRUST_PROXY.trim();
  const value = raw === "true" ? 1 : /^\d+$/.test(raw) ? Number(raw) : raw;
  app.set("trust proxy", value);
}

/* ------------------------------------------------------------------ security headers
   Strict CSP: all scripts/styles/fonts are served from 'self' (Bootstrap and
   Inter are vendored under /public/vendor). No 'unsafe-inline' anywhere. */
const cspDirectives = {
  defaultSrc: ["'self'"],
  baseUri: ["'self'"],
  scriptSrc: ["'self'"],
  scriptSrcAttr: ["'none'"],
  styleSrc: ["'self'"],
  imgSrc: ["'self'", "data:"],
  fontSrc: ["'self'"],
  connectSrc: ["'self'"],
  objectSrc: ["'none'"],
  frameAncestors: ["'none'"],
  formAction: ["'self'"],
};
// Only force HTTPS upgrades in production (would break http://localhost in dev).
if (process.env.NODE_ENV === "production") {
  cspDirectives.upgradeInsecureRequests = [];
}

app.use(
  helmet({
    contentSecurityPolicy: { useDefaults: false, directives: cspDirectives },
    crossOriginEmbedderPolicy: false,
  })
);

/* ------------------------------------------------------------------ session
   The session middleware is shared between Express and Socket.IO, so a socket
   handshake carries the same login cookie. Sessions are stored in PostgreSQL.
   Tests (NODE_ENV=test) and DEMO_MODE use the in-memory store so the app runs
   without a database. */
const PgStore = connectPgSimple(session);
const usePgStore =
  process.env.NODE_ENV !== "test" && process.env.DEMO_MODE !== "true";
const sessionStore = usePgStore
  ? new PgStore({
      pool,
      tableName: "session",
      createTableIfMissing: true,
    })
  : undefined;

const sessionMiddleware = session({
  store: sessionStore,
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 1000 * 60 * 60 * 24 * 7, // 7 days
  },
});

/* ------------------------------------------------------------------ socket.io
   Only same-origin (or explicitly allow-listed) origins may open a socket, and
   only authenticated sessions are accepted. Booking rooms arrive in Phase 2. */
const allowedOrigins = (process.env.ALLOWED_ORIGINS || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

/** True when a browser Origin is the request host itself, or is allow-listed. */
function originAllowed(req, origin) {
  if (!origin) return true; // non-browser clients send no Origin header
  if (allowedOrigins.length) return allowedOrigins.includes(origin);
  try {
    const host = (req.headers["x-forwarded-host"] || req.headers.host || "")
      .split(",")[0]
      .trim();
    return Boolean(host) && new URL(origin).host === host;
  } catch {
    return false;
  }
}

const io = new Server(server, {
  cors: {
    origin: allowedOrigins.length ? allowedOrigins : false,
    credentials: true,
  },
});

/* ------------------------------------------------------------------ secret
   Fail fast rather than silently signing sessions/CSRF tokens with a weak,
   implicit default. There is intentionally no fallback. */
if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) {
  console.error(
    "[config] SESSION_SECRET is missing or shorter than 32 characters. " +
      "Set a long random value in your environment before starting the server."
  );
  process.exit(1);
}

/* ------------------------------------------------------------------ view engine */
app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));

/* ------------------------------------------------------------------ middleware */
app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

/* ------------------------------------------------------------------ session + auth
   Session cookie carries the login. Passport reads/writes req.user from it. */
app.use(sessionMiddleware);
app.use(cookieParser());
app.use(passport.initialize());
app.use(passport.session());

/* Socket.IO reuses the Express session + Passport state, then rejects any
   connection from a disallowed origin or an unauthenticated session. */
io.engine.use(sessionMiddleware);
io.engine.use(passport.initialize());
io.engine.use(passport.session());

io.use((socket, next) => {
  const origin = socket.handshake.headers.origin;
  if (origin && !originAllowed(socket.request, origin)) {
    return next(new Error("origin_not_allowed"));
  }
  if (!socket.request.user) {
    return next(new Error("unauthorized"));
  }
  return next();
});

/* ------------------------------------------------------------------ view locals
   Expose the authenticated user (and related flags) to every EJS view, so the
   navbar and pages can render logged-in vs logged-out states automatically. */
app.use((req, res, next) => {
  const authed = req.isAuthenticated && req.isAuthenticated();
  const currentUser = authed ? toTemplateUser(req.user) : null;

  res.locals.user = currentUser;
  res.locals.currentUser = currentUser;
  res.locals.isAuthenticated = Boolean(currentUser);
  res.locals.isProvider = Boolean(currentUser && currentUser.role === "provider");
  res.locals.demoMode = demoMode;
  // Money is integer kobo everywhere; templates render it via this one helper.
  res.locals.formatNaira = formatNaira;
  res.locals.dashboardHref = currentUser
    ? currentUser.role === "provider"
      ? "/provider/dashboard"
      : "/customer/dashboard"
    : "/signup";

  next();
});

/* ------------------------------------------------------------------ csrf
   Protect every unsafe request (POST/PUT/PATCH/DELETE). A token is issued to
   HTML views via res.locals.csrfToken and echoed by core.js in the
   x-csrf-token header. Issuing a token also persists the (otherwise anonymous)
   session so the id mixed into the token stays stable for the follow-up POST. */
app.use(doubleCsrfProtection);

app.use((req, res, next) => {
  res.locals.csrfToken = "";
  const wantsToken = req.method === "GET" && !req.path.startsWith("/api");
  if (wantsToken && typeof req.csrfToken === "function") {
    if (req.session && !req.session.csrf) req.session.csrf = 1;
    res.locals.csrfToken = req.csrfToken();
  }
  next();
});

// JSON endpoint for clients that need a token without rendering a page.
// Rate-limited: each issuance also persists an anonymous session row.
app.get("/csrf-token", csrfLimiter, (req, res) => {
  if (req.session && !req.session.csrf) req.session.csrf = 1;
  res.json({ csrfToken: req.csrfToken() });
});

/* ------------------------------------------------------------------ auth routes
   POST /signup, POST /login, POST /logout, GET /me. */
app.use("/", authRoutes);

/* Forgot / reset password pages + submissions (CSRF-protected, rate-limited). */
app.use("/", passwordResetRoutes);

/* ------------------------------------------------------------------ helpers
   initials() / toTemplateUser() and the demo fixtures (users, customerJobs,
   providerLeads, providerSchedule, serviceCategories, formatNaira,
   formatBudget) now live in config/mockData.js so the DB-backed view routes
   (routes/viewRoutes.js) can use the same fallbacks. */

/* ------------------------------------------------------------------ routes */
app.get("/", (req, res) => {
  const isAuthed = req.isAuthenticated && req.isAuthenticated();
  res.render("index", {
    user: isAuthed ? toTemplateUser(req.user) : null,
  });
});

/* Legacy static filenames -> new dynamic routes (keeps old links working). */
app.get("/index.html", (req, res) => res.redirect("/"));
app.get("/customer-dashboard.html", (req, res) => res.redirect("/customer/dashboard"));
app.get("/provider-dashboard.html", (req, res) => res.redirect("/provider/dashboard"));
app.get("/job-post.html", (req, res) => res.redirect("/jobs/new"));
app.get("/login.html", (req, res) => res.redirect("/login"));
app.get("/signup.html", (req, res) => res.redirect("/signup"));
app.get("/messages.html", (req, res) => res.redirect("/messages"));
app.get("/admin.html", (req, res) => res.redirect("/admin"));

/* Auth pages. */
app.get("/login", (req, res) => {
  if (req.isAuthenticated && req.isAuthenticated()) {
    return res.redirect(req.user.role === "provider" ? "/provider/dashboard" : "/customer/dashboard");
  }
  res.render("login");
});
app.get("/signup", (req, res) => {
  if (req.isAuthenticated && req.isAuthenticated()) {
    return res.redirect(req.user.role === "provider" ? "/provider/dashboard" : "/customer/dashboard");
  }
  res.render("signup");
});

/* Authenticated dashboards + job form — DB-first with mock fallback.
   Mounted from routes/viewRoutes.js (real PostgreSQL/PostGIS data). */
app.use(viewRoutes);

/* Public + protected pages. */
// /messages: signed-in users only (in-app chat needs an identity).
app.get("/messages", requireAuth, (req, res) => {
  res.render("messages", {
    title: "Messages — LocalPros",
    metaDescription:
      "LocalPros in-app chat — message your customer or provider, share photos, arrival pins and live job updates for bookings.",
  });
});

// /admin: admin role only (403 / redirect for non-admins, 401 → /login).
app.get("/admin", requireAdmin, (req, res) => {
  res.render("admin", {
    title: "Super Admin Operations — LocalPros",
    metaDescription:
      "LocalPros Super Admin — verification, disputes, zones and payout operations.",
  });
});

/* JSON API (hero search, …). */
app.use("/api", apiRoutes);

// Legacy mock routes — DEMO_MODE only (never mounted in production).
if (demoMode) {
app.get("/dashboard/customer-mock", (req, res) => {
  const user = { ...users.customer, initials: initials(users.customer.fullName) };
  res.render("customer-dashboard", {
    title: "Dashboard — LocalPros",
    metaDescription:
      "LocalPros customer dashboard — track bookings, chat with specialists and manage your account.",
    styles: ["dashboard.css"],
    scripts: ["/js/core.js", "/js/dashboard.js"],
    user,
    jobs: customerJobs,
    activeJob: toActiveJob(selectActiveJob(customerJobs)),
    formatNaira,
  });
});

app.get("/dashboard/provider-mock", (req, res) => {
  const user = { ...users.provider, initials: initials(users.provider.fullName) };
  res.render("provider-dashboard", {
    title: "Provider Dashboard — LocalPros",
    metaDescription:
      "LocalPros provider dashboard — nearby job leads, schedule, earnings and verification.",
    styles: ["dashboard.css"],
    scripts: ["/js/core.js", "/js/dashboard.js"],
    user,
    isOnline: true,
    leads: providerLeads,
    schedule: providerSchedule,
    formatBudget,
  });
});

app.get("/jobs/new-mock", (req, res) => {
  const user = { ...users.customer, initials: initials(users.customer.fullName) };
  res.render("new-job", {
    title: "Post a Job — LocalPros",
    metaDescription:
      "Post a job on LocalPros in 3 quick steps — service details, location and schedule, then budget.",
    styles: ["dashboard.css", "job.css"],
    scripts: ["/js/core.js", "/js/job.js"],
    user,
    categories: serviceCategories,
    addresses: [],
    defaultAddress: null,
    selectedCategory: String(req.query.category || ""),
  });
});
} // end DEMO_MODE mock routes

// POST /jobs/new — real, validated job persistence (controllers/jobController.js).
app.post("/jobs/new", requireAuth, createJob);

/* ------------------------------------------------------------------ sockets */
io.on("connection", (socket) => {
  console.log(`socket connected: ${socket.id} (user ${socket.request.user.id})`);
  socket.on("disconnect", () => console.log("socket disconnected:", socket.id));
});

/* ------------------------------------------------------------------ errors */
app.use((req, res) => {
  res.status(404).send("404 — Page not found");
});

// Central error handler: JSON for API/auth clients, error page otherwise.
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);

  const status = err.status || err.statusCode || 500;
  if (status >= 500) console.error("[error]", err);

  const path = req.path || "";
  const wantsJson =
    path.startsWith("/api") ||
    path === "/csrf-token" ||
    ["/login", "/signup", "/logout", "/me", "/jobs/new"].includes(path) ||
    (req.get("accept") || "").includes("application/json");

  const message =
    status === 403
      ? "Invalid or missing CSRF token."
      : status >= 500
        ? "Something went wrong."
        : err.message;

  if (wantsJson) {
    return res.status(status).json({ error: message });
  }
  return res.status(status).render("error", { message });
});

const PORT = process.env.PORT || 5000;

// Only listen when this file is the process entry point (keeps tests importable).
const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  server.listen(PORT, () => {
    console.log(`LocalPros running at http://localhost:${PORT}`);
  });

  // Idempotent expiry sweep (quotes + stale pending jobs). Disabled under
  // NODE_ENV=test and when EXPIRY_SCHEDULER=off.
  const expiry = startExpiryScheduler();
  const shutdownExpiry = () => expiry?.stop();
  process.once("SIGINT", shutdownExpiry);
  process.once("SIGTERM", shutdownExpiry);
}

export { app, server, io, sessionMiddleware, originAllowed };


