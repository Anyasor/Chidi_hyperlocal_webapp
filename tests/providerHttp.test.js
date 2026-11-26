/**
 * LocalPros · tests/providerHttp.test.js
 * ---------------------------------------------------------------------------
 * The provider dashboard must be honest and privacy-safe (checked):
 *   * leads show the customer's FIRST NAME only — never the address;
 *   * a preferred lead ("Requested for you") is visually flagged;
 *   * the setup prompt appears exactly when the feed cannot match jobs;
 *   * stats claim only what exists (no invented rating/earnings);
 *   * active-job actions are real endpoints, not client-only steppers;
 *   * the DEMO_MODE banner appears only when fixtures are rendered.
 *
 * The view is rendered directly with EJS, so no database is required.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ejs from "ejs";
import { validateServiceArea } from "../controllers/providerController.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const VIEW = path.join(here, "..", "views", "provider-dashboard.ejs");

const LEAD = {
  id: "job-101",
  jobId: 101,
  title: "Leaking kitchen tap",
  description: "The tap under the kitchen sink drips constantly.",
  customerFirstName: "Ada",
  category: "Plumbing",
  categorySlug: "plumbing",
  typeLabel: "Plumbing job",
  distance_km: "2.3",
  posted: "5 min ago",
  budgetMin: 1_500_000,
  budgetMax: 2_500_000,
  duration: "Flexible",
  requestedForYou: false,
};

const PREFERRED_LEAD = {
  ...LEAD,
  id: "job-102",
  jobId: 102,
  title: "Requested bathroom repair",
  requestedForYou: true,
};

const SCHEDULE = [
  {
    jobId: 201,
    time: "14:30",
    title: "Fix bathroom sink",
    address: "12 Secret Street, Wuse",
    customerName: "Ada Obi",
    customerPhone: "0803 123 4567",
    customerTel: "tel:+2348031234567",
    category: "Plumbing",
    statusLabel: "Confirmed",
    statusPill: "pill pill--confirmed",
    statusKey: "accepted",
    inProgress: false,
    conversationId: 55,
    note: null,
    noteLabel: "",
    lat: 9.063,
    lng: 7.484,
  },
];

const BASE_LOCALS = {
  title: "Provider Dashboard — LocalPros",
  metaDescription: "test",
  styles: ["dashboard.css"],
  scripts: ["/js/core.js", "/js/dashboard.js"],
  csrfToken: "test-csrf-token",
  demoMode: false,
  user: {
    id: 3,
    fullName: "Yusuf Musa",
    firstName: "Yusuf",
    initials: "YM",
    email: "yusuf@example.com",
    role: "provider",
    roleLabel: "Provider",
    locationName: "Wuse, Abuja",
  },
  leads: [],
  schedule: [],
  stats: { completed: 4, active: 1, accepted: 6, declined: 2, acceptanceRate: 75 },
  services: [{ category_id: 1, name: "Plumbing", slug: "plumbing" }],
  allCategories: [
    { id: 1, name: "Plumbing", slug: "plumbing" },
    { id: 2, name: "Electrical", slug: "electrical" },
  ],
  serviceArea: { lat: 9.063, lng: 7.484, radiusKm: 15, hasLocation: true },
  needsSetup: false,
  profile: {
    strength: 75,
    verified: true,
    checks: [
      { label: "Service area set", done: true },
      { label: "Services offered", done: true },
      { label: "Phone number on file", done: false },
      { label: "Identity verified", done: true },
    ],
  },
  formatBudget: () => "₦15,000 – ₦25,000",
  conversations: [],
  unreadTotal: 0,
  unreadNotifications: 0,
  navCounts: { activeBookings: 0, activeJobs: 1, unreadMessages: 0 },
  flash: null,
  inboxTime: () => "now",
};

function render(extra = {}) {
  return ejs.renderFile(VIEW, { ...BASE_LOCALS, ...extra });
}

/* -------------------------------------------------------------- lead cards */

test("a lead shows the customer's first name and never the address", async () => {
  const html = await render({ leads: [LEAD], schedule: SCHEDULE });

  assert.ok(html.includes("Leaking kitchen tap"), "lead title");
  assert.ok(html.includes("Ada"), "customer first name");

  const feed = html.slice(html.indexOf('id="lead-feed"'), html.indexOf('id="leads-empty"'));
  assert.ok(feed.length > 0, "lead feed rendered");
  assert.ok(feed.includes("Ada"), "first name inside the lead");
  assert.ok(!feed.includes("Ada Obi"), "no full customer name pre-accept");
  assert.ok(!feed.includes("12 Secret Street"), "the accepted-job address must not leak into a lead");
  assert.ok(!feed.includes("data-address"), "no address attribute on a lead card");
});

