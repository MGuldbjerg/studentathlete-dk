-- Migration 093: admin_users + admin_log (2026-12-17).
-- People besides the owner who may use /admin. The owner stays in admin-auth.ts, so a
-- database fault can never lock him out; everyone else lives here because the repo is
-- public and an address in the code is an address on the internet.
-- Access ends by setting active = 0; the row stays, so the log keeps its names.
CREATE TABLE IF NOT EXISTS admin_users (
  email      TEXT PRIMARY KEY,               -- lower case
  name       TEXT,
  role       TEXT NOT NULL DEFAULT 'editor', -- only 'editor' is honoured (admin-auth.ts)
  country    TEXT,                           -- 'DK' / 'UK'; NULL = every site
  active     INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Who published, rejected, edited or created what. No foreign key: a rejected draft's
-- row is gone, and the log must outlive it. The title is kept for the same reason.
CREATE TABLE IF NOT EXISTS admin_log (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  email      TEXT NOT NULL,
  action     TEXT NOT NULL,                  -- publish | reject | line | edit | create
  article_id INTEGER,
  title      TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
