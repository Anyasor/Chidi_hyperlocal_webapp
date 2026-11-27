/**
 * LocalPros · tests/dashboardHttp.test.js
 * ---------------------------------------------------------------------------
 * The customer dashboard must not invent values:
 *   * profile form validation (name / email / phone)
 *   * no card (PAN/CVV) is ever rendered — payment methods show an honest
 *     "coming soon" empty state
 *   * favourites render only from passed data (no fake ratings/names)
 *   * the DEMO_MODE banner appears only when fixtures are actually used
 *   * POST /account is CSRF-protected
 *
 * The view is rendered directly with EJS so this file needs no database.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ejs from "ejs";
import { toActiveJob } from "../config/mockData.js";
import { validateProfile } from "../controllers/accountController.js";
import { startApp, makeClient } from "./support.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const DASHBOARD_VIEW = path.join(here, "..", "views", "customer-dashboard.ejs");

const BASE_LOCALS = {
  title: "Dashboard",
  metaDescription: "test",
  csrfToken: "test-csrf-token",
  demoMode: false,
  user: {
    id: 7,
    fullName: "Ada Obi",
    firstName: "Ada",
    initials: "AO",
    email: "ada@example.com",
    role: "customer",
    roleLabel: "Customer",
    locationName: null,
  },
  jobs: [],
  conversations: [],
  activeJob: null,
  unreadTotal: 0,
  unreadNotifications: 0,
  navCounts: { activeBookings: 0, activeJobs: 0, unreadMessages: 0 },
  flash: null,
  formatNaira: (kobo) => `₦${(Number(kobo || 0) / 100).toFixed(2)}`,
  inboxTime: () => "now",
};

function renderDashboard(extra = {}) {
  return ejs.renderFile(DASHBOARD_VIEW, { ...BASE_LOCALS, ...extra });
}

/* --------------------------------------------------------- static values */

test("the profile form posts to /account with a CSRF field", async () => {
  const html = await renderDashboard();
  assert.ok(html.includes('action="/account"'), "form action");
  assert.ok(html.includes('name="_csrf"'), "csrf field");
  assert.ok(html.includes('name="email"'), "email field");
  assert.ok(html.includes("/forgot-password"), "change password links to the reset flow");
});

test("no PAN-style digits and no card data are rendered", async () => {
  const html = await renderDashboard();
  assert.ok(html.includes("coming soon"), "payment empty state is explicit");
  assert.ok(!html.includes("4821"), "old fake card number is gone");
  assert.ok(!html.includes("9034"), "second fake card number is gone");
  assert.ok(!/\b\d{13,19}\b/.test(html), "no long digit run that could be a PAN");
  assert.ok(!/\bCVV\b/i.test(html), "no CVV field");
});

test("hardcoded favourites stay gone when there is no completed job", async () => {
  const html = await renderDashboard();
  assert.ok(!html.includes("Yusuf Musa"), "no fabricated favourite");
  assert.ok(!html.includes("Chika Eze"), "no fabricated favorite");
  assert.ok(html.includes("Specialists you've booked will appear here."), "honest empty state");
});

test("a favourite with no rating never renders a star", async () => {
  const html = await renderDashboard({
    favorites: [
      {
        providerId: 3,
        name: "Yusuf Musa",
        initials: "YM",
        rating: null,
        completedJobs: 2,
        completedTogether: 3,
        category: "Plumbing",
        distanceKm: null,
        conversationId: null,
      },
    ],
  });
  assert.ok(html.includes("Yusuf Musa"), "real name from data");
  assert.ok(!html.includes("★"), "no default rating is invented");
  assert.ok(html.includes("3</b> with you"), "completed-together count is real");
  assert.ok(html.includes("Book Again"), "book-again link");
  assert.ok(!html.includes('data-chat'), "no dead Message button");
});

