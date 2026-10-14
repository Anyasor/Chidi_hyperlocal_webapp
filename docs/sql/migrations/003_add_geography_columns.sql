-- ============================================================================
-- 003_add_geography_columns.sql
-- Stored generated geography(Point,4326) columns + GiST indexes.
--
-- Why: the pre-existing GiST indexes were built on the *expression*
--   ST_SetSRID(ST_MakePoint(lng, lat), 4326)   -- geometry, SRID 4326
-- but the queries filter/order with the *geography* cast
--   ST_MakePoint(lng, lat)::geography
-- PostgreSQL cannot use a geometry expression index for a geography predicate,
-- so those indexes were effectively dead weight. A stored generated column
-- gives the query planner something to index and lets ORDER BY use the
-- index-backed KNN distance operator `<->`.
--
-- This file is idempotent (IF NOT EXISTS / IF EXISTS) and is applied after
-- docs/sql/schema.sql. Phase 2 moves this into node-pg-migrate.
--
-- NOTE: a stored generated column is computed for existing rows, so
-- ADD COLUMN rewrites the table once.
-- ============================================================================

-- ---------------------------------------------------------------- users
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS location geography(Point, 4326)
  GENERATED ALWAYS AS (ST_SetSRID(ST_MakePoint(lng, lat), 4326)::geography) STORED;

CREATE INDEX IF NOT EXISTS idx_users_location_gix ON users USING GIST (location);
-- Superseded: expression index that the geography predicates can't use.
DROP INDEX IF EXISTS idx_users_location;

-- ---------------------------------------------------------------- addresses
ALTER TABLE addresses
  ADD COLUMN IF NOT EXISTS location geography(Point, 4326)
  GENERATED ALWAYS AS (ST_SetSRID(ST_MakePoint(lng, lat), 4326)::geography) STORED;

CREATE INDEX IF NOT EXISTS idx_addresses_location_gix ON addresses USING GIST (location);
DROP INDEX IF EXISTS idx_addresses_location;

-- ---------------------------------------------------------------- jobs
ALTER TABLE jobs
  ADD COLUMN IF NOT EXISTS location geography(Point, 4326)
  GENERATED ALWAYS AS (ST_SetSRID(ST_MakePoint(lng, lat), 4326)::geography) STORED;

CREATE INDEX IF NOT EXISTS idx_jobs_location_gix ON jobs USING GIST (location);
DROP INDEX IF EXISTS idx_jobs_location;

-- ============================================================================
-- Verify the planner actually uses the new indexes (run manually with a real
-- point/radius — do NOT assume a speedup until this shows an Index Scan and a
-- much lower cost/rows vs a sequential scan):
--
--   ANALYZE users; ANALYZE jobs;
--
--   EXPLAIN (ANALYZE, BUFFERS)
--   SELECT u.id
--   FROM users u
--   WHERE u.role = 'provider'
--     AND u.location IS NOT NULL
--     AND ST_DWithin(
--           u.location,
--           ST_SetSRID(ST_MakePoint(7.491302, 9.057307), 4326)::geography,
--           3000
--         )
--   ORDER BY u.location <-> ST_SetSRID(ST_MakePoint(7.491302, 9.057307), 4326)::geography
--   LIMIT 10;
--
--   EXPLAIN (ANALYZE, BUFFERS)
--   SELECT j.id
--   FROM jobs j
--   WHERE j.status = 'pending'
--     AND j.location IS NOT NULL
--     AND ST_DWithin(
--           j.location,
--           ST_SetSRID(ST_MakePoint(7.491302, 9.057307), 4326)::geography,
--           10000
--         )
--   ORDER BY j.location <-> ST_SetSRID(ST_MakePoint(7.491302, 9.057307), 4326)::geography
--   LIMIT 20;
-- ============================================================================
