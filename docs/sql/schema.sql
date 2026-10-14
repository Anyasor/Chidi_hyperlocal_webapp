-- LocalPros schema.sql
-- PostgreSQL + PostGIS-ready schema for users, categories, addresses, jobs

CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TYPE user_role AS ENUM ('customer', 'provider', 'admin');
CREATE TYPE job_status AS ENUM ('pending', 'accepted', 'assigned', 'in_progress', 'completed', 'canceled');

CREATE TABLE service_categories (
  id SERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL UNIQUE,
  slug VARCHAR(120) NOT NULL UNIQUE,
  description TEXT,
  active BOOLEAN NOT NULL DEFAULT true,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE users (
  id SERIAL PRIMARY KEY,
  first_name VARCHAR(80) NOT NULL,
  last_name VARCHAR(80) NOT NULL,
  email VARCHAR(255) NOT NULL UNIQUE,
  phone VARCHAR(40),
  password_hash TEXT,
  role user_role NOT NULL,
  lat DOUBLE PRECISION,
  lng DOUBLE PRECISION,
  service_radius_km NUMERIC(6,2) DEFAULT 10.00,
  verified BOOLEAN NOT NULL DEFAULT false,
  rating NUMERIC(3,2) DEFAULT 0.00,
  location geography(Point, 4326)
    GENERATED ALWAYS AS (ST_SetSRID(ST_MakePoint(lng, lat), 4326)::geography) STORED,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_users_role ON users (role);
CREATE INDEX idx_users_location_gix ON users USING GIST (location);

CREATE TABLE addresses (
  id SERIAL PRIMARY KEY,
  customer_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label VARCHAR(100),
  address_line1 VARCHAR(255) NOT NULL,
  address_line2 VARCHAR(255),
  city VARCHAR(120) NOT NULL,
  state VARCHAR(120),
  country VARCHAR(120) NOT NULL DEFAULT 'Nigeria',
  lat DOUBLE PRECISION,
  lng DOUBLE PRECISION,
  is_default BOOLEAN NOT NULL DEFAULT false,
  location geography(Point, 4326)
    GENERATED ALWAYS AS (ST_SetSRID(ST_MakePoint(lng, lat), 4326)::geography) STORED,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_addresses_customer ON addresses (customer_id);
CREATE INDEX idx_addresses_default ON addresses (customer_id, is_default);
CREATE INDEX idx_addresses_location_gix ON addresses USING GIST (location);

CREATE TABLE jobs (
  id SERIAL PRIMARY KEY,
  customer_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider_id INT REFERENCES users(id) ON DELETE SET NULL,
  category_id INT NOT NULL REFERENCES service_categories(id) ON DELETE RESTRICT,
  title VARCHAR(255) NOT NULL,
  description TEXT,
  notes TEXT,
  status job_status NOT NULL DEFAULT 'pending',
  budget_min NUMERIC(12,2),
  budget_max NUMERIC(12,2),
  address VARCHAR(500),
  lat DOUBLE PRECISION,
  lng DOUBLE PRECISION,
  service_radius_km NUMERIC(6,2) DEFAULT 10.00,
  photos JSONB NOT NULL DEFAULT '[]'::jsonb,
  scheduled_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  location geography(Point, 4326)
    GENERATED ALWAYS AS (ST_SetSRID(ST_MakePoint(lng, lat), 4326)::geography) STORED,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_jobs_customer ON jobs (customer_id);
CREATE INDEX idx_jobs_provider ON jobs (provider_id);
CREATE INDEX idx_jobs_status ON jobs (status);
CREATE INDEX idx_jobs_category ON jobs (category_id);
CREATE INDEX idx_jobs_created ON jobs (created_at DESC);
CREATE INDEX idx_jobs_location_gix ON jobs USING GIST (location);

-- Bridge table: which providers offer which service categories.
-- Powers the real hero search (see GET /api/search in controllers/searchController.js).
CREATE TABLE provider_services (
  provider_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category_id INT NOT NULL REFERENCES service_categories(id) ON DELETE CASCADE,
  PRIMARY KEY (provider_id, category_id)
);

CREATE INDEX idx_provider_services_category ON provider_services (category_id);
