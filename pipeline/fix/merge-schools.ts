/**
 * Merge a duplicate school row into the school that stays (Mikkel 2026-12-16).
 *
 *   npx tsx pipeline/fix/merge-schools.ts <dupId>:<keepId> [<dupId>:<keepId> ...] [--dry]
 *
 * Ten schools existed twice, each row scraped on its own with its own athletes,
 * so a photo permission on one never reached the other's athletes. For each pair:
 *   1. the duplicate's slug → school_aliases (old /skoler/ URLs 301, migration 092);
 *   2. everything that names the duplicate (athletes, articles' photo school, season
 *      stats, the international catalogue) gets the kept school's name, and
 *      everything that points at its id (roster checks, sources, probes, feeds,
 *      photo log) gets the kept id; a row the kept school already has is dropped;
 *   3. empty fields on the kept school are filled from the duplicate;
 *   4. the duplicate row is deleted, so it is never scraped again.
 * Athletes are moved directly, not by a re-scrape: a scrape that finds an athlete
 * at a new school writes a public «transfer» event, which these athletes never made.
 */
import { createD1Client, type D1Client } from "../lib/d1-client";

interface SchoolRow { id: number; name: string; slug: string; division: string; [k: string]: unknown }

/** Fields copied from the duplicate when the kept school has none. */
export const FILL_COLUMNS = [
  "state", "conference", "website", "common_name", "nickname", "city", "platform_type",
  "athletics_url", "primary_color", "secondary_color", "news_feed_url", "news_feed_type",
  "sid_email", "sid_name",
] as const;

/** Statements for one merge, in order; every one is safe to run twice. */
export function mergeStatements(dup: SchoolRow, keep: SchoolRow): { sql: string; params: unknown[] }[] {
  const byName = (table: string, col: string) => ({ sql: `UPDATE OR IGNORE ${table} SET ${col} = ? WHERE ${col} = ?`, params: [keep.name, dup.name] });
  const byId = (table: string) => [
    { sql: `UPDATE OR IGNORE ${table} SET school_id = ? WHERE school_id = ?`, params: [keep.id, dup.id] },
    { sql: `DELETE FROM ${table} WHERE school_id = ?`, params: [dup.id] },
  ];
  return [
    { sql: `INSERT OR IGNORE INTO school_aliases (slug, school_id, name, reason) VALUES (?, ?, ?, 'merge')`, params: [dup.slug, keep.id, dup.name] },
    { sql: `UPDATE school_aliases SET school_id = ? WHERE school_id = ?`, params: [keep.id, dup.id] },
    byName("athletes", "university"),
    byName("athletes", "previous_school"),
    byName("articles", "photo_school"),
    byName("athlete_season_stats", "school"),
    { sql: `UPDATE OR IGNORE international_athletes SET school = ?, school_id = ? WHERE school_id = ? OR school = ?`, params: [keep.name, keep.id, dup.id, dup.name] },
    { sql: `DELETE FROM international_athletes WHERE school_id = ? OR school = ?`, params: [dup.id, dup.name] },
    ...byId("roster_checks"),
    ...byId("sources"),
    ...byId("url_probes"),
    ...byId("school_feeds"),
    ...byId("feed_items_seen"),
    ...byId("photo_events"),
    { sql: `DELETE FROM school_index WHERE school_id = ?`, params: [dup.id] },
    {
      sql: `UPDATE schools SET ${FILL_COLUMNS.map((c) => `${c} = COALESCE(${c}, (SELECT ${c} FROM schools WHERE id = ?))`).join(", ")} WHERE id = ?`,
      params: [...FILL_COLUMNS.map(() => dup.id), keep.id],
    },
    { sql: `DELETE FROM schools WHERE id = ?`, params: [dup.id] },
  ];
}

async function school(db: D1Client, id: number): Promise<SchoolRow | null> {
  return (await db.query<SchoolRow>("SELECT * FROM schools WHERE id = ?", [id])).results[0] ?? null;
}

async function main() {
  const dry = process.argv.includes("--dry");
  const pairs = process.argv.slice(2).filter((a) => /^\d+:\d+$/.test(a)).map((a) => a.split(":").map(Number) as [number, number]);
  if (!pairs.length) throw new Error("usage: merge-schools.ts <dupId>:<keepId> ... [--dry]");
  const db = createD1Client();
  for (const [dupId, keepId] of pairs) {
    const dup = await school(db, dupId);
    const keep = await school(db, keepId);
    if (!dup || !keep) { console.log(`${dupId}:${keepId} skipped: ${!dup ? `#${dupId}` : `#${keepId}`} not found`); continue; }
    if (dup.division !== keep.division) { console.log(`${dupId}:${keepId} skipped: divisions differ (${dup.division} / ${keep.division})`); continue; }
    const athletes = (await db.query<{ n: number }>("SELECT COUNT(*) n FROM athletes WHERE university = ?", [dup.name])).results[0].n;
    console.log(`#${dup.id} «${dup.name}» (/${dup.slug}, ${athletes} athletes) → #${keep.id} «${keep.name}» (/${keep.slug})`);
    if (dry) continue;
    for (const st of mergeStatements(dup, keep)) await db.query(st.sql, st.params);
    const left = (await db.query<{ n: number }>("SELECT COUNT(*) n FROM athletes WHERE university = ?", [dup.name])).results[0].n;
    const now = (await db.query<{ n: number }>("SELECT COUNT(*) n FROM athletes WHERE university = ?", [keep.name])).results[0].n;
    console.log(`   done: ${now} athletes at «${keep.name}», ${left} left under the old name`);
  }
}

if (process.argv[1]?.endsWith("merge-schools.ts")) {
  main().catch((err) => { console.error(err); process.exit(1); });
}
