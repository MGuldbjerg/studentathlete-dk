-- athlete_list alert (pipeline/photos/athlete-list-alert.ts, Mikkel 2026-12-10).
--
-- A new athlete at an athlete_list school (McKendree) shows no photo until the
-- school approves them by name. The alert tells Mikkel once per athlete; this is
-- when it did. NULL = not alerted yet.
ALTER TABLE athletes ADD COLUMN photo_alerted_at TEXT;
