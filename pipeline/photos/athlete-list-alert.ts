/**
 * Discord alert: a new athlete at an athlete_list school (McKendree, 2026-11-09:
 * "anyone added needs a separate email first"). Their photo is already hidden by
 * the read-time gate (src/lib/photo-permission.ts); this only makes sure Mikkel
 * hears about them, once per athlete (athletes.photo_alerted_at, migration 091).
 *
 *   npx tsx pipeline/photos/athlete-list-alert.ts [--dry]
 *
 * Runs in photos-daily.yml after the photo suggestions. Reads only athletes at
 * athlete_list schools (indexed on university), so it costs a handful of rows.
 */
import { createD1Client } from "../lib/d1-client";
import { COLOR, adminLink, notify, type DiscordEmbed } from "../lib/notify";

/** athletes.home_country of the live sites (same list as request-permission.ts). */
export const LIVE_COUNTRIES = ["DK", "UK"];

export interface UnapprovedAthlete {
  id: number;
  school: string;
  name: string;
  sport: string | null;
  home_country: string;
  contact: string | null;
}

/** One message for all new athletes, grouped by school, with the command to run after the school's yes. */
export function alertEmbed(rows: UnapprovedAthlete[]): DiscordEmbed | null {
  if (!rows.length) return null;
  const bySchool = new Map<string, UnapprovedAthlete[]>();
  for (const r of rows) bySchool.set(r.school, [...(bySchool.get(r.school) ?? []), r]);
  const fields = [...bySchool].map(([school, list]) => ({
    name: `${school}${list[0].contact ? ` — ${list[0].contact}` : ""}`,
    value: [
      ...list.map((a) => `• ${a.name} (${a.sport ?? "?"}, ${a.home_country})`),
      "After their yes:",
      "`npx tsx pipeline/photos/request-permission.ts --clear \"" + school + "\" --names \"" +
        list.map((a) => a.name).join("; ") + "\"`",
    ].join("\n").slice(0, 1024),
  }));
  return {
    title: `📸 ${rows.length} new athlete${rows.length === 1 ? "" : "s"} need${rows.length === 1 ? "s" : ""} the school's approval`,
    description: "The school approves photos athlete by athlete. No photo shows until you email them and run `--clear`. " +
      `[Admin → Sager](${adminLink("UK", "/admin/sager")})`,
    color: COLOR.ready,
    fields,
  };
}

async function main(): Promise<void> {
  const dry = process.argv.includes("--dry");
  const db = createD1Client();
  const rows = (await db.query<UnapprovedAthlete>(
    `SELECT a.id, s.name AS school, a.name, a.sport, a.home_country, s.sid_email AS contact
       FROM schools s JOIN athletes a ON a.university = s.name
      WHERE s.photo_permission = 'athlete_list' AND a.active = 1
        AND a.home_country IN (${LIVE_COUNTRIES.map(() => "?").join(", ")})
        AND COALESCE(a.photo_cleared, 0) = 0 AND a.photo_alerted_at IS NULL
      ORDER BY s.name, a.name`, LIVE_COUNTRIES)).results;
  const embed = alertEmbed(rows);
  if (!embed) { console.log("athlete-list alert: nothing new"); return; }
  console.log(`athlete-list alert: ${rows.length} new — ${rows.map((r) => `${r.name} (${r.school})`).join(", ")}`);
  if (dry) { console.log(JSON.stringify(embed, null, 2)); return; }
  // Stamp only after Discord took it, so a failed send is retried next run.
  if (!(await notify(embed))) { process.exitCode = 1; return; }
  for (const r of rows) await db.query("UPDATE athletes SET photo_alerted_at = datetime('now') WHERE id = ?", [r.id]);
}

if (process.argv[1]?.endsWith("athlete-list-alert.ts")) main();
