-- =========================================
-- ATTENDLY ELITE - CURRENT DATABASE SCHEMA
-- Run this in the Supabase SQL Editor for a new project.
-- For an existing project, run the files in supabase/migrations instead.
-- =========================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- =========================================
-- TABLES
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

CREATE TABLE IF NOT EXISTS subjects (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  name TEXT NOT NULL,
  code TEXT,
  color_code TEXT DEFAULT '#3b82f6',
  min_attendance_req INTEGER DEFAULT 75 CHECK (min_attendance_req >= 50 AND min_attendance_req <= 100),
  credits INTEGER DEFAULT 3 CHECK (credits >= 0 AND credits <= 4),
  semester_id UUID REFERENCES semesters(id) ON DELETE CASCADE NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS timetable (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  subject_id UUID REFERENCES subjects(id) ON DELETE CASCADE NOT NULL,
  day_of_week INTEGER NOT NULL CHECK (day_of_week >= 0 AND day_of_week <= 6),
  start_time TIME NOT NULL,
  end_time TIME NOT NULL
);

CREATE TABLE IF NOT EXISTS attendance_logs (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  subject_id UUID REFERENCES subjects(id) ON DELETE CASCADE NOT NULL,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('present', 'absent', 'cancelled')),
  marked_at DATE DEFAULT CURRENT_DATE,
  session_number INTEGER DEFAULT 1 CHECK (session_number >= 1),
  semester_id UUID REFERENCES semesters(id) ON DELETE CASCADE NOT NULL,
  UNIQUE(subject_id, marked_at, session_number)
);

CREATE TABLE IF NOT EXISTS holidays (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  name TEXT NOT NULL,
  date DATE NOT NULL,
  semester_id UUID REFERENCES semesters(id) ON DELETE CASCADE NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(user_id, date)
);

CREATE TABLE IF NOT EXISTS events (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  name TEXT NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  event_type TEXT CHECK (event_type IN ('exam', 'event', 'placement', 'other')) DEFAULT 'event',
  counts_attendance BOOLEAN NOT NULL DEFAULT FALSE,
  description TEXT,
  semester_id UUID REFERENCES semesters(id) ON DELETE CASCADE NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  CHECK (end_date >= start_date)
);

