-- School aliases (pipeline/fix/merge-schools.ts, Mikkel 2026-12-16).
--
-- Ten schools existed twice (e.g. «University at Albany» and «State University of
-- New York at Albany»), each row with its own athletes, so a photo permission on
-- one never reached the other's athletes. Merging deletes the duplicate row; its
-- slug lands here so /skoler/<old-slug> and /schools/<old-slug> 301 to the school
-- that is left (src/middleware.ts), like athlete_aliases for athletes.
CREATE TABLE IF NOT EXISTS school_aliases (
  slug TEXT PRIMARY KEY,
  school_id INTEGER NOT NULL REFERENCES schools(id),
  name TEXT,
  reason TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
