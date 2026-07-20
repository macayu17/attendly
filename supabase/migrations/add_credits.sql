-- =========================================
-- MIGRATION: Add and align subject credits
-- Current UI exposes credits 0 through 4.
-- =========================================

ALTER TABLE subjects
ADD COLUMN IF NOT EXISTS credits INTEGER DEFAULT 3;

UPDATE subjects
SET credits = 3
WHERE credits IS NULL;

ALTER TABLE subjects
DROP CONSTRAINT IF EXISTS subjects_credits_check;

ALTER TABLE subjects
ADD CONSTRAINT subjects_credits_check
CHECK (credits >= 0 AND credits <= 4);
