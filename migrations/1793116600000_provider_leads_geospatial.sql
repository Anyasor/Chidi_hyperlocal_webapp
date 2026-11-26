-- Up Migration

CREATE EXTENSION IF NOT EXISTS postgis;

-- Create providers table as a view/alias over users for compatibility if needed
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'providers') THEN
    CREATE TABLE providers (
      id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      lat DOUBLE PRECISION,
      lng DOUBLE PRECISION,
      location geography(Point, 4326),
      service_radius_km NUMERIC(6,2) DEFAULT 10.00,
      service_radius_meters INTEGER DEFAULT 10000,
      is_online BOOLEAN DEFAULT true
    );
    -- Populate from users
    INSERT INTO providers (id, lat, lng, service_radius_km, service_radius_meters, is_online)
    SELECT id, lat, lng, COALESCE(service_radius_km, 10), COALESCE((service_radius_km * 1000)::int, 10000), true
    FROM users WHERE role = 'provider'
    ON CONFLICT (id) DO NOTHING;
  ELSE
    -- Ensure columns exist
    ALTER TABLE providers ADD COLUMN IF NOT EXISTS lat DOUBLE PRECISION;
    ALTER TABLE providers ADD COLUMN IF NOT EXISTS lng DOUBLE PRECISION;
    ALTER TABLE providers ADD COLUMN IF NOT EXISTS location geography(Point, 4326);
    ALTER TABLE providers ADD COLUMN IF NOT EXISTS service_radius_km NUMERIC(6,2) DEFAULT 10.00;
    ALTER TABLE providers ADD COLUMN IF NOT EXISTS service_radius_meters INTEGER DEFAULT 10000;
    ALTER TABLE providers ADD COLUMN IF NOT EXISTS is_online BOOLEAN DEFAULT true;
  END IF;
END $$;

-- Create services table alias to service_categories if needed
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'services') THEN
    CREATE TABLE services (
      id INTEGER PRIMARY KEY REFERENCES service_categories(id) ON DELETE CASCADE,
      name VARCHAR(100),
      category_id INTEGER
    );
    INSERT INTO services (id, name, category_id)
    SELECT id, name, id FROM service_categories
    ON CONFLICT (id) DO NOTHING;
  END IF;
END $$;

-- Ensure jobs.service_id references properly and exists
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns WHERE table_name = 'jobs' AND column_name = 'service_id'
  ) THEN
    ALTER TABLE jobs ADD COLUMN service_id INTEGER;
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'jobs' AND column_name = 'category_id') THEN
      UPDATE jobs SET service_id = category_id WHERE service_id IS NULL;
    END IF;
  END IF;
END $$;

-- Ensure provider_services has service_id column for compatibility
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns WHERE table_name = 'provider_services' AND column_name = 'service_id'
  ) THEN
    ALTER TABLE provider_services ADD COLUMN service_id INTEGER;
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'provider_services' AND column_name = 'category_id') THEN
      UPDATE provider_services SET service_id = category_id WHERE service_id IS NULL;
    END IF;
  END IF;
END $$;

-- Ensure p.is_online exists on providers/users
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns WHERE table_name = 'users' AND column_name = 'is_online'
  ) THEN
    ALTER TABLE users ADD COLUMN is_online BOOLEAN DEFAULT true;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns WHERE table_name = 'providers' AND column_name = 'is_online'
  ) THEN
    ALTER TABLE providers ADD COLUMN is_online BOOLEAN DEFAULT true;
  END IF;
END $$;

-- Ensure service_radius_meters
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns WHERE table_name = 'users' AND column_name = 'service_radius_meters'
  ) THEN
    ALTER TABLE users ADD COLUMN service_radius_meters INTEGER;
    UPDATE users SET service_radius_meters = COALESCE((service_radius_km * 1000)::int, 10000) WHERE service_radius_meters IS NULL;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns WHERE table_name = 'providers' AND column_name = 'service_radius_meters'
  ) THEN
    ALTER TABLE providers ADD COLUMN service_radius_meters INTEGER DEFAULT 10000;
    UPDATE providers SET service_radius_meters = COALESCE((service_radius_km * 1000)::int, 10000) WHERE service_radius_meters IS NULL;
  END IF;
END $$;

-- Populate provider locations. `providers.location` is a regular column in the
-- table created above, so it can be updated directly. `users.location` is a
-- STORED GENERATED column (see schema.sql / 003_add_geography_columns.sql) and
-- is therefore already derived from users.lng/lat — attempting to UPDATE it
-- fails with "column location can only be updated to DEFAULT".
UPDATE providers p
SET location = ST_SetSRID(ST_MakePoint(p.lng, p.lat), 4326)::geography
WHERE (p.location IS NULL AND p.lat IS NOT NULL AND p.lng IS NOT NULL);

-- Down Migration

DROP TABLE IF EXISTS services CASCADE;
DROP TABLE IF EXISTS providers CASCADE;
ALTER TABLE users DROP COLUMN IF EXISTS is_online;
ALTER TABLE users DROP COLUMN IF EXISTS service_radius_meters;
ALTER TABLE jobs DROP COLUMN IF EXISTS service_id;
ALTER TABLE provider_services DROP COLUMN IF EXISTS service_id;
