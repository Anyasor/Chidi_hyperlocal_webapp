/**
 * Idempotent baseline-schema bootstrap for fresh hosted databases.
 *
 * The numbered migrations assume the tables in docs/sql/schema.sql already
 * exist. Render creates an empty Postgres database, so the web service applies
 * this once before running migrations. Existing databases are untouched.
 */
import { readFile } from "node:fs/promises";
import pool from "../config/db.js";

const client = await pool.connect();

try {
  const { rows } = await client.query(
    "SELECT to_regclass('public.service_categories') AS existing"
  );

  if (rows[0]?.existing) {
    console.log("[db] baseline schema already present");
  } else {
    const sql = await readFile(
      new URL("../docs/sql/schema.sql", import.meta.url),
      "utf8"
    );
    await client.query(sql);
    console.log("[db] baseline schema applied");
  }
} catch (error) {
  console.error(`[db] baseline bootstrap failed: ${error.message}`);
  process.exitCode = 1;
} finally {
  client.release();
  await pool.end();
}