test("bookings and the active job show the assigned provider's phone number", async () => {
  const job = {
    id: "LP-7",
    jobId: 7,
    service: "Leak repair",
    category: "Plumbing",
    icon: "plumbing",
    provider: { name: "Yusuf Musa", initials: "YM", variant: "blue" },
    providerPhone: "0803 123 4567",
    providerTel: "tel:+2348031234567",
    schedule: "Today, 2:30 PM",
    status: "Confirmed",
    filter: "active",
    address: "14 Kumasi Crescent, Wuse Zone 2, Abuja",
    area: "Wuse Zone 2",
    budget: 2500000,
    conversationId: null,
  };
  const html = await renderDashboard({
    jobs: [job],
    activeJob: toActiveJob(job),
  });

  const dialLinks = html.match(/href="tel:\+2348031234567"/g) || [];
  assert.ok(dialLinks.length >= 2, "phone appears in bookings and the active job");
  assert.ok(html.includes("0803 123 4567"), "phone text is visible");
});

test("the full address typed on /jobs/new appears in bookings and the active job", async () => {
  const address = "14 Kumasi Crescent, Wuse Zone 2, Abuja";
  const job = {
    id: "LP-1",
    jobId: 1,
    service: "Leak repair",
    category: "Plumbing",
    icon: "plumbing",
    provider: { name: "Yusuf Musa", initials: "YM", variant: "blue" },
    schedule: "Today, 2:30 PM",
    status: "Confirmed",
    filter: "active",
    address,
    area: "Wuse Zone 2",
    budget: 2500000,
    conversationId: null,
  };
  const html = await renderDashboard({
    jobs: [job],
    activeJob: {
      id: "LP-1",
      jobId: 1,
      title: "Leak repair",
      category: "Plumbing",
      schedule: "Today, 2:30 PM",
      address,
      area: "Wuse Zone 2",
      statusLabel: "Confirmed",
      statusKey: "accepted",
      live: true,
      eta: "Your specialist is confirmed",
      providerName: "Yusuf Musa",
      providerInitials: "YM",
      hasProvider: true,
      conversationId: null,
      stepIndex: 2,
    },
  });

  assert.ok(html.includes('<th scope="col">Service address</th>'), "address column header");
  assert.ok(
    html.includes(`<td class="cell-address">${address}</td>`),
    "full typed address is rendered in the bookings table"
  );
  assert.ok(
    html.includes(`Booking #LP-1 · Today, 2:30 PM · ${address}`),
    "active job uses the full address, not just the short area label"
  );
});

test("toActiveJob keeps the full typed address instead of only the area", () => {
  const active = toActiveJob({
    id: "LP-1",
    jobId: 1,
    service: "Leak repair",
    category: "Plumbing",
    schedule: "Today, 2:30 PM",
    address: "14 Kumasi Crescent, Wuse Zone 2, Abuja",
    area: "Wuse Zone 2",
    status: "Confirmed",
    filter: "active",
    provider: { name: "Yusuf Musa", initials: "YM" },
  });

  assert.equal(active.address, "14 Kumasi Crescent, Wuse Zone 2, Abuja");
});

test("the customer active-job card keeps Call but has no Message button", async () => {
  const html = await renderDashboard({
    activeJob: {
      id: "LP-1",
      jobId: 1,
      title: "Leak repair",
      category: "Plumbing",
      schedule: "Today, 2:30 PM",
      address: "14 Kumasi Crescent, Wuse Zone 2, Abuja",
      statusLabel: "Confirmed",
      statusKey: "accepted",
      live: true,
      eta: "Your specialist is confirmed",
      providerName: "Yusuf Musa",
      providerInitials: "YM",
      hasProvider: true,
      conversationId: 55,
      stepIndex: 2,
    },
  });

  assert.ok(html.includes("data-call"), "Call button remains in the active-job card");
  assert.ok(!html.includes("/messages/55"), "no Message link in the active-job card");
  assert.ok(
    !html.includes("A conversation starts once a specialist is assigned"),
    "no disabled Message button"
  );
});

