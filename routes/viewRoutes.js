/**
 * LocalPros · routes/viewRoutes.js
 * Authenticated view routes backed by PostgreSQL/PostGIS.
 *
 *   GET /customer/dashboard — real user + bookings from the jobs table
 *   GET /provider/dashboard — real provider profile + PostGIS nearby leads
 *                             + today's accepted/assigned jobs
 *   GET /jobs/new           — active categories + saved customer addresses
 *
 * Every handler tries the real database first. If the data layer throws (DB
 * down, schema not applied, PostGIS missing, …) it renders a 503 error page
 * and logs the failure. Only when DEMO_MODE=true does it fall back to the
 * shared mock fixtures in config/mockData.js. Database rows are mapped to the
 * exact shape the EJS templates expect (see toCustomerJob / toLead / toSchedule).
 */
import express from "express";
import pool from "../config/db.js";
import { getNearbyJobs } from "../controllers/spatialController.js";
import { requireAuth } from "../middleware/auth.js";
import * as mock from "../config/mockData.js";

const router = express.Router();

/** DEMO_MODE=true renders mock fixtures instead of a 503 when the DB fails. */
const demoMode = process.env.DEMO_MODE === "true";

/** 503 page used when the database is unavailable and DEMO_MODE is off. */
function dbUnavailable(res, message) {
  return res.status(503).render("error", {
    message:
      message || "This page is temporarily unavailable. Please try again shortly.",
  });
}

/* All view routes require a signed-in session (redirect → /login).
   Only applied per-route below — never at router level — so public pages
   (/messages, /admin, 404 fallback) keep working after this router. */

/* ------------------------------------------------------------------ render
   locals shared by every dashboard render */
const DASH_STYLES = ["dashboard.css"];
const DASH_SCRIPTS = ["/js/core.js", "/js/dashboard.js"];
const JOB_STYLES = ["dashboard.css", "job.css"];
const JOB_SCRIPTS = ["/js/core.js", "/js/job.js"];

const CUSTOMER_META = {
  title: "Dashboard — LocalPros",
  metaDescription:
    "LocalPros customer dashboard — track bookings, chat with specialists and manage your account.",
};
const PROVIDER_META = {
  title: "Provider Dashboard — LocalPros",
  metaDescription:
    "LocalPros provider dashboard — nearby job leads, schedule, earnings and verification.",
};
const JOB_META = {
  title: "Post a Job — LocalPros",
  metaDescription:
    "Post a job on LocalPros in 3 quick steps — service details, location and schedule, then budget.",
};

/* ------------------------------------------------------------------ helpers */

/** Best-effort current user id from the authenticated session. */
function currentUserId(req) {
  return (req.user && req.user.id) || req.session?.userId || null;
}

/** DB job_status enum → template pill label + bookings filter bucket.
 *  `canceled` is the post-migration spelling (migrations/001); `cancelled`
 *  is kept for databases that haven't run the migration yet. */
const STATUS_MAP = {
  pending: { filter: "active", label: "Pending" },
  accepted: { filter: "active", label: "Confirmed" },
  assigned: { filter: "active", label: "Confirmed" },
  in_progress: { filter: "active", label: "In Progress" },
  completed: { filter: "completed", label: "Completed" },
  cancelled: { filter: "canceled", label: "Canceled" },
  canceled: { filter: "canceled", label: "Canceled" },
};

/** service_categories name → customer dashboard SVG icon key. */
const CATEGORY_ICON_KEYS = {
  plumbing: "plumbing",
  electrical: "electrical",
  cleaning: "cleaning",
  "appliance repair": "appliance",
  carpentry: "carpentry",
};

function categoryIconKey(categoryName) {
  const key = String(categoryName || "").trim().toLowerCase();
  return CATEGORY_ICON_KEYS[key] || "plumbing";
}

/** "Today, 2:30 PM" when the date is today, else "30 Sep 2026, 2:30 PM". */
function formatSchedule(value) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return "To be scheduled";
  const time = date.toLocaleTimeString("en-GB", { hour: "numeric", minute: "2-digit" });
  const isToday =
    date.toDateString() === new Date().toDateString();
  if (isToday) return `Today, ${time}`;
  const day = date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  return `${day}, ${time}`;
}

