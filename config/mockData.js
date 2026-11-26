/**
 * LocalPros · config/mockData.js
 * Shared mock/demo fixtures + template helpers.
 *
 * The live server routes render dashboards from these fixtures when the
 * PostgreSQL data layer is unreachable or has no usable rows yet, and the
 * explicit /dashboard/*-mock demo routes (server.js) render them on demand.
 * Centralising them here keeps every fallback path consistent.
 */
import { formatNairaRange } from "../lib/money.js";
import { toTelUrl } from "../lib/phone.js";

/** Build uppercase initials from a display name ("Ada Obi" -> "AO"). */
export function initials(name = "") {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0))
    .join("")
    .toUpperCase();
}

/** Map a DB user row (first_name/last_name) to the dashboard template shape. */
export function toTemplateUser(dbUser = {}) {
  const fullName =
    [dbUser.first_name, dbUser.last_name].filter(Boolean).join(" ").trim() ||
    dbUser.email ||
    "LocalPros User";
  return {
    id: dbUser.id,
    fullName,
    initials: initials(fullName),
    email: dbUser.email || "",
    role: dbUser.role || "customer",
    roleLabel: dbUser.role === "provider" ? "Service Provider" : "Customer",
    // No fake default city: when the user has no saved address the template
    // falls back to a neutral "Set your location" prompt.
    locationName: dbUser.locationName || null,
  };
}

/* Money is integer kobo everywhere; the single formatter lives in lib/money.js
   and is re-exported here so existing demo routes/imports keep working. */
export { formatNaira } from "../lib/money.js";

/** Format a lead's budget range (integer kobo) for display. */
export function formatBudget(lead) {
  return formatNairaRange(lead.budgetMin, lead.budgetMax);
}

/* ------------------------------------------------------- active-job banner
   Maps the customer dashboard's bookings list to the "Active job" banner.
   Works for both DB-mapped rows (routes/viewRoutes.js `toCustomerJob`) and
   the static `customerJobs` fixtures below, since both share the same shape.
   See also views/customer-dashboard.ejs and server.js. */

/** Bookings status label → tracker step index (0..3); 4 == fully complete. */
const LABEL_STEP = {
  Pending: 0,
  Confirmed: 2,
  "In Progress": 3,
  Completed: 4,
  Canceled: 4,
};

const ACTIVE_ETA = {
  Pending: "Matching you with nearby pros",
  Confirmed: "Your specialist is confirmed",
  "In Progress": "Work in progress",
};

function stepForLabel(label) {
  return LABEL_STEP[label] != null ? LABEL_STEP[label] : 0;
}

/** Pick the most advanced active booking: in-progress > confirmed > pending. */
export function selectActiveJob(jobs = []) {
  let best = null;
  let bestStep = -1;
  jobs.forEach((job) => {
    if (!job || job.filter !== "active") return;
    const step = stepForLabel(job.status);
    if (step > bestStep) {
      best = job;
      bestStep = step;
    }
  });
  return best;
}

/** Mapped booking → "Active job" banner shape (null when there is no active job). */
export function toActiveJob(job) {
  if (!job) return null;
  const hasProvider = Boolean(
    job.provider && job.provider.name && job.provider.name !== "Finding a pro"
  );

  // Milestones ("on the way" / "arrived") are recorded as timeline notes, not
  // status values. They only ever move the tracker forward, never back.
  let stepIndex = stepForLabel(job.status);
  let eta = ACTIVE_ETA[job.status] || "In progress";
  if (job.milestone === "on_the_way" && stepIndex < 2) {
    stepIndex = 2;
    eta = "Your pro is on the way";
  }
  if (job.milestone === "arrived" && stepIndex < 3) {
    stepIndex = 3;
    eta = "Your pro has arrived";
  }

  return {
    id: job.id,
    jobId: job.jobId != null ? job.jobId : null,
    title: job.service,
    category: job.category || "Service",
    schedule: job.schedule,
    // Full typed address (the bookings table keeps this verbatim); `area` is
    // only a compact fallback for fixtures that predate the address column.
    address: job.address || job.area || "",
    area: job.area || "",
    statusLabel: job.status,
    statusKey: job.statusKey || null,
    milestone: job.milestone || null,
    live: job.filter === "active" && job.status !== "Pending",
    eta,
    providerName: hasProvider ? job.provider.name : "Finding a pro",
    providerInitials: hasProvider ? job.provider.initials : "…",
    providerId: job.providerId || null,
    providerPhone: job.providerPhone || null,
    providerTel: toTelUrl(job.providerPhone),
    hasProvider,
    conversationId: job.conversationId || null,
    stepIndex,
  };
}

