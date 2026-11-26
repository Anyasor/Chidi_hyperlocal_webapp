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
import { requireAuth } from "../middleware/auth.js";
import * as mock from "../config/mockData.js";
import { listConversationsForUser } from "../services/conversationService.js";
import {
  listFavoriteSpecialists,
  listCustomerAddresses,
  formatAddressLabel,
} from "../services/dashboardService.js";
import { milestoneLabel } from "../services/jobService.js";
import {
  listLeadsForProvider,
  listActiveJobs,
  getProviderStats,
  getProviderProfile,
  listProviderServices,
  listActiveCategories,
} from "../services/providerService.js";
import { formatSchedule, areaFromAddress } from "../controllers/bookingHelper.js";
import { toTelUrl, toWhatsAppUrl } from "../lib/phone.js";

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

/**
 * Add the peer identity and wa.me fallback the shared chat partial needs.
 * Kept here (not in the DB service) so mock and real rows get identical shape.
 */
function decorateConversations(conversations, role) {
  return (conversations || []).map((c) => {
    const peerIsProvider = role !== "provider";
    const peerId = peerIsProvider ? c.provider_id : c.customer_id;
    const peerFirst = peerIsProvider ? c.provider_name : c.customer_name;
    const peerLast = peerIsProvider ? c.provider_last_name : c.customer_last_name;
    const peerPhone = peerIsProvider ? c.provider_phone : c.customer_phone;
    const peerName =
      [peerFirst, peerLast].filter(Boolean).join(" ").trim() ||
      (peerIsProvider ? "Your specialist" : "Customer");

    return {
      ...c,
      peer_id: peerId || null,
      peer_name: peerName,
      peer_phone: peerPhone || null,
      wa_url: toWhatsAppUrl(peerPhone),
    };
  });
}

/* All view routes require a signed-in session (redirect → /login).
   Only applied per-route below — never at router level — so public pages
   (/messages, /admin, 404 fallback) keep working after this router. */

/* ------------------------------------------------------------------ render
   locals shared by every dashboard render */
const DASH_STYLES = [
  "dashboard.css",
  "navbar.css",
  "wa-chat.css",
  "webrtc-call.css",
];
const DASH_SCRIPTS = [
  "/js/core.js",
  "/js/nav.js",
  "/js/dashboard.js",
  "/js/chat.js",
  "/js/webrtc-call.js",
];
const JOB_STYLES = ["dashboard.css", "navbar.css", "job.css"];
const JOB_SCRIPTS = ["/js/core.js", "/js/nav.js", "/js/job.js"];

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
// helpers moved to controllers/bookingHelper.js

/** jobs row → customer dashboard "My Bookings" table row. */
function toCustomerJob(row) {
  const status = STATUS_MAP[row.status] || { filter: "active", label: "Pending" };
  const providerName =
    [row.provider_first_name, row.provider_last_name].filter(Boolean).join(" ").trim() ||
    "Finding a pro";
  const jobId = row.id;
  const conversationId = row.conversation_id || null;
  const lastMessagePreview = row.last_message_preview || row.last_message_body || '';
  const lastMessageAt = row.last_message_at || row.last_message_at_msg || null;
  const unreadCount = Number(row.unread_count || 0);
  return {
    id: `LP-${jobId}`,
    jobId,
    providerId: row.provider_id || null,
    providerPhone: row.provider_phone || null,
    providerTel: toTelUrl(row.provider_phone),
    statusKey: row.status,
    milestone: row.latest_note || null,
    conversationId,
    lastMessagePreview,
    lastMessageAt,
    unreadCount,
    lastActivityAt: row.last_activity_at || row.last_message_at || row.created_at,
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
    // Keep the full address the customer typed; `area` is only a short label.
    address: String(row.address || "").trim(),
    area: areaFromAddress(row.address, "Nearby"),
  };
}

