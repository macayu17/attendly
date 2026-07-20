-- =========================================
-- ATTENDLY ELITE - DEV DATABASE RESET
-- Drops all app tables and data. Run only in local/dev databases.
-- After this completes, run supabase/schema.sql.
-- =========================================

DROP TABLE IF EXISTS placement_sessions CASCADE;
DROP TABLE IF EXISTS events CASCADE;
DROP TABLE IF EXISTS holidays CASCADE;
DROP TABLE IF EXISTS attendance_logs CASCADE;
DROP TABLE IF EXISTS timetable CASCADE;
DROP TABLE IF EXISTS subjects CASCADE;
DROP TABLE IF EXISTS semesters CASCADE;
DROP FUNCTION IF EXISTS start_new_semester(TEXT);
DROP FUNCTION IF EXISTS set_active_semester(UUID);