test("the customer Messages section is a WhatsApp-themed split-screen chat", async () => {
  const html = await renderDashboard({
    conversations: [
      {
        conversation_id: 9001,
        job_id: 2481,
        job_title: "Leak repair",
        job_status: "accepted",
        customer_id: 7,
        provider_id: 8,
        peer_id: 8,
        peer_name: "Yusuf Musa",
        provider_phone: "08012345678",
        wa_url: "https://wa.me/2348012345678",
        last_message_body: "I'm 10 minutes away",
        last_message_sender_id: 8,
        last_message_at_msg: new Date().toISOString(),
        unread_count: 2,
      },
    ],
    unreadTotal: 2,
  });

  assert.ok(html.includes("data-wa-chat"), "chat widget is mounted");
  assert.ok(html.includes("data-wa-contact"), "left contact list");
  assert.ok(html.includes("data-wa-feed"), "right chat window");
  assert.ok(html.includes('data-job-id="2481"'), "contact is tied to the active job");
  assert.ok(html.includes("https://wa.me/2348012345678"), "normalized wa.me fallback");

  const start = html.indexOf("data-wa-chat");
  const section = html.slice(start, html.indexOf("</section>", start));
  assert.ok(!/<script\b/i.test(section), "no inline script inside the chat section");
});

test("the chat interface stays visible when there are no conversations", async () => {
  const html = await renderDashboard();

  assert.ok(html.includes("data-wa-panel"), "chat panel is always mounted");
  assert.ok(
    !/data-wa-panel[^>]*\bhidden\b/.test(html),
    "empty state does not hide the chat UI"
  );
  assert.ok(html.includes("data-wa-input"), "composer is present");
  assert.ok(html.includes("Accept a job to start chatting"), "empty state explains next step");
  assert.match(html, /data-wa-input[^>]*disabled/, "composer is disabled with no thread");
});

/* ------------------------------------------------------------- demo mode */

test("the Demo-data banner shows only when fixtures are used", async () => {
  const clean = await renderDashboard();
  assert.ok(!clean.includes("Demo data"), "no banner on real data");

  const mocked = await renderDashboard({ usingMockData: true });
  assert.ok(mocked.includes("Demo data"), "banner when fixtures are rendered");
});

/* --------------------------------------------------- profile validation */

test("validateProfile requires a name and a valid email", () => {
  assert.ok(validateProfile({ name: "", email: "" }).errors.name);
  assert.ok(validateProfile({ name: "A", email: "a@b.co" }).errors.name);
  assert.ok(validateProfile({ name: "Ada Obi", email: "not-an-email" }).errors.email);
});

test("validateProfile normalizes and accepts a good payload", () => {
  const { errors, values } = validateProfile({
    name: "  Ada   Obi ",
    email: "  ADA@Example.COM ",
    phone: " +234 801 234 5678 ",
  });
  assert.deepEqual(errors, {});
  assert.equal(values.firstName, "Ada");
  assert.equal(values.lastName, "Obi");
  assert.equal(values.email, "ada@example.com");
  assert.equal(values.phone, "+2348012345678");
});

test("validateProfile rejects an obviously bad phone but allows blank", () => {
  assert.ok(validateProfile({ name: "Ada Obi", email: "a@b.co", phone: "123" }).errors.phone);
  assert.ok(!validateProfile({ name: "Ada Obi", email: "a@b.co", phone: "" }).errors.phone);
});

/* ------------------------------------------------------------------- CSRF */

let base;
let close;

before(async () => {
  ({ base, close } = await startApp());
});
after(async () => {
  await close();
});

test("POST /account without a CSRF token is rejected", async () => {
  const cfetch = makeClient(base);
  const res = await cfetch("/account", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: "name=Ada+Obi&email=ada%40example.com",
  });
  assert.ok([403, 401, 302].includes(res.status), `unexpected status ${res.status}`);
  assert.notEqual(res.status, 200, "must not be processed");
});

test("POST /account/deactivate without a CSRF token is rejected", async () => {
  const cfetch = makeClient(base);
  const res = await cfetch("/account/deactivate", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: "",
  });
  assert.ok([403, 401, 302].includes(res.status), `unexpected status ${res.status}`);
});