/** Job status → provider schedule pill + which actions are available. */
const PROVIDER_STATUS = {
  accepted: { label: "Confirmed", pill: "pill--confirmed", stage: "accepted" },
  assigned: { label: "Confirmed", pill: "pill--confirmed", key: "assigned" },
  in_progress: { label: "In Progress", pill: "pill--info", key: "in_progress" },
  completed: { label: "Completed", pill: "pill--completed", key: "completed" },
};

/**
 * A job assigned to this provider → "Active jobs" row. The address is included
 * here on purpose: it is only rendered AFTER the provider has accepted the job.
 */
function toSchedule(row) {
  const meta = PROVIDER_STATUS[row.status] || PROVIDER_STATUS.accepted;
  const date = row.scheduled_at ? new Date(row.scheduled_at) : null;
  const time =
    date && !Number.isNaN(date.getTime())
      ? date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false })
      : "ASAP";
  const customerName =
    [row.customer_first_name, row.customer_last_name].filter(Boolean).join(" ").trim() || "Customer";
  const note = row.latest_note || null;
  const address = String(row.address || "").trim();
  const lat = row.lat != null && Number.isFinite(Number(row.lat)) ? Number(row.lat) : null;
  const lng = row.lng != null && Number.isFinite(Number(row.lng)) ? Number(row.lng) : null;
  // A typed address has no GPS pin. Google Maps can still navigate to the
  // address text, so prefer coordinates when we have them and fall back to the
  // exact address the customer entered.
  const mapDestination =
    lat != null && lng != null ? `${lat},${lng}` : address || null;
  return {
    jobId: row.id,
    customerId: row.customer_id || null,
    customerPhone: row.customer_phone || null,
    customerTel: toTelUrl(row.customer_phone),
    time,
    title: row.title,
    address: address || "Address shared privately with the customer",
    mapDestination,
    customerName,
    category: row.category_name || "Service",
    statusLabel: meta.label,
    statusPill: `pill ${meta.pill}`,
    statusKey: row.status,
    inProgress: row.status === "in_progress",
    conversationId: row.conversation_id || null,
    note,
    noteLabel: note ? milestoneLabel(note) : "",
    lat,
    lng,
  };
}

/* ------------------------------------------------------------ mock fallbacks
   Render the exact locals the templates expect using shared mock fixtures. */

function renderCustomerMock(req, res) {
  const jobs = mock.customerJobs;
  const userId = req.user && req.user.id;
  // Give the fixture conversations real ownership so the view behaves like the
  // DB-backed path (which user is the customer vs the provider). A sender of
  // "me" in a fixture resolves to the signed-in user, so a customer-authored
  // last message renders the "You:" preview.
  const conversations = decorateConversations(
    (mock.conversations || []).map((c) => ({
      ...c,
      customer_id: userId,
      last_message_sender_id: c.last_message_sender_id === "me" ? userId : c.last_message_sender_id,
    })),
    "customer"
  );
  const unreadTotal = conversations.reduce((sum, c) => sum + Number(c.unread_count || 0), 0);
  return res.render("customer-dashboard", {
    ...CUSTOMER_META,
    styles: DASH_STYLES,
    scripts: DASH_SCRIPTS,
    user: mock.toTemplateUser(req.user),
    jobs,
    activeJob: mock.toActiveJob(mock.selectActiveJob(jobs)),
    conversations,
    unreadTotal,
    usingMockData: true,
  });
}

