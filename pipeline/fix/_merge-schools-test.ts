/**
 * Runs mergeStatements against an in-memory SQLite copy of the tables it touches,
 * with foreign keys on (D1 enforces them), and checks nothing is left on the duplicate.
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mergeStatements } from "./merge-schools";

type Stmt = { run(...p: unknown[]): unknown; get(...p: unknown[]): unknown };
const { DatabaseSync } = createRequire(__filename)("node:sqlite") as {
  DatabaseSync: new (path: string) => { exec(sql: string): void; prepare(sql: string): Stmt };
};
const db = new DatabaseSync(":memory:");
db.exec("PRAGMA foreign_keys = ON");
db.exec(`
CREATE TABLE schools (id INTEGER PRIMARY KEY, name TEXT NOT NULL, slug TEXT NOT NULL UNIQUE, division TEXT NOT NULL,
  state TEXT, conference TEXT, website TEXT, common_name TEXT, nickname TEXT, city TEXT, platform_type TEXT,
  athletics_url TEXT, primary_color TEXT, secondary_color TEXT, news_feed_url TEXT, news_feed_type TEXT, sid_email TEXT, sid_name TEXT);
CREATE TABLE school_aliases (slug TEXT PRIMARY KEY, school_id INTEGER NOT NULL REFERENCES schools(id), name TEXT, reason TEXT, created_at TEXT);
CREATE TABLE athletes (id INTEGER PRIMARY KEY, name TEXT, university TEXT, previous_school TEXT);
CREATE TABLE articles (id INTEGER PRIMARY KEY, photo_school TEXT);
CREATE TABLE athlete_season_stats (athlete_id INTEGER, school TEXT);
CREATE TABLE international_athletes (id INTEGER PRIMARY KEY, name_key TEXT, school TEXT, school_id INTEGER, sport TEXT, UNIQUE(name_key, school, sport));
CREATE TABLE roster_checks (id INTEGER PRIMARY KEY, school_id INTEGER NOT NULL REFERENCES schools(id), team_slug TEXT, UNIQUE(school_id, team_slug));
CREATE TABLE sources (id INTEGER PRIMARY KEY, school_id INTEGER REFERENCES schools(id));
CREATE TABLE url_probes (id INTEGER PRIMARY KEY, school_id INTEGER NOT NULL REFERENCES schools(id), url TEXT, purpose TEXT, UNIQUE(school_id, url, purpose));
CREATE TABLE school_feeds (id INTEGER PRIMARY KEY, school_id INTEGER NOT NULL REFERENCES schools(id), url TEXT, UNIQUE(school_id, url));
CREATE TABLE feed_items_seen (url_hash TEXT PRIMARY KEY, school_id INTEGER NOT NULL);
CREATE TABLE photo_events (id INTEGER PRIMARY KEY, school_id INTEGER NOT NULL REFERENCES schools(id));
CREATE TABLE school_index (country TEXT, school_id INTEGER, PRIMARY KEY (country, school_id));

INSERT INTO schools (id, name, slug, division, athletics_url, sid_email) VALUES
  (15, 'University at Albany', 'university-at-albany', 'NCAA D1', NULL, 'sid@albany.edu'),
  (893, 'State University of New York at Albany', 'albany', 'NCAA D1', 'https://ualbanysports.com', NULL);
INSERT INTO athletes VALUES (1, 'A', 'State University of New York at Albany', NULL), (2, 'B', 'University at Albany', 'State University of New York at Albany');
INSERT INTO articles VALUES (10, 'State University of New York at Albany');
INSERT INTO athlete_season_stats VALUES (1, 'State University of New York at Albany');
INSERT INTO international_athletes VALUES (1, 'x', 'State University of New York at Albany', 893, 'golf'), (2, 'y', 'State University of New York at Albany', 893, 'golf'), (3, 'y', 'University at Albany', 15, 'golf');
INSERT INTO roster_checks VALUES (1, 893, 'golf'), (2, 893, 'tennis'), (3, 15, 'golf');
INSERT INTO sources VALUES (1, 893);
INSERT INTO url_probes VALUES (1, 893, 'u', 'p'), (2, 15, 'u', 'p');
INSERT INTO school_feeds VALUES (1, 893, 'f');
INSERT INTO feed_items_seen VALUES ('h', 893);
INSERT INTO photo_events VALUES (1, 893);
INSERT INTO school_index VALUES ('DK', 893);
`);

const row = (id: number) => db.prepare("SELECT * FROM schools WHERE id = ?").get(id) as never;
const run = () => { for (const st of mergeStatements(row(893), row(15))) db.prepare(st.sql).run(...st.params); };
const dup = row(893), keep = row(15);
run();

const n = (sql: string, ...p: unknown[]) => (db.prepare(sql).get(...p) as { n: number }).n;
assert.equal(n("SELECT COUNT(*) n FROM schools WHERE id = 893"), 0, "duplicate deleted");
assert.equal(n("SELECT COUNT(*) n FROM athletes WHERE university = 'University at Albany'"), 2, "athletes moved");
assert.equal(n("SELECT COUNT(*) n FROM athletes WHERE previous_school = 'University at Albany'"), 1, "previous_school renamed");
assert.equal(n("SELECT COUNT(*) n FROM articles WHERE photo_school = 'University at Albany'"), 1);
assert.equal(n("SELECT COUNT(*) n FROM athlete_season_stats WHERE school = 'University at Albany'"), 1);
assert.equal(n("SELECT COUNT(*) n FROM international_athletes WHERE school_id = 15"), 2, "colliding catalogue row dropped");
assert.equal(n("SELECT COUNT(*) n FROM roster_checks WHERE school_id = 15"), 2, "tennis moved, golf kept once");
assert.equal(n("SELECT COUNT(*) n FROM url_probes WHERE school_id = 15"), 1);
for (const t of ["sources", "school_feeds", "feed_items_seen", "photo_events"]) assert.equal(n(`SELECT COUNT(*) n FROM ${t} WHERE school_id = 15`), 1, t);
assert.equal(n("SELECT COUNT(*) n FROM school_index"), 0);
const kept = row(15) as { athletics_url: string; sid_email: string; name: string };
assert.equal(kept.athletics_url, "https://ualbanysports.com", "empty field filled");
assert.equal(kept.sid_email, "sid@albany.edu", "own field kept");
assert.equal(kept.name, "University at Albany");
assert.equal((db.prepare("SELECT school_id FROM school_aliases WHERE slug = 'albany'").get() as { school_id: number }).school_id, 15);

// Running it again (e.g. after a crash halfway) changes nothing and does not throw.
for (const st of mergeStatements(dup, keep)) db.prepare(st.sql).run(...st.params);
assert.equal(n("SELECT COUNT(*) n FROM athletes WHERE university = 'University at Albany'"), 2);

console.log("merge-schools: 15 checks pass");
