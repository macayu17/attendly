-- Optional sample placement sessions.
-- Replace this user id with the target auth.users.id before running elsewhere.

WITH seed_rows (user_id, name, date, start_time, end_time, status) AS (
  VALUES
  -- Wednesday, Feb 25, 2026
  ('a281e7d1-feb5-41a1-86d5-f938120bd6f8'::uuid, 'Linear & Quadratic Equations', '2026-02-25'::date, '09:30:00'::time, '11:30:00'::time, 'pending'),
  ('a281e7d1-feb5-41a1-86d5-f938120bd6f8'::uuid, 'Interview Etiquette', '2026-02-25'::date, '11:45:00'::time, '13:45:00'::time, 'pending'),
  ('a281e7d1-feb5-41a1-86d5-f938120bd6f8'::uuid, 'Problem on Ages', '2026-02-25'::date, '14:30:00'::time, '16:30:00'::time, 'pending'),

  -- Thursday, Feb 26, 2026
  ('a281e7d1-feb5-41a1-86d5-f938120bd6f8'::uuid, 'Averages & Mixtures', '2026-02-26'::date, '09:30:00'::time, '11:30:00'::time, 'pending'),
  ('a281e7d1-feb5-41a1-86d5-f938120bd6f8'::uuid, 'Presentation Skills', '2026-02-26'::date, '11:45:00'::time, '13:45:00'::time, 'pending'),
  ('a281e7d1-feb5-41a1-86d5-f938120bd6f8'::uuid, 'Time, Speed & Distance', '2026-02-26'::date, '14:30:00'::time, '16:30:00'::time, 'pending'),

  -- Friday, Feb 27, 2026
  ('a281e7d1-feb5-41a1-86d5-f938120bd6f8'::uuid, 'Probability', '2026-02-27'::date, '09:30:00'::time, '11:30:00'::time, 'pending'),
  ('a281e7d1-feb5-41a1-86d5-f938120bd6f8'::uuid, 'Mock PI & GD', '2026-02-27'::date, '11:45:00'::time, '13:45:00'::time, 'pending'),
  ('a281e7d1-feb5-41a1-86d5-f938120bd6f8'::uuid, 'Direct Sense & Blood Relations', '2026-02-27'::date, '14:30:00'::time, '16:30:00'::time, 'pending')
)
INSERT INTO placement_sessions (user_id, name, date, start_time, end_time, status)
SELECT user_id, name, date, start_time, end_time, status
FROM seed_rows
WHERE NOT EXISTS (
  SELECT 1
  FROM placement_sessions existing
  WHERE existing.user_id = seed_rows.user_id
    AND existing.name = seed_rows.name
    AND existing.date = seed_rows.date
    AND existing.start_time = seed_rows.start_time
);
