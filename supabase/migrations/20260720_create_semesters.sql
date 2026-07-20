-- =========================================
-- SEMESTERS: archive & restore support
-- Adds the semesters table, scopes all data tables by semester_id,
-- backfills existing data into an active "Semester 1" per user,
-- and creates atomic RPCs for semester transitions.
-- Run once in the Supabase SQL Editor for existing projects.
-- =========================================

CREATE TABLE IF NOT EXISTS semesters (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  name TEXT NOT NULL,
  start_date DATE DEFAULT CURRENT_DATE,
  end_date DATE,
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Seed one active semester per user that has any existing data
INSERT INTO semesters (user_id, name, start_date, is_active)
SELECT u.user_id, 'Semester 1', COALESCE(l.first_date, CURRENT_DATE), TRUE
FROM (
  SELECT user_id FROM subjects
  UNION SELECT user_id FROM attendance_logs
  UNION SELECT user_id FROM holidays
  UNION SELECT user_id FROM events
  UNION SELECT user_id FROM placement_sessions
) u
LEFT JOIN (
  SELECT user_id, MIN(marked_at) AS first_date
  FROM attendance_logs
  GROUP BY user_id
) l ON l.user_id = u.user_id
WHERE NOT EXISTS (
  SELECT 1 FROM semesters s WHERE s.user_id = u.user_id AND s.is_active
);

-- Scope existing tables by semester
ALTER TABLE subjects ADD COLUMN IF NOT EXISTS semester_id UUID REFERENCES semesters(id) ON DELETE CASCADE;
UPDATE subjects s SET semester_id = sem.id FROM semesters sem
  WHERE sem.user_id = s.user_id AND sem.is_active AND s.semester_id IS NULL;
ALTER TABLE subjects ALTER COLUMN semester_id SET NOT NULL;
CREATE INDEX IF NOT EXISTS idx_subjects_semester_id ON subjects(semester_id);

ALTER TABLE attendance_logs ADD COLUMN IF NOT EXISTS semester_id UUID REFERENCES semesters(id) ON DELETE CASCADE;
UPDATE attendance_logs l SET semester_id = sem.id FROM semesters sem
  WHERE sem.user_id = l.user_id AND sem.is_active AND l.semester_id IS NULL;
ALTER TABLE attendance_logs ALTER COLUMN semester_id SET NOT NULL;
CREATE INDEX IF NOT EXISTS idx_attendance_logs_semester_id ON attendance_logs(semester_id);

ALTER TABLE holidays ADD COLUMN IF NOT EXISTS semester_id UUID REFERENCES semesters(id) ON DELETE CASCADE;
UPDATE holidays h SET semester_id = sem.id FROM semesters sem
  WHERE sem.user_id = h.user_id AND sem.is_active AND h.semester_id IS NULL;
ALTER TABLE holidays ALTER COLUMN semester_id SET NOT NULL;
CREATE INDEX IF NOT EXISTS idx_holidays_semester_id ON holidays(semester_id);

ALTER TABLE events ADD COLUMN IF NOT EXISTS semester_id UUID REFERENCES semesters(id) ON DELETE CASCADE;
UPDATE events e SET semester_id = sem.id FROM semesters sem
  WHERE sem.user_id = e.user_id AND sem.is_active AND e.semester_id IS NULL;
ALTER TABLE events ALTER COLUMN semester_id SET NOT NULL;
CREATE INDEX IF NOT EXISTS idx_events_semester_id ON events(semester_id);

ALTER TABLE placement_sessions ADD COLUMN IF NOT EXISTS semester_id UUID REFERENCES semesters(id) ON DELETE CASCADE;
UPDATE placement_sessions p SET semester_id = sem.id FROM semesters sem
  WHERE sem.user_id = p.user_id AND sem.is_active AND p.semester_id IS NULL;
ALTER TABLE placement_sessions ALTER COLUMN semester_id SET NOT NULL;
CREATE INDEX IF NOT EXISTS idx_placement_sessions_semester_id ON placement_sessions(semester_id);

-- Exactly one active semester per user
CREATE INDEX IF NOT EXISTS idx_semesters_user_id ON semesters(user_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_semesters_one_active_per_user
  ON semesters(user_id) WHERE is_active;

-- RLS
ALTER TABLE semesters ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view their own semesters" ON semesters;
DROP POLICY IF EXISTS "Users can create their own semesters" ON semesters;
DROP POLICY IF EXISTS "Users can update their own semesters" ON semesters;
DROP POLICY IF EXISTS "Users can delete their own semesters" ON semesters;

CREATE POLICY "Users can view their own semesters"
  ON semesters FOR SELECT
  USING ((select auth.uid()) = user_id);

CREATE POLICY "Users can create their own semesters"
  ON semesters FOR INSERT
  WITH CHECK ((select auth.uid()) = user_id);

CREATE POLICY "Users can update their own semesters"
  ON semesters FOR UPDATE
  USING ((select auth.uid()) = user_id);

CREATE POLICY "Users can delete their own semesters"
  ON semesters FOR DELETE
  USING ((select auth.uid()) = user_id);

-- Atomic: archive current active semester and start a new one
CREATE OR REPLACE FUNCTION start_new_semester(p_name TEXT)
RETURNS semesters
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
  v_new semesters;
BEGIN
  IF NULLIF(TRIM(p_name), '') IS NULL THEN
    RAISE EXCEPTION 'Semester name must not be empty';
  END IF;

  UPDATE semesters
     SET is_active = FALSE, end_date = CURRENT_DATE
   WHERE user_id = (select auth.uid()) AND is_active;

  INSERT INTO semesters (user_id, name, start_date, is_active)
  VALUES ((select auth.uid()), TRIM(p_name), CURRENT_DATE, TRUE)
  RETURNING * INTO v_new;

  RETURN v_new;
END;
$$;

-- Atomic: restore an archived semester to active (archives the current one)
CREATE OR REPLACE FUNCTION set_active_semester(p_semester_id UUID)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM semesters
    WHERE id = p_semester_id AND user_id = (select auth.uid())
  ) THEN
    RAISE EXCEPTION 'Semester not found';
  END IF;

  UPDATE semesters
     SET is_active = FALSE, end_date = CURRENT_DATE
   WHERE user_id = (select auth.uid()) AND is_active AND id <> p_semester_id;

  UPDATE semesters
     SET is_active = TRUE, end_date = NULL
   WHERE user_id = (select auth.uid()) AND id = p_semester_id;
END;
$$;
