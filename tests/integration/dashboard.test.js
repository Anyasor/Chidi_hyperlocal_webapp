/**
 * LocalPros · tests/integration/dashboard.test.js
 * ---------------------------------------------------------------------------
 * Integration coverage for the customer-dashboard data layer against a real
 * PostGIS database:
 *   * nav counts (active bookings + unread messages) match the DB and are
 *     scoped to one user
 *   * unread notification count is real
 *   * favourite specialists only include providers the customer COMPLETED a
 *     job with — no invented ratings/reviews
 *   * account profile update + email uniqueness
 *   * soft deactivation + "deactivated accounts cannot log in"
 */
import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcrypt";
import { setupTestDatabase, teardownTestDatabase, createTestPool } from "./helpers/db.mjs";
import { verifyLocalCredentials } from "../../services/authService.js";
import {
  getNavCounts,
  getUnreadNotificationCount,
  listFavoriteSpecialists,
  listCustomerAddresses,
  getUserProfile,
  formatAddressLabel,
} from "../../services/dashboardService.js";
import {
  emailTaken,
  updateProfile,
  deactivateUser,
  setDefaultAddress,
} from "../../services/accountService.js";
import { ensureConversation, addMessage } from "../../services/conversationService.js";

let pool;
let customerId;
let providerId;
let otherProviderId;

before(async () => {
  await setupTestDatabase();
  pool = createTestPool();

  customerId = (
    await pool.query("select id from users where email = 'ada@example.com'")
  ).rows[0].id;
  providerId = (
    await pool.query("select id from users where email = 'yusuf@example.com'")
  ).rows[0].id;

  otherProviderId = (
    await pool.query(
      `insert into users (first_name, last_name, email, role)
       values ('Bola','Second','bola.provider@example.com','provider')
       on conflict (email) do update set first_name = excluded.first_name
       returning id`
    )
  ).rows[0].id;
});

after(async () => {
  if (pool) await pool.end();
  await teardownTestDatabase();
});

beforeEach(async () => {
  await pool.query("delete from messages");
  await pool.query("delete from conversations");
  await pool.query("delete from notifications");
  await pool.query("delete from jobs");
});

/** Insert a job for the customer in a given status. */
async function seedJob({ status = "pending", provider = null, customer = customerId, category = "plumbing" } = {}) {
  const res = await pool.query(
    `insert into jobs (customer_id, provider_id, category_id, title, status)
       select $1, $2, c.id, 'Dashboard-test job ' || floor(random() * 1000000)::int, $3::job_status
       from service_categories c where c.slug = $4
       returning id`,
    [customer, provider, status, category]
  );
  return res.rows[0].id;
}

describe("dashboardService", () => {
  it("getNavCounts counts only this customer's unfinished jobs", async () => {
    await seedJob({ status: "pending" });
    await seedJob({ status: "accepted", provider: providerId });
    await seedJob({ status: "in_progress", provider: providerId });
    await seedJob({ status: "completed", provider: providerId });
    await seedJob({ status: "canceled" });

    // A second customer's jobs must never leak into this count.
    const otherCustomer = (
      await pool.query(
        `insert into users (first_name, last_name, email, role)
         values ('Chidi','Other','chidi.customer@example.com','customer')
         on conflict (email) do update set first_name = excluded.first_name
         returning id`
      )
    ).rows[0].id;
    await seedJob({ customer: otherCustomer, status: "pending" });

    const counts = await getNavCounts(customerId, pool);
    assert.equal(counts.activeBookings, 3, "pending + accepted + in_progress");
  });

  it("getNavCounts unread messages exclude the user's own sends", async () => {
    const jobId = await seedJob({ status: "accepted", provider: providerId });
    const convo = await ensureConversation(pool, jobId);

    await addMessage(pool, convo.id, providerId, "on my way");
    await addMessage(pool, convo.id, providerId, "5 minutes out");
    await addMessage(pool, convo.id, customerId, "thanks!");

    const counts = await getNavCounts(customerId, pool);
    assert.equal(counts.unreadMessages, 2, "only the peer's messages are unread");

    const providerCounts = await getNavCounts(providerId, pool);
    assert.equal(providerCounts.unreadMessages, 1, "provider sees the customer's one");
  });

  it("getUnreadNotificationCount counts unread rows for one user only", async () => {
    await pool.query(
      `insert into notifications (user_id, title) values
         ($1, 'n1'), ($1, 'n2')`,
      [customerId]
    );
    await pool.query(
      `insert into notifications (user_id, title, read_at)
       values ($1, 'read', now())`,
      [customerId]
    );
    await pool.query(
      `insert into notifications (user_id, title) values ($1, 'other')`,
      [providerId]
    );

    assert.equal(await getUnreadNotificationCount(customerId, pool), 2);
    assert.equal(await getUnreadNotificationCount(providerId, pool), 1);
  });

  it("listFavoriteSpecialists only includes providers from completed jobs", async () => {
    // A completed job with the favourite provider.
    await pool.query(
      `insert into jobs (customer_id, provider_id, category_id, title, status, completed_at)
       select $1, $2, c.id, 'Fixed the sink', 'completed', now()
       from service_categories c where c.slug = 'plumbing'`,
      [customerId, providerId]
    );
    // Still-open work with another provider must be excluded.
    await seedJob({ status: "accepted", provider: otherProviderId, category: "electrical" });

    const favorites = await listFavoriteSpecialists(customerId, pool);

    assert.equal(favorites.length, 1, "only the completed-job provider appears");
    assert.equal(favorites[0].providerId, providerId);
    assert.equal(favorites[0].completedTogether, 1);
    // Yusuf's real total (seed gives him none) — never invented.
    assert.equal(favorites[0].completedJobs, 1);
    // Rating is only surfaced when the provider actually has one.
    assert.ok(favorites[0].rating === null || typeof favorites[0].rating === "number");
  });

  it("listFavoriteSpecialists never invents a rating for a zero-rated provider", async () => {
    await pool.query("update users set rating = 0 where id = $1", [providerId]);
    await pool.query(
      `insert into jobs (customer_id, provider_id, category_id, title, status, completed_at)
       select $1, $2, c.id, 'Fixed the sink', 'completed', now()
       from service_categories c where c.slug = 'plumbing'`,
      [customerId, providerId]
    );

    const [fav] = await listFavoriteSpecialists(customerId, pool);
    assert.equal(fav.rating, null, "no fabricated 5.0");
  });

  it("listCustomerAddresses lists the customer's own addresses, default first", async () => {
    const rows = await listCustomerAddresses(customerId, pool);
    assert.ok(rows.length >= 1);
    assert.ok(rows.every((a) => a.is_default === true || a.is_default === false));
    if (rows.length > 1) {
      assert.equal(rows[0].is_default, true, "default address sorts first");
    }
  });

  it("formatAddressLabel only uses real address parts", () => {
    assert.equal(formatAddressLabel({ address_line1: "12 Aminu", city: "Abuja" }), "12 Aminu, Abuja");
    assert.equal(formatAddressLabel({ address_line1: "Abuja", city: "Abuja" }), "Abuja");
    assert.equal(formatAddressLabel(null), null);
  });
});