CREATE TABLE IF NOT EXISTS placement_sessions (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  name TEXT NOT NULL,
  date DATE NOT NULL,
  start_time TIME,
  end_time TIME,
  notes TEXT,
  status TEXT DEFAULT 'pending' CHECK (status IN ('pending', 'attended', 'missed')),
  semester_id UUID REFERENCES semesters(id) ON DELETE CASCADE NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- =========================================
-- INDEXES
-- =========================================

CREATE INDEX IF NOT EXISTS idx_subjects_user_id ON subjects(user_id);
CREATE INDEX IF NOT EXISTS idx_timetable_subject_id ON timetable(subject_id);
CREATE INDEX IF NOT EXISTS idx_attendance_logs_user_id ON attendance_logs(user_id);
CREATE INDEX IF NOT EXISTS idx_attendance_logs_subject_id ON attendance_logs(subject_id);
CREATE INDEX IF NOT EXISTS idx_attendance_logs_marked_at ON attendance_logs(marked_at);
CREATE INDEX IF NOT EXISTS idx_holidays_user_id ON holidays(user_id);
CREATE INDEX IF NOT EXISTS idx_holidays_date ON holidays(date);
CREATE INDEX IF NOT EXISTS idx_events_user_id ON events(user_id);
CREATE INDEX IF NOT EXISTS idx_events_dates ON events(start_date, end_date);
CREATE INDEX IF NOT EXISTS idx_placement_sessions_user_id ON placement_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_placement_sessions_date ON placement_sessions(date);
CREATE INDEX IF NOT EXISTS idx_semesters_user_id ON semesters(user_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_semesters_one_active_per_user ON semesters(user_id) WHERE is_active;
CREATE INDEX IF NOT EXISTS idx_subjects_semester_id ON subjects(semester_id);
CREATE INDEX IF NOT EXISTS idx_attendance_logs_semester_id ON attendance_logs(semester_id);
CREATE INDEX IF NOT EXISTS idx_holidays_semester_id ON holidays(semester_id);
CREATE INDEX IF NOT EXISTS idx_events_semester_id ON events(semester_id);
CREATE INDEX IF NOT EXISTS idx_placement_sessions_semester_id ON placement_sessions(semester_id);

-- =========================================
-- ROW LEVEL SECURITY
-- =========================================

ALTER TABLE semesters ENABLE ROW LEVEL SECURITY;
ALTER TABLE subjects ENABLE ROW LEVEL SECURITY;
ALTER TABLE timetable ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE holidays ENABLE ROW LEVEL SECURITY;
ALTER TABLE events ENABLE ROW LEVEL SECURITY;
ALTER TABLE placement_sessions ENABLE ROW LEVEL SECURITY;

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

DROP POLICY IF EXISTS "Users can view their own subjects" ON subjects;
DROP POLICY IF EXISTS "Users can create their own subjects" ON subjects;
DROP POLICY IF EXISTS "Users can update their own subjects" ON subjects;
DROP POLICY IF EXISTS "Users can delete their own subjects" ON subjects;

CREATE POLICY "Users can view their own subjects"
  ON subjects FOR SELECT
  USING ((select auth.uid()) = user_id);

CREATE POLICY "Users can create their own subjects"
  ON subjects FOR INSERT
  WITH CHECK ((select auth.uid()) = user_id);

CREATE POLICY "Users can update their own subjects"
  ON subjects FOR UPDATE
  USING ((select auth.uid()) = user_id);

CREATE POLICY "Users can delete their own subjects"
  ON subjects FOR DELETE
  USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users can view timetable for their subjects" ON timetable;
DROP POLICY IF EXISTS "Users can create timetable for their subjects" ON timetable;
DROP POLICY IF EXISTS "Users can update timetable for their subjects" ON timetable;
DROP POLICY IF EXISTS "Users can delete timetable for their subjects" ON timetable;

CREATE POLICY "Users can view timetable for their subjects"
  ON timetable FOR SELECT
  USING (EXISTS (
    SELECT 1 FROM subjects
    WHERE subjects.id = timetable.subject_id
      AND subjects.user_id = (select auth.uid())
  ));

CREATE POLICY "Users can create timetable for their subjects"
  ON timetable FOR INSERT
  WITH CHECK (EXISTS (
    SELECT 1 FROM subjects
    WHERE subjects.id = timetable.subject_id
      AND subjects.user_id = (select auth.uid())
  ));

CREATE POLICY "Users can update timetable for their subjects"
  ON timetable FOR UPDATE
  USING (EXISTS (
    SELECT 1 FROM subjects
    WHERE subjects.id = timetable.subject_id
      AND subjects.user_id = (select auth.uid())
  ));

CREATE POLICY "Users can delete timetable for their subjects"
  ON timetable FOR DELETE
  USING (EXISTS (
    SELECT 1 FROM subjects
    WHERE subjects.id = timetable.subject_id
      AND subjects.user_id = (select auth.uid())
  ));

DROP POLICY IF EXISTS "Users can view their own attendance logs" ON attendance_logs;
DROP POLICY IF EXISTS "Users can create their own attendance logs" ON attendance_logs;
DROP POLICY IF EXISTS "Users can update their own attendance logs" ON attendance_logs;
DROP POLICY IF EXISTS "Users can delete their own attendance logs" ON attendance_logs;

CREATE POLICY "Users can view their own attendance logs"
  ON attendance_logs FOR SELECT
  USING ((select auth.uid()) = user_id);

CREATE POLICY "Users can create their own attendance logs"
  ON attendance_logs FOR INSERT
  WITH CHECK ((select auth.uid()) = user_id);

CREATE POLICY "Users can update their own attendance logs"
  ON attendance_logs FOR UPDATE
  USING ((select auth.uid()) = user_id);

CREATE POLICY "Users can delete their own attendance logs"
  ON attendance_logs FOR DELETE
  USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users can view their own holidays" ON holidays;
DROP POLICY IF EXISTS "Users can create their own holidays" ON holidays;
DROP POLICY IF EXISTS "Users can update their own holidays" ON holidays;
DROP POLICY IF EXISTS "Users can delete their own holidays" ON holidays;

CREATE POLICY "Users can view their own holidays"
  ON holidays FOR SELECT
  USING ((select auth.uid()) = user_id);

CREATE POLICY "Users can create their own holidays"
  ON holidays FOR INSERT
  WITH CHECK ((select auth.uid()) = user_id);

CREATE POLICY "Users can update their own holidays"
  ON holidays FOR UPDATE
  USING ((select auth.uid()) = user_id);

CREATE POLICY "Users can delete their own holidays"
  ON holidays FOR DELETE
  USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users can view their own events" ON events;
DROP POLICY IF EXISTS "Users can create their own events" ON events;
DROP POLICY IF EXISTS "Users can update their own events" ON events;
DROP POLICY IF EXISTS "Users can delete their own events" ON events;

CREATE POLICY "Users can view their own events"
  ON events FOR SELECT
  USING ((select auth.uid()) = user_id);

CREATE POLICY "Users can create their own events"
  ON events FOR INSERT
  WITH CHECK ((select auth.uid()) = user_id);

CREATE POLICY "Users can update their own events"
  ON events FOR UPDATE
  USING ((select auth.uid()) = user_id);

CREATE POLICY "Users can delete their own events"
  ON events FOR DELETE
  USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users can view their own placement sessions" ON placement_sessions;
DROP POLICY IF EXISTS "Users can create their own placement sessions" ON placement_sessions;
DROP POLICY IF EXISTS "Users can update their own placement sessions" ON placement_sessions;
DROP POLICY IF EXISTS "Users can delete their own placement sessions" ON placement_sessions;

CREATE POLICY "Users can view their own placement sessions"
  ON placement_sessions FOR SELECT
  USING ((select auth.uid()) = user_id);

CREATE POLICY "Users can create their own placement sessions"
  ON placement_sessions FOR INSERT
  WITH CHECK ((select auth.uid()) = user_id);

CREATE POLICY "Users can update their own placement sessions"
  ON placement_sessions FOR UPDATE
  USING ((select auth.uid()) = user_id);

CREATE POLICY "Users can delete their own placement sessions"
  ON placement_sessions FOR DELETE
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