function renderProviderMock(req, res) {
  const userId = req.user && req.user.id;
  // In the provider's view the peer is the customer, so ownership flips: the
  // provider is the signed-in user and a fixture "me" row was authored by the
  // customer (never "You:").
  const conversations = decorateConversations(
    (mock.conversations || []).map((c) => ({
      ...c,
      provider_id: userId,
      last_message_sender_id: c.last_message_sender_id === "me" ? null : c.last_message_sender_id,
    })),
    "provider"
  );
  const unreadTotal = conversations.reduce((sum, c) => sum + Number(c.unread_count || 0), 0);
  const services = mock.serviceCategories.slice(0, 2).map((name, i) => ({
    category_id: i + 1,
    name,
    slug: name.toLowerCase(),
  }));
  const allCategories = mock.serviceCategories.map((name, i) => ({
    id: i + 1,
    name,
    slug: name.toLowerCase(),
  }));
  const schedule = mock.providerSchedule.map((item) => ({
    jobId: item.jobId,
    time: item.time,
    title: item.title,
    address: item.address,
    mapDestination: item.address,
    customerId: item.customerId || null,
    customerName: item.customerName || "Customer",
    customerPhone: item.customerPhone || null,
    customerTel: toTelUrl(item.customerPhone),
    category: "Service",
    statusLabel: item.status,
    statusPill: "pill pill--confirmed",
    statusKey: "accepted",
    inProgress: false,
    conversationId: item.conversationId || null,
    note: null,
    lat: null,
    lng: null,
  }));
  return res.render("provider-dashboard", {
    ...PROVIDER_META,
    styles: DASH_STYLES,
    scripts: DASH_SCRIPTS,
    user: { ...mock.toTemplateUser(req.user), locationName: "Wuse Zone 2, Abuja" },
    isOnline: true,
    leads: mock.providerLeads,
    schedule,
    formatBudget: mock.formatBudget,
    conversations,
    unreadTotal,
    stats: {
      completed: 3,
      active: schedule.length,
      accepted: 17,
      declined: 3,
      acceptanceRate: 85,
      demo: true,
    },
    services,
    allCategories,
    serviceArea: { lat: 9.063, lng: 7.484, radiusKm: 15, hasLocation: true },
    needsSetup: false,
    profile: {
      strength: 100,
      verified: true,
      checks: [
        { label: "Service area set", done: true },
        { label: "Services offered", done: true },
        { label: "Phone number on file", done: true },
        { label: "Identity verified", done: true },
      ],
    },
    usingMockData: true,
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
    preferredProvider: null,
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
           p.phone AS provider_phone,
           p.first_name AS provider_first_name,
           p.last_name AS provider_last_name,
           conv.id AS conversation_id,
           conv.last_message_at AS last_message_at,
           (SELECT body FROM messages m WHERE m.conversation_id = conv.id ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS last_message_body,
           (SELECT created_at FROM messages m WHERE m.conversation_id = conv.id ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS last_message_at_msg,
           COALESCE((SELECT COUNT(*)::int FROM messages m WHERE m.conversation_id = conv.id AND m.read_at IS NULL AND m.sender_id != $1), 0) AS unread_count,
           (SELECT e.note FROM job_status_events e WHERE e.job_id = j.id AND e.note IS NOT NULL ORDER BY e.id DESC LIMIT 1) AS latest_note,
           GREATEST(j.created_at, conv.last_message_at) AS last_activity_at
         FROM jobs j
         LEFT JOIN service_categories c ON c.id = j.category_id
         LEFT JOIN users p ON p.id = j.provider_id
         LEFT JOIN conversations conv ON conv.booking_id = j.id
         WHERE j.customer_id = $1
         ORDER BY COALESCE(conv.last_message_at, j.created_at) DESC, j.id DESC`,
        [userId]
      );

      const jobs = jobsResult.rows.map(toCustomerJob);
      const [conversationRows, addresses, favorites] = await Promise.all([
        listConversationsForUser(userId),
        listCustomerAddresses(userId),
        listFavoriteSpecialists(userId),
      ]);
      const conversations = decorateConversations(conversationRows, "customer");
      // Sum from the conversation rows we already have — no second query.
      const unreadTotal = conversations.reduce(
        (sum, c) => sum + Number(c.unread_count || 0),
        0
      );

      const defaultAddress = addresses.find((a) => a.is_default) || addresses[0] || null;
      const templateUser = mock.toTemplateUser(user);
      templateUser.locationName = formatAddressLabel(defaultAddress);

      const booking = jobs.find((j) => ['pending', 'accepted', 'in_progress'].includes(j.status)) || null;

      return res.render("customer-dashboard", {
        ...CUSTOMER_META,
        styles: DASH_STYLES,
        scripts: DASH_SCRIPTS,
        user: templateUser,
        jobs,
        activeJob: mock.toActiveJob(mock.selectActiveJob(jobs)),
        conversations,
        unreadTotal,
        favorites,
        addresses,
        booking,
        profile: {
          fullName: templateUser.fullName,
          email: user.email,
          phone: user.phone || null,
          locationName: templateUser.locationName,
        },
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
    const provider = await getProviderProfile(providerId);
    if (!provider) {
      return res.status(404).render("error", { message: "Provider not found." });
    }

    const [leads, activeRows, stats, services, allCategories, conversationRows] = await Promise.all([
      listLeadsForProvider(providerId),
      listActiveJobs(providerId),
      getProviderStats(providerId),
      listProviderServices(providerId),
      listActiveCategories(),
      listConversationsForUser(providerId),
    ]);
    const conversations = decorateConversations(conversationRows, "provider");

    const unreadTotal = conversations.reduce((sum, c) => sum + Number(c.unread_count || 0), 0);
    const schedule = activeRows.map(toSchedule);

    const hasLocation = provider.lat != null && provider.lng != null;
    const serviceArea = {
      lat: hasLocation ? Number(provider.lat) : null,
      lng: hasLocation ? Number(provider.lng) : null,
      radiusKm: Number(provider.service_radius_km) || 10,
      hasLocation,
    };
    // The feed only works once we know where the provider is AND what they do.
    const needsSetup = !hasLocation || services.length === 0;

    // Profile strength is derived from real, checkable facts — nothing invented.
    const checks = [
      { label: "Service area set", done: hasLocation },
      { label: "Services offered", done: services.length > 0 },
      { label: "Phone number on file", done: Boolean(provider.phone) },
      { label: "Identity verified", done: Boolean(provider.verified) },
    ];
    const profile = {
      strength: Math.round((checks.filter((c) => c.done).length / checks.length) * 100),
      verified: Boolean(provider.verified),
      checks,
    };

    return res.render("provider-dashboard", {
      ...PROVIDER_META,
      styles: DASH_STYLES,
      scripts: DASH_SCRIPTS,
      user: mock.toTemplateUser(provider),
      isOnline: true,
      leads,
      schedule,
      stats,
      services,
      allCategories,
      serviceArea,
      needsSetup,
      profile,
      formatBudget: mock.formatBudget,
      conversations,
      unreadTotal,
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
  const preferredProviderId = Number.parseInt(req.query.provider, 10);

  try {
    const client = await pool.connect();
    try {
      const categoriesResult = await client.query(
        `SELECT name
         FROM service_categories
         WHERE active = true
         ORDER BY sort_order ASC, name ASC`
      );
      // Real categories only. The demo fixtures are used ONLY when DEMO_MODE is
      // explicitly on — a real user with no seeded categories sees an empty list
      // rather than fabricated services.
      const categories = categoriesResult.rows.length
        ? categoriesResult.rows.map((r) => r.name)
        : demoMode
          ? mock.serviceCategories
          : [];

      const addressesResult = await client.query(
        `SELECT id, label, address_line1, address_line2, city, state, country, lat, lng, is_default
         FROM addresses
         WHERE customer_id = $1
         ORDER BY is_default DESC, label ASC, created_at DESC`,
        [customerId]
      );
      const addresses = addressesResult.rows;

      // "Book Again" carries the specialist through so the form can show them.
      let preferredProvider = null;
      if (Number.isInteger(preferredProviderId)) {
        const providerResult = await client.query(
          `SELECT id, first_name, last_name, role
             FROM users
            WHERE id = $1 AND role = 'provider'`,
          [preferredProviderId]
        );
        preferredProvider = providerResult.rows[0] || null;
      }

      return res.render("new-job", {
        ...JOB_META,
        styles: JOB_STYLES,
        scripts: JOB_SCRIPTS,
        user: mock.toTemplateUser(req.user),
        categories,
        addresses,
        defaultAddress: addresses.find((a) => a.is_default) || addresses[0] || null,
        selectedCategory,
        preferredProvider,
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