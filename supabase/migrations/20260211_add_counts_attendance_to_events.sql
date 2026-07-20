-- =========================================
-- MIGRATION: Add event attendance-counting flag
-- Non-counting events block attendance marking in the app.
-- =========================================

ALTER TABLE events
ADD COLUMN IF NOT EXISTS counts_attendance BOOLEAN DEFAULT FALSE;

ALTER TABLE events
ALTER COLUMN counts_attendance SET DEFAULT FALSE;

UPDATE events
SET counts_attendance = FALSE
WHERE counts_attendance IS NULL;

ALTER TABLE events
ALTER COLUMN counts_attendance SET NOT NULL;
