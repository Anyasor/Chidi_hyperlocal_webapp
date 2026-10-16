-- LocalPros · job budgets as integer kobo
-- ---------------------------------------------------------------------------
-- Replaces the NUMERIC(12,2) Naira columns on `jobs` with integer kobo columns
-- so no floating-point money exists anywhere. Existing values are converted
-- exactly (NUMERIC * 100 -> BIGINT).
--
-- The new columns are intentionally named `*_kobo` so a leftover numeric naira
-- reference is a hard, obvious error instead of a silent 100x bug.

-- Up Migration

ALTER TABLE jobs ADD COLUMN budget_min_kobo BIGINT;
ALTER TABLE jobs ADD COLUMN budget_max_kobo BIGINT;

UPDATE jobs
SET budget_min_kobo = round(budget_min * 100),
    budget_max_kobo = round(budget_max * 100);

ALTER TABLE jobs
  ADD CONSTRAINT jobs_budget_min_kobo_nonneg CHECK (budget_min_kobo IS NULL OR budget_min_kobo >= 0);
ALTER TABLE jobs
  ADD CONSTRAINT jobs_budget_max_kobo_nonneg CHECK (budget_max_kobo IS NULL OR budget_max_kobo >= 0);
ALTER TABLE jobs
  ADD CONSTRAINT jobs_budget_kobo_ordered CHECK (
    budget_min_kobo IS NULL OR budget_max_kobo IS NULL OR budget_max_kobo >= budget_min_kobo
  );

ALTER TABLE jobs DROP COLUMN budget_min;
ALTER TABLE jobs DROP COLUMN budget_max;

-- Down Migration

ALTER TABLE jobs ADD COLUMN budget_min NUMERIC(12,2);
ALTER TABLE jobs ADD COLUMN budget_max NUMERIC(12,2);

UPDATE jobs
SET budget_min = budget_min_kobo::numeric / 100,
    budget_max = budget_max_kobo::numeric / 100;

ALTER TABLE jobs DROP COLUMN budget_min_kobo;
ALTER TABLE jobs DROP COLUMN budget_max_kobo;
