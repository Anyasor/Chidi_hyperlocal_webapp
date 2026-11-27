/**
 * Idempotent service-category seed for fresh hosted databases.
 *
 * Render creates an empty Postgres database. `db:bootstrap` applies the schema,
 * but it deliberately does not insert demo users/jobs. This script inserts only
 * the active categories needed by /jobs/new, so a fresh deployment shows the
 * same booking categories as local development without polluting production
 * with sample accounts or sample jobs.
 */
import pool from "../config/db.js";

const CATEGORIES = [
  ["Plumbing", "plumbing", "Leaks, installations, repairs", 1],
  ["Electrical", "electrical", "Wiring, fixtures, faults", 2],
  ["Appliance Repair", "appliance-repair", "ACs, fridges, washing machines", 3],
  ["Carpentry", "carpentry", "Furniture, doors, repairs", 4],
  ["Painting", "painting", "Interior and exterior", 5],
  ["Cleaning", "cleaning", "Residential and deep cleaning", 6],
];

const client = await pool.connect();

try {
  let inserted = 0;
  for (const [name, slug, description, sortOrder] of CATEGORIES) {
    const { rowCount } = await client.query(
      `INSERT INTO service_categories (name, slug, description, active, sort_order)
       VALUES ($1, $2, $3, true, $4)
       ON CONFLICT DO NOTHING`,
      [name, slug, description, sortOrder]
    );
    inserted += rowCount;
  }
  console.log(`[db] service categories ready (${inserted} inserted)`);
} catch (error) {
  console.error(`[db] category seed failed: ${error.message}`);
  process.exitCode = 1;
} finally {
  client.release();
  await pool.end();
}
