/**
 * LocalPros · tests/integration/callLogs.test.js
 * ---------------------------------------------------------------------------
 * Verifies the call_logs migration really applies against the PostGIS test DB
 * and that its state/type checks match what callSignaling.js writes.
 */
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import {
  probeAvailability,
  setupTestDatabase,
  teardownTestDatabase,
  withTestDb,
} from "./helpers/db.mjs";

const availability = await probeAvailability();
const skip = availability.ok
  ? false
  : `PostGIS test database unavailable (${availability.reason}).`;

describe("call_logs", { skip }, () => {
  before(async () => {
    await setupTestDatabase();
  });

  after(async () => {
    await teardownTestDatabase();
  });

  it("exists with the required columns and defaults", async () => {
    await withTestDb(async (client) => {
      const columns = await client.query(
        `select column_name from information_schema.columns
          where table_schema='public' and table_name='call_logs'
          order by ordinal_position`
      );
      assert.deepEqual(
        columns.rows.map((row) => row.column_name),
        [
          "id",
          "booking_id",
          "caller_id",
          "receiver_id",
          "call_type",
          "status",
          "started_at",
          "ended_at",
        ]
      );
    });
  });

  it("accepts every signaling state and rejects unknown values", async () => {
    await withTestDb(async (client) => {
      const job = await client.query("select id from jobs order by id limit 1");
      const users = await client.query("select id from users order by id limit 2");
      const bookingId = job.rows[0].id;
      const callerId = users.rows[0].id;
      const receiverId = users.rows[1].id;

      for (const status of [
        "initiated",
        "accepted",
        "declined",
        "missed",
        "completed",
      ]) {
        const { rows } = await client.query(
          `insert into call_logs
             (booking_id, caller_id, receiver_id, call_type, status)
           values ($1, $2, $3, 'voice', $4)
           returning id, started_at, ended_at`,
          [bookingId, callerId, receiverId, status]
        );
        assert.ok(rows[0].id);
        assert.ok(rows[0].started_at, "started_at defaults to NOW()");
        assert.equal(rows[0].ended_at, null);
      }

      await assert.rejects(
        client.query(
          `insert into call_logs
             (booking_id, caller_id, receiver_id, call_type, status)
           values ($1, $2, $3, 'screen', 'initiated')`,
          [bookingId, callerId, receiverId]
        ),
        { code: "23514" }
      );

      await assert.rejects(
        client.query(
          `insert into call_logs
             (booking_id, caller_id, receiver_id, call_type, status)
           values ($1, $2, $3, 'voice', 'unknown')`,
          [bookingId, callerId, receiverId]
        ),
        { code: "23514" }
      );
    });
  });
});
