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
    locationName: dbUser.locationName || "Wuse Zone 2, Abuja",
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
  return {
    id: job.id,
    title: job.service,
    category: job.category || "Service",
    schedule: job.schedule,
    area: job.area || "",
    statusLabel: job.status,
    live: job.filter === "active" && job.status !== "Pending",
    eta: ACTIVE_ETA[job.status] || "In progress",
    providerName: hasProvider ? job.provider.name : "Finding a pro",
    providerInitials: hasProvider ? job.provider.initials : "…",
    hasProvider,
    stepIndex: stepForLabel(job.status),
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
    service: "Leak repair",
    category: "Plumbing",
    icon: "plumbing",
    provider: { name: "Yusuf Musa", initials: "YM", variant: "blue" },
    schedule: "Today, 2:30 PM",
    status: "Confirmed",
    filter: "active",
    budget: 2500000,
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
    budget: 1800000,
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

export const providerLeads = [
  {
    id: "lead-1",
    title: "Burst pipe under kitchen sink",
    description:
      "Water supply line burst this morning and the shut-off valve is stuck. Needs urgent repair before evening.",
    area: "Wuse Zone 2",
    city: "Abuja",
    distance_km: 1.2,
    posted: "8 mins ago",
    category: "Plumbing",
    typeLabel: "Plumbing · Emergency",
    budgetMin: 1800000,
    budgetMax: 2500000,
    duration: "About 2 hours",
  },
  {
    id: "lead-2",
    title: "Install 3 ceiling fans",
    description:
      "Three bedrooms need ceiling fans installed. Wiring and switches already in place — just mounting and testing.",
    area: "Maitama",
    city: "Abuja",
    distance_km: 3.4,
    posted: "21 mins ago",
    category: "Electrical",
    typeLabel: "Electrical · Installation",
    budgetMin: 1200000,
    budgetMax: null,
    duration: "About 90 minutes",
  },
  {
    id: "lead-3",
    title: "Deep clean — 4-bedroom flat",
    description:
      "Move-out deep clean for a furnished 4-bedroom flat. Includes kitchen, two bathrooms and balcony.",
    area: "Asokoro",
    city: "Abuja",
    distance_km: 5.1,
    posted: "40 mins ago",
    category: "Cleaning",
    typeLabel: "Cleaning · Deep clean",
    budgetMin: 4500000,
    budgetMax: null,
    duration: "About 5 hours",
  },
];

export const providerSchedule = [
  {
    time: "09:00",
    title: "AC not cooling — split unit",
    address: "14 Kumasi Crescent, Wuse Zone 2 · Ada Obi",
    status: "Confirmed",
  },
  {
    time: "14:30",
    title: "Geyser installation",
    address: "52 Usuma Street, Maitama · Ngozi Umeh",
    status: "Confirmed",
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