/** "8 mins ago" style relative timestamp for the provider lead feed. */
function timeAgo(value) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return "recently";
  const mins = Math.max(1, Math.round((Date.now() - date.getTime()) / 60000));
  if (mins < 60) return `${mins} min${mins === 1 ? "" : "s"} ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

/** Best-effort area/city extraction from a free-text address string. */
function areaFromAddress(address, fallback = "Nearby") {
  const parts = String(address || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (parts.length >= 2) return parts[parts.length - 2];
  return parts[0] || fallback;
}
function cityFromAddress(address, fallback = "Abuja") {
  const parts = String(address || "").split(",").map((s) => s.trim()).filter(Boolean);
  return parts[parts.length - 1] || fallback;
}

/** jobs row → customer dashboard "My Bookings" table row. */
function toCustomerJob(row) {
  const status = STATUS_MAP[row.status] || { filter: "active", label: "Pending" };
  const providerName =
    [row.provider_first_name, row.provider_last_name].filter(Boolean).join(" ").trim() ||
    "Finding a pro";
  return {
    id: `LP-${row.id}`,
    service:
      (row.title && row.title.trim()) || row.category_name || "Service request",
    category: row.category_name || "General",
    icon: categoryIconKey(row.category_name),
    provider: {
      name: providerName,
      initials: providerName === "Finding a pro" ? "—" : mock.initials(providerName),
      variant: "indigo",
    },
    schedule: formatSchedule(row.scheduled_at || row.created_at),
    status: status.label,
    filter: status.filter,
    budget: Number(row.budget_max_kobo ?? row.budget_min_kobo ?? 0),
    area: areaFromAddress(row.address, "Nearby"),
  };
}

/** PostGIS nearby-jobs row → provider dashboard lead card. */
function toLead(row) {
  const category = row.category_name || "General";
  return {
    id: `job-${row.id}`,
    title: row.title,
    description: row.description || "Details shared with matched pros.",
    area: areaFromAddress(row.address),
    city: cityFromAddress(row.address),
    distance_km: row.distance_km != null ? Number(row.distance_km).toFixed(1) : "0",
    posted: timeAgo(row.created_at),
    category,
    typeLabel: `${category} · Job`,
    budgetMin: row.budget_min_kobo,
    budgetMax: row.budget_max_kobo,
    duration: "Flexible",
  };
}

/** jobs row (assigned to this provider) → "Active jobs" schedule item. */
function toSchedule(row) {
  const date = row.scheduled_at ? new Date(row.scheduled_at) : null;
  const time =
    date && !Number.isNaN(date.getTime())
      ? date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false })
      : "ASAP";
  return {
    time,
    title: row.title,
    address: row.address || "Address shared privately with the customer",
    status: "Confirmed",
  };
}

/* ------------------------------------------------------------ mock fallbacks
   Render the exact locals the templates expect using shared mock fixtures. */

function renderCustomerMock(req, res) {
  const jobs = mock.customerJobs;
  return res.render("customer-dashboard", {
    ...CUSTOMER_META,
    styles: DASH_STYLES,
    scripts: DASH_SCRIPTS,
    user: mock.toTemplateUser(req.user),
    jobs,
    activeJob: mock.toActiveJob(mock.selectActiveJob(jobs)),
  });
}

function renderProviderMock(req, res) {
  return res.render("provider-dashboard", {
    ...PROVIDER_META,
    styles: DASH_STYLES,
    scripts: DASH_SCRIPTS,
    user: mock.toTemplateUser(req.user),
    isOnline: true,
    leads: mock.providerLeads,
    schedule: mock.providerSchedule,
    formatBudget: mock.formatBudget,
  });
}

function renderJobMock(req, res, selectedCategory = "") {
  return res.render("new-job", {
    ...JOB_META,
    styles: JOB_STYLES,
    scripts: JOB_SCRIPTS,
    user: mock.toTemplateUser(req.user),
    categories: mock.serviceCategories,
    addresses: [],
    defaultAddress: null,
    selectedCategory,
  });
}

/* ------------------------------------------------------------------ routes */

// 1. Customer dashboard — real user + bookings, newest first.
router.get("/customer/dashboard", requireAuth, async (req, res) => {
  const userId = currentUserId(req);
  if (req.user && req.user.role === "provider") return res.redirect("/provider/dashboard");
  if (!userId) return res.redirect("/login");

  try {
    const client = await pool.connect();
    try {
      const userResult = await client.query(
        `SELECT id, first_name, last_name, email, phone, role, created_at, updated_at
         FROM users
         WHERE id = $1`,
        [userId]
      );
      const user = userResult.rows[0];
      if (!user) {
        return res.status(404).render("error", { message: "Customer not found." });
      }

      const jobsResult = await client.query(
        `SELECT
           j.id, j.title, j.description, j.status,
           j.budget_min_kobo, j.budget_max_kobo, j.address,
           j.created_at, j.scheduled_at,
           c.name AS category_name,
           p.id AS provider_id,
           p.first_name AS provider_first_name,
           p.last_name AS provider_last_name
         FROM jobs j
         LEFT JOIN service_categories c ON c.id = j.category_id
         LEFT JOIN users p ON p.id = j.provider_id
         WHERE j.customer_id = $1
         ORDER BY j.created_at DESC`,
        [userId]
      );

      const jobs = jobsResult.rows.map(toCustomerJob);

      return res.render("customer-dashboard", {
        ...CUSTOMER_META,
        styles: DASH_STYLES,
        scripts: DASH_SCRIPTS,
        user: mock.toTemplateUser(user),
        jobs,
        activeJob: mock.toActiveJob(mock.selectActiveJob(jobs)),
      });
    } finally {
      client.release();
    }
  } catch (error) {
    console.error("[viewRoutes] /customer/dashboard failed:", error.message);
    if (demoMode) return renderCustomerMock(req, res);
    return dbUnavailable(res);
  }
});

// 2. Provider dashboard — real profile, PostGIS nearby leads, active jobs.
router.get("/provider/dashboard", requireAuth, async (req, res) => {
  const providerId = currentUserId(req);
  if (req.user && req.user.role !== "provider") return res.redirect("/customer/dashboard");
  if (!providerId) return res.redirect("/login");

  try {
    const providerResult = await pool.query(
      `SELECT
         id, first_name, last_name, email, phone, role,
         lat, lng, service_radius_km, verified, rating, created_at
       FROM users
       WHERE id = $1 AND role = 'provider'`,
      [providerId]
    );
    const provider = providerResult.rows[0];
    if (!provider) {
      return res.status(404).render("error", { message: "Provider not found." });
    }

    const nearbyRows = await getNearbyJobs(
      provider.lat,
      provider.lng,
      Number(provider.service_radius_km) || 10
    );

    const scheduleResult = await pool.query(
      `SELECT j.id, j.title, j.address, j.scheduled_at, j.status
       FROM jobs j
       WHERE j.provider_id = $1
         AND j.status IN ('accepted', 'assigned', 'in_progress')
       ORDER BY j.scheduled_at NULLS LAST, j.created_at ASC`,
      [providerId]
    );

    return res.render("provider-dashboard", {
      ...PROVIDER_META,
      styles: DASH_STYLES,
      scripts: DASH_SCRIPTS,
      user: mock.toTemplateUser(provider),
      isOnline: true,
      leads: nearbyRows.map(toLead),
      schedule: scheduleResult.rows.map(toSchedule),
      formatBudget: mock.formatBudget,
    });
  } catch (error) {
    console.error("[viewRoutes] /provider/dashboard failed:", error.message);
    if (demoMode) return renderProviderMock(req, res);
    return dbUnavailable(res);
  }
});

// 3. Post new job — active categories (→ template expects names) + addresses.
router.get("/jobs/new", requireAuth, async (req, res) => {
  const customerId = currentUserId(req);
  if (!customerId) return res.redirect("/login");
  const selectedCategory = String(req.query.category || "");

  try {
    const client = await pool.connect();
    try {
      const categoriesResult = await client.query(
        `SELECT name
         FROM service_categories
         WHERE active = true
         ORDER BY sort_order ASC, name ASC`
      );
      const categories = categoriesResult.rows.length
        ? categoriesResult.rows.map((r) => r.name)
        : mock.serviceCategories;

      const addressesResult = await client.query(
        `SELECT id, label, address_line1, address_line2, city, state, country, lat, lng, is_default
         FROM addresses
         WHERE customer_id = $1
         ORDER BY is_default DESC, label ASC, created_at DESC`,
        [customerId]
      );
      const addresses = addressesResult.rows;

      return res.render("new-job", {
        ...JOB_META,
        styles: JOB_STYLES,
        scripts: JOB_SCRIPTS,
        user: mock.toTemplateUser(req.user),
        categories,
        addresses,
        defaultAddress: addresses.find((a) => a.is_default) || addresses[0] || null,
        selectedCategory,
      });
    } finally {
      client.release();
    }
  } catch (error) {
    console.error("[viewRoutes] /jobs/new failed:", error.message);
    if (demoMode) return renderJobMock(req, res, selectedCategory);
    return dbUnavailable(res);
  }
});

export default router;