describe("accountService", () => {
  it("emailTaken is case-insensitive and excludes the current user", async () => {
    assert.equal(await emailTaken("ADA@example.com", null, pool), true);
    assert.equal(await emailTaken("ada@example.com", customerId, pool), false, "own email ok");
    assert.equal(await emailTaken("nobody@example.com", null, pool), false);
  });

  it("updateProfile persists real values and rejects nothing without validation", async () => {
    const original = await getUserProfile(customerId, pool);
    const updated = await updateProfile(
      customerId,
      { firstName: "Ada", lastName: "Obi", email: "ada@example.com", phone: "+2348000000000" },
      pool
    );

    assert.equal(updated.id, customerId);
    assert.equal(updated.phone, "+2348000000000");
    // restore
    await updateProfile(
      customerId,
      { firstName: original.first_name, lastName: original.last_name, email: original.email, phone: original.phone },
      pool
    );
  });

  it("deactivateUser is a soft delete (row is kept) and is idempotent", async () => {
    const email = "soft.delete@example.com";
    const { rows } = await pool.query(
      `insert into users (first_name, last_name, email, role, password_hash)
       values ('Soft','Delete',$1,'customer',$2)
       on conflict (email) do update set deactivated_at = null, password_hash = excluded.password_hash
       returning id`,
      [email, await bcrypt.hash("secret-password", 10)]
    );
    const userId = rows[0].id;

    const first = await deactivateUser(userId, pool);
    assert.ok(first && first.deactivated_at, "stamped");
    const second = await deactivateUser(userId, pool);
    assert.equal(second, null, "already deactivated → no second stamp");

    const still = await pool.query("select deactivated_at from users where id = $1", [userId]);
    assert.ok(still.rows[0], "row is kept, not hard-deleted");
    assert.ok(still.rows[0].deactivated_at, "still marked");
  });

  it("setDefaultAddress only accepts the customer's own address", async () => {
    const own = await pool.query(
      `insert into addresses (customer_id, address_line1, city, is_default)
       values ($1, '1 Test Way', 'Abuja', false) returning id`,
      [customerId]
    );
    const addressId = own.rows[0].id;

    const saved = await setDefaultAddress(customerId, addressId, pool);
    assert.equal(saved, addressId);
    const check = await pool.query("select is_default from addresses where id = $1", [addressId]);
    assert.equal(check.rows[0].is_default, true);

    assert.equal(await setDefaultAddress(otherProviderId, addressId, pool), null, "not theirs");

    await pool.query("delete from addresses where id = $1", [addressId]);
  });

  it("deactivated accounts cannot authenticate", async () => {
    const email = "locked.out@example.com";
    const password = "correct-horse-battery";
    const { rows } = await pool.query(
      `insert into users (first_name, last_name, email, role, password_hash, deactivated_at)
       values ('Locked','Out',$1,'customer',$2, now())
       on conflict (email) do update
         set password_hash = excluded.password_hash,
             deactivated_at = excluded.deactivated_at
       returning id`,
      [email, await bcrypt.hash(password, 10)]
    );

    const blocked = await verifyLocalCredentials(email, password, pool);
    assert.equal(blocked.ok, false);
    assert.match(blocked.message, /deactivated/i);

    // An active peer with the same password still signs in.
    await pool.query("update users set deactivated_at = null where id = $1", [rows[0].id]);
    const allowed = await verifyLocalCredentials(email, password, pool);
    assert.equal(allowed.ok, true);

    // Wrong password stays rejected.
    const wrong = await verifyLocalCredentials(email, "nope", pool);
    assert.equal(wrong.ok, false);
  });
});
