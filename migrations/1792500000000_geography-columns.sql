-- LocalPros · generated geography columns + GiST indexes
-- ---------------------------------------------------------------------------
-- `docs/sql/schema.sql` defines a stored generated `location geography(Point,4326)`
-- on users, addresses and jobs, and `docs/sql/migrations/003` could add it to an
-- existing database. Databases created before that column existed (or set up
-- without running 003) are missing it, which makes every PostGIS feed query fail
-- with `column p.location does not exist` — the provider dashboard then renders
-- the "Something went wrong" page.
--
-- Phase 2 of 003: ship the same idempotent DDL as a node-pg-migrate migration so
-- `npm run migrate:up` is enough to bring ANY database to the expected schema.

-- Up Migration

-- ---------------------------------------------------------------- users
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS location geography(Point, 4326)
  GENERATED ALWAYS AS (ST_SetSRID(ST_MakePoint(lng, lat), 4326)::geography) STORED;

CREATE INDEX IF NOT EXISTS idx_users_location_gix ON users USING GIST (location);
-- Superseded: expression index that geography predicates cannot use.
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

-- Down Migration

DROP INDEX IF EXISTS idx_jobs_location_gix;
ALTER TABLE jobs DROP COLUMN IF EXISTS location;

DROP INDEX IF EXISTS idx_addresses_location_gix;
ALTER TABLE addresses DROP COLUMN IF EXISTS location;

DROP INDEX IF EXISTS idx_users_location_gix;
ALTER TABLE users DROP COLUMN IF EXISTS location;
