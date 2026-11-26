-- Up Migration

-- Ensure PostGIS extension
CREATE EXTENSION IF NOT EXISTS postgis;

-- Add support for service_id as an alias to category_id if not present
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'jobs' AND column_name = 'service_id'
  ) THEN
    ALTER TABLE jobs ADD COLUMN service_id INTEGER;
    -- Try to populate from category_id if it exists
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_name = 'jobs' AND column_name = 'category_id'
    ) THEN
      UPDATE jobs SET service_id = category_id WHERE service_id IS NULL;
    END IF;
    -- Add FK if services table exists, else try service_categories
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'services') THEN
      ALTER TABLE jobs ADD CONSTRAINT jobs_service_id_fkey FOREIGN KEY (service_id) REFERENCES services(id) ON DELETE RESTRICT;
    ELSIF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'service_categories') THEN
      ALTER TABLE jobs ADD CONSTRAINT jobs_service_id_fkey FOREIGN KEY (service_id) REFERENCES service_categories(id) ON DELETE RESTRICT;
    END IF;
  END IF;
END $$;

-- Ensure location as GEOMETRY(Point, 4326) exists (in addition to geography)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'jobs' AND column_name = 'location_geom'
  ) THEN
    ALTER TABLE jobs ADD COLUMN location_geom GEOMETRY(Point, 4326);
  END IF;
  -- Populate from lat/lng if available
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'jobs' AND column_name = 'lat'
  ) AND EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'jobs' AND column_name = 'lng'
  ) THEN
    UPDATE jobs SET location_geom = ST_SetSRID(ST_MakePoint(lng, lat), 4326)
    WHERE location_geom IS NULL AND lat IS NOT NULL AND lng IS NOT NULL;
  END IF;
  -- Also add a generic 'location' geometry column if someone expects geometry type
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'jobs' AND column_name = 'location'
  ) THEN
    ALTER TABLE jobs ADD COLUMN location GEOMETRY(Point, 4326);
    UPDATE jobs SET location = location_geom WHERE location IS NULL AND location_geom IS NOT NULL;
  ELSIF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'jobs' AND column_name = 'location' AND data_type != 'USER-DEFINED'
  ) THEN
    -- If it's not postgis geometry, try to convert/add
    BEGIN
      -- Try to cast/populate
      UPDATE jobs SET location = ST_SetSRID(ST_MakePoint(lng, lat), 4326)
      WHERE (location IS NULL OR location::text = '') AND lat IS NOT NULL AND lng IS NOT NULL AND EXISTS (
        SELECT 1 FROM information_schema.columns WHERE table_name = 'jobs' AND column_name = 'lng'
      );
    EXCEPTION WHEN OTHERS THEN
      -- Ignore
    END;
  END IF;
END $$;

-- Ensure created_at and updated_at exist
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'jobs' AND column_name = 'created_at'
  ) THEN
    ALTER TABLE jobs ADD COLUMN created_at TIMESTAMP DEFAULT NOW();
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'jobs' AND column_name = 'updated_at'
  ) THEN
    ALTER TABLE jobs ADD COLUMN updated_at TIMESTAMP DEFAULT NOW();
  END IF;
END $$;

-- Ensure status supports the required values. Handle both enum and varchar.
DO $$
DECLARE
  has_enum boolean;
  enum_name text;
BEGIN
  -- Check if status uses enum
  SELECT c.udt_name INTO enum_name
  FROM information_schema.columns c
  WHERE c.table_name = 'jobs' AND c.column_name = 'status';
  
  has_enum := enum_name IS NOT NULL AND EXISTS (
    SELECT 1 FROM pg_type t WHERE t.typname = enum_name AND t.typtype = 'e'
  );
  
  IF has_enum THEN
    -- Try to add missing values to enum if needed
    BEGIN
      ALTER TYPE job_status ADD VALUE IF NOT EXISTS 'cancelled';
    EXCEPTION WHEN OTHERS THEN
    END;
    BEGIN
      -- Some enums might not have assigned; but requirement lists 5 values - ensure compatibility
      ALTER TYPE job_status ADD VALUE IF NOT EXISTS 'assigned';
    EXCEPTION WHEN OTHERS THEN
    END;
  ELSE
    -- Add check constraint
    BEGIN
      ALTER TABLE jobs DROP CONSTRAINT IF EXISTS jobs_status_check;
      ALTER TABLE jobs ADD CONSTRAINT jobs_status_check 
        CHECK (status IN ('pending', 'accepted', 'in_progress', 'completed', 'cancelled', 'assigned', 'canceled'));
    EXCEPTION WHEN OTHERS THEN
    END;
  END IF;
  
  -- Set default if not set
  BEGIN
    ALTER TABLE jobs ALTER COLUMN status SET DEFAULT 'pending';
  EXCEPTION WHEN OTHERS THEN
  END;
END $$;

-- Down Migration

DO $$
BEGIN
  -- Try to clean up if possible
  ALTER TABLE jobs DROP CONSTRAINT IF EXISTS jobs_status_check;
  ALTER TABLE jobs DROP CONSTRAINT IF EXISTS jobs_service_id_fkey;
  ALTER TABLE jobs DROP COLUMN IF EXISTS service_id;
  ALTER TABLE jobs DROP COLUMN IF EXISTS location_geom;
  -- Don't drop location if it's the main geography one
EXCEPTION WHEN OTHERS THEN
END $$;