test("a preferred lead is flagged as requested for you", async () => {
  const html = await render({ leads: [PREFERRED_LEAD] });
  assert.ok(html.includes("lead-card--preferred"), "preferred class");
  assert.ok(html.includes("Requested for you"), "visible flag");
});

test("a normal lead is not flagged as preferred", async () => {
  const html = await render({ leads: [LEAD] });
  assert.ok(!html.includes("lead-card--preferred"), "no preferred class");
  assert.ok(!html.includes("Requested for you"), "no preferred flag");
});

test("lead filters come from the services the provider actually offers", async () => {
  const html = await render({ leads: [LEAD] });
  assert.ok(html.includes('data-lead-filter="all"'), "all tab");
  assert.ok(html.includes('data-lead-filter="Plumbing"'), "offered service tab");
  assert.ok(!html.includes('data-lead-filter="Electrical"'), "unoffered service is not a filter");
});

/* ------------------------------------------------------------- setup prompt */

test("the setup prompt appears when the feed cannot match jobs", async () => {
  const html = await render({ needsSetup: true, serviceArea: { lat: null, lng: null, radiusKm: 10, hasLocation: false } });
  assert.ok(html.includes("Finish setup to receive leads"), "setup card");
  assert.ok(html.includes("Set up now"), "call to action");
});

test("the setup prompt is absent when the provider is configured", async () => {
  const html = await render({ needsSetup: false });
  assert.ok(!html.includes("Finish setup to receive leads"), "no setup card");
});

/* --------------------------------------------------------------- honest stats */

test("stats never invent a rating or a wallet balance", async () => {
  const html = await render();
  assert.ok(html.includes("Jobs completed"), "real completed count label");
  assert.ok(html.includes("Not available yet"), "rating is explicitly unavailable");
  assert.ok(html.includes("Earnings are not available yet"), "no fake earnings");
  assert.ok(!html.includes("₦85,000"), "legacy fake wallet amount is gone");
  assert.ok(!html.includes("payment released"), "no fake payment promise in the UI");
});

test("acceptance rate is shown only when there is a real denominator", async () => {
  const none = await render({
    stats: { completed: 0, active: 0, accepted: 0, declined: 0, acceptanceRate: null },
  });
  assert.ok(none.includes("Accept or decline a lead to track this"), "honest empty rate");

  const real = await render({
    stats: { completed: 1, active: 0, accepted: 3, declined: 1, acceptanceRate: 75 },
  });
  assert.ok(real.includes("75%"), "real percentage");
  assert.ok(real.includes("3 accepted · 1 declined"), "real breakdown");
});

/* ------------------------------------------------------------ active actions */

test("active jobs use real server endpoints, not a client-only stepper", async () => {
  const html = await render({ schedule: SCHEDULE });

  assert.ok(html.includes('data-status-to="in_progress"'), "start job posts a status");
  assert.ok(html.includes('data-milestone="on_the_way"'), "en-route milestone");
  assert.ok(html.includes('data-milestone="arrived"'), "arrived milestone");
  assert.ok(!html.includes("/messages/55"), "no Message button in active jobs");
  assert.ok(html.includes("12 Secret Street"), "address is revealed post-accept");
  assert.ok(html.includes("maps/dir/?api=1"), "Navigate is a real maps link");
  assert.ok(html.includes("data-delete-job"), "every active job has a Delete action");
  assert.ok(!html.includes("payment released"), "completion makes no payment claim");
});

test("an active job shows the customer's phone number under the job", async () => {
  const html = await render({ schedule: SCHEDULE });
  assert.ok(html.includes("0803 123 4567"), "customer phone is visible");
  assert.ok(html.includes('href="tel:+2348031234567"'), "phone is a dialable link");
});

test("an in-progress job offers Complete, not Start", async () => {
  const html = await render({
    schedule: [{ ...SCHEDULE[0], statusKey: "in_progress", statusLabel: "In Progress", statusPill: "pill pill--info", inProgress: true }],
  });
  assert.ok(html.includes('data-status-to="completed"'), "complete action");
  assert.ok(!html.includes('data-status-to="in_progress"'), "no start action");
});

test("a typed address with no GPS pin still has a working Navigate link", async () => {
  const address = "14 Kumasi Crescent, Wuse Zone 2, Abuja";
  const html = await render({
    schedule: [{ ...SCHEDULE[0], address, lat: null, lng: null }],
  });

  const expectedHref =
    "https://www.google.com/maps/dir/?api=1&amp;destination=" + encodeURIComponent(address);
  assert.ok(html.includes("maps/dir/?api=1"), "Navigate link is rendered");
  assert.ok(html.includes(encodeURIComponent(address)), "Navigate uses the exact typed address");
  assert.ok(!html.includes("Customer location is not available yet"), "button is not disabled");
});