/* ------------------------------------------------------------------ mock data */

export const users = {
  customer: {
    fullName: "Ada Obi",
    email: "ada@example.com",
    role: "customer",
    roleLabel: "Customer",
    locationName: "Wuse Zone 2, Abuja",
  },
  provider: {
    fullName: "Yusuf Musa",
    email: "yusuf@example.com",
    role: "provider",
    roleLabel: "Master Plumber",
    locationName: "Wuse Zone 2, Abuja",
  },
};

export const customerJobs = [
  {
    id: "LP-2481",
    jobId: 2481,
    service: "Leak repair",
    category: "Plumbing",
    icon: "plumbing",
    providerId: 3,
    providerPhone: "0803 123 4567",
    providerTel: "tel:+2348031234567",
    statusKey: "accepted",
    provider: { name: "Yusuf Musa", initials: "YM", variant: "blue" },
    schedule: "Today, 2:30 PM",
    status: "Confirmed",
    filter: "active",
    address: "14 Kumasi Crescent, Wuse Zone 2, Abuja",
    area: "Wuse Zone 2",
    budget: 2500000,
    conversationId: 9001,
    lastMessagePreview: "I'm 10 minutes away — please unlock the gate.",
    unreadCount: 2,
  },
  {
    id: "LP-2479",
    service: "Ceiling fan install",
    category: "Electrical",
    icon: "electrical",
    provider: { name: "Chika Eze", initials: "CE", variant: "indigo" },
    schedule: "Tomorrow, 10:00 AM",
    status: "Pending",
    filter: "active",
    address: "8 Ademola Adetokunbo Cres, Wuse 2, Abuja",
    area: "Wuse 2",
    budget: 1800000,
    conversationId: 9002,
    lastMessagePreview: "Your fan installation quote is ready for review.",
    unreadCount: 0,
  },
  {
    id: "LP-2460",
    service: "Deep clean (2-bed)",
    category: "Cleaning",
    icon: "cleaning",
    provider: { name: "Bisi Ade", initials: "BA", variant: "green" },
    schedule: "28 Sep 2026",
    status: "Completed",
    filter: "completed",
    budget: 3200000,
  },
  {
    id: "LP-2452",
    service: "AC servicing",
    category: "Appliance Repair",
    icon: "appliance",
    provider: { name: "Tunde Kel", initials: "TK", variant: "amber" },
    schedule: "21 Sep 2026",
    status: "Completed",
    filter: "completed",
    budget: 1500000,
  },
  {
    id: "LP-2431",
    service: "Shelf mounting",
    category: "Carpentry",
    icon: "carpentry",
    provider: { name: "Emeka O.", initials: "EO", variant: "indigo" },
    schedule: "12 Sep 2026",
    status: "Canceled",
    filter: "canceled",
    budget: 900000,
  },
  {
    id: "LP-2408",
    service: "Water heater swap",
    category: "Plumbing",
    icon: "plumbing",
    provider: { name: "Yusuf Musa", initials: "YM", variant: "blue" },
    schedule: "05 Sep 2026",
    status: "Completed",
    filter: "completed",
    budget: 4200000,
  },
];

export const conversations = [
  /* DEMO_MODE fixtures. Shape matches listConversationsForUser() so the mock
     path never contradicts the DB-backed dashboard. customer_id is overwritten
     at render time (see renderCustomerMock) with the signed-in user's id. */
  {
    conversation_id: 9001,
    customer_id: null,
    provider_id: 2,
    job_id: 2481,
    job_title: "Leak repair",
    customer_name: "Ada",
    customer_last_name: "Obi",
    provider_name: "Yusuf",
    provider_last_name: "Musa",
    last_message_body: "I'm 10 minutes away — please unlock the gate.",
    last_message_sender_id: 2,
    last_message_at_msg: new Date().toISOString(),
    unread_count: 2,
  },
  {
    conversation_id: 9002,
    customer_id: null,
    provider_id: 3,
    job_id: 2479,
    job_title: "Ceiling fan install",
    customer_name: "Ada",
    customer_last_name: "Obi",
    provider_name: "Chika",
    provider_last_name: "Eze",
    last_message_body: "Perfect — could you come by on Saturday morning?",
    last_message_sender_id: "me",
    last_message_at_msg: new Date(Date.now() - 86400000).toISOString(),
    unread_count: 0,
  },
];

export const providerLeads = [
  {
    id: "lead-1",
    jobId: 2481,
    title: "Burst pipe under kitchen sink",
    description:
      "Water supply line burst this morning and the shut-off valve is stuck. Needs urgent repair before evening.",
    customerFirstName: "Ada",
    requestedForYou: true,
    distance_km: 1.2,
    posted: "8 mins ago",
    category: "Plumbing",
    categorySlug: "plumbing",
    typeLabel: "Plumbing job",
    budgetMin: 1800000,
    budgetMax: 2500000,
    duration: "Flexible",
  },
  {
    id: "lead-2",
    jobId: 2479,
    title: "Install 3 ceiling fans",
    description:
      "Three bedrooms need ceiling fans installed. Wiring and switches already in place — just mounting and testing.",
    customerFirstName: "Tunde",
    requestedForYou: false,
    distance_km: 3.4,
    posted: "21 mins ago",
    category: "Electrical",
    categorySlug: "electrical",
    typeLabel: "Electrical job",
    budgetMin: 1200000,
    budgetMax: null,
    duration: "Flexible",
  },
  {
    id: "lead-3",
    jobId: 2460,
    title: "Deep clean — 4-bedroom flat",
    description:
      "Move-out deep clean for a furnished 4-bedroom flat. Includes kitchen, two bathrooms and balcony.",
    customerFirstName: "Ngozi",
    requestedForYou: false,
    distance_km: 5.1,
    posted: "40 mins ago",
    category: "Cleaning",
    categorySlug: "cleaning",
    typeLabel: "Cleaning job",
    budgetMin: 4500000,
    budgetMax: null,
    duration: "Flexible",
  },
];

export const providerSchedule = [
  {
    jobId: 2490,
    customerId: 7,
    customerName: "Ada Obi",
    customerPhone: "0803 123 4567",
    customerTel: "tel:+2348031234567",
    time: "09:00",
    title: "AC not cooling — split unit",
    address: "14 Kumasi Crescent, Wuse Zone 2 · Ada Obi",
    status: "Confirmed",
    conversationId: 9001,
  },
  {
    jobId: 2491,
    customerId: 8,
    customerName: "Ngozi Umeh",
    customerPhone: "0805 987 6543",
    customerTel: "tel:+2348059876543",
    time: "14:30",
    title: "Geyser installation",
    address: "52 Usuma Street, Maitama · Ngozi Umeh",
    status: "Confirmed",
    conversationId: null,
  },
];

export const serviceCategories = [
  "Plumbing",
  "Electrical",
  "Appliance Repair",
  "Carpentry",
  "Painting",
  "Cleaning",
];