-- LocalPros · migrations/002_job_fields_and_provider_services.sql
-- Additive, idempotent migration supporting:
--   • jobs.photos  (JSONB — photo references captured by POST /jobs/new)
--   • jobs.notes   (optional customer notes)
--   • provider_services — provider ↔ category mapping so the hero search
--     (GET /api/search) can answer "which pros near me do Plumbing?".
--     Without this bridge the schema has no way to filter providers by
--     category, so hero-search counts had to be simulated.
--   • seed rows for the demo provider (Yusuf → Plumbing, Electrical)

ALTER TABLE jobs ADD COLUMN IF NOT EXISTS photos JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS notes TEXT;

CREATE TABLE IF NOT EXISTS provider_services (
  provider_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category_id INT NOT NULL REFERENCES service_categories(id) ON DELETE CASCADE,
  PRIMARY KEY (provider_id, category_id)
);

CREATE INDEX IF NOT EXISTS idx_provider_services_category
  ON provider_services (category_id);

-- Demo: Yusuf handles plumbing & electrical (only applies when seed data exists).
INSERT INTO provider_services (provider_id, category_id)
SELECT u.id, c.id
FROM users u, service_categories c
WHERE u.email = 'yusuf@example.com'
  AND c.slug IN ('plumbing', 'electrical')
ON CONFLICT DO NOTHING;