test("the provider Messages section is the same WhatsApp-themed chat widget", async () => {
  const html = await render({
    conversations: [
      {
        conversation_id: 9001,
        job_id: 2490,
        job_title: "AC not cooling",
        job_status: "accepted",
        customer_id: 7,
        provider_id: 3,
        peer_id: 7,
        peer_name: "Ada Obi",
        customer_phone: "08012345678",
        wa_url: "https://wa.me/2348012345678",
        last_message_body: "Please come before 5pm",
        last_message_sender_id: 7,
        last_message_at_msg: new Date().toISOString(),
        unread_count: 1,
      },
    ],
    unreadTotal: 1,
  });

  assert.ok(html.includes("data-wa-chat"), "shared partial is rendered");
  assert.ok(html.includes('href="#messages"'), "sidebar link scrolls to the on-page chat");
  assert.ok(!html.includes('href="/messages"'), "sidebar link no longer opens /messages");
  assert.ok(html.includes("Ada Obi"), "customer is the peer for a provider");
  assert.ok(html.includes("https://wa.me/2348012345678"), "customer wa.me link");
  assert.ok(html.includes("data-current-role=\"provider\""), "role drives peer resolution");

  const start = html.indexOf("data-wa-chat");
  const section = html.slice(start, html.indexOf("</section>", start));
  assert.ok(!/<script\b/i.test(section), "no inline script in the provider chat section");
});

/* ------------------------------------------------------------- service area */

test("the service-area form posts coordinates, radius and services with CSRF", async () => {
  const html = await render();
  assert.ok(html.includes('action="/provider/service-area"'), "form action");
  assert.ok(html.includes('name="_csrf"'), "csrf field");
  assert.ok(html.includes('name="lat"'), "latitude field");
  assert.ok(html.includes('name="lng"'), "longitude field");
  assert.ok(html.includes('name="radius"'), "radius field");
  assert.ok(html.includes('name="categoryIds"'), "services field");
  assert.match(html, /name="categoryIds" value="1"[\s\S]{0,48}checked/, "offered service is pre-checked");
  assert.ok(!html.includes('value="2" checked'), "unoffered service is not pre-checked");
});

/* ------------------------------------------------------------------ demo mode */

test("the Demo-data banner shows only when fixtures are rendered", async () => {
  const real = await render();
  assert.ok(!real.includes("Demo data"), "no banner on real data");

  const mocked = await render({ usingMockData: true });
  assert.ok(mocked.includes("Demo data"), "banner when fixtures are rendered");
});

test("the page-level mock flag uses data-mock, never data-demo on <body>", async () => {
  const mocked = await render({ usingMockData: true });
  assert.match(mocked, /data-mock="true"/, "body carries the mock flag");
  // A `data-demo` attribute on <body> would be picked up by the generic
  // placeholder-click handler in dashboard.js, which calls preventDefault()
  // on every click and kills forms — including Log out.
  assert.ok(!/data-demo=/.test(mocked), "body must not carry data-demo");

  const real = await render();
  assert.match(real, /data-mock="false"/);
});

/* ---------------------------------------------------------- form validation */

test("the provider sidebar renders a CSRF-protected logout form", async () => {
  const html = await render();
  const start = html.indexOf('class="sidebar-logout"');
  assert.ok(start > -1, "sidebar logout form rendered");

  const form = html.slice(start, start + 600);
  assert.ok(form.includes('action="/logout"'), "posts to /logout");
  assert.ok(form.includes('method="post"'), "POST only");
  assert.ok(form.includes('name="_csrf"'), "carries the CSRF token");
  assert.ok(/Log out\s*<\/button>/.test(form), "has a visible Log out button");
});

test("validateServiceArea requires valid coordinates", () => {
  const bad = validateServiceArea({ lat: "abc", lng: "999", radius: 10, categoryIds: ["1"] });
  assert.ok(bad.errors.lat);
  assert.ok(bad.errors.lng);

  const good = validateServiceArea({ lat: "9.06", lng: "7.48", radius: "15", categoryIds: ["1"] });
  assert.deepEqual(good.errors, {});
  assert.equal(good.values.radiusKm, 15);
  assert.deepEqual(good.values.categoryIds, [1]);
});

test("validateServiceArea requires at least one service and a sane radius", () => {
  assert.ok(validateServiceArea({ lat: 9, lng: 7, radius: 10, categoryIds: [] }).errors.categoryIds);
  assert.ok(validateServiceArea({ lat: 9, lng: 7, radius: 0, categoryIds: ["1"] }).errors.radius);
  assert.ok(validateServiceArea({ lat: 9, lng: 7, radius: 101, categoryIds: ["1"] }).errors.radius);
});

test("validateServiceArea rejects services that do not exist", () => {
  const { errors } = validateServiceArea(
    { lat: 9, lng: 7, radius: 10, categoryIds: ["1", "99"] },
    { validCategoryIds: [1, 2] }
  );
  assert.ok(errors.categoryIds);
});
