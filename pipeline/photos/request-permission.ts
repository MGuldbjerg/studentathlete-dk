/**
 * Photo-permission emails to schools' athletics communications offices, sent through Brevo
 * from info@studentathlete.dk. One school-wide request per school, ever; the ledger
 * (schools.photo_permission + photo_events, db/migration-068) records who was contacted,
 * when, and what they answered.
 *
 *   npx tsx pipeline/photos/request-permission.ts --import contacts/<file>.csv    save contacts
 *   npx tsx pipeline/photos/request-permission.ts [--conference X]                dry run: print emails
 *   npx tsx pipeline/photos/request-permission.ts --send --limit 3 [--pause 4-7]  send (BREVO_API_KEY);
 *         --pause = min-max minutes between emails (default 8-15)
 *         --public-log = counts only, no names, addresses or email text (GitHub Actions logs are public)
 *   npx tsx pipeline/photos/request-permission.ts --status [--conference X]       the ledger
 *   npx tsx pipeline/photos/request-permission.ts --respond "School" granted|conditional|athlete-list|
 *         photographer-list|declined|forwarded|bounced|contact-changed|do-not-contact|note [--note "text"]
 *   npx tsx pipeline/photos/request-permission.ts --photographers "School" --names "A; B" --unnamed-ok yes|no
 *         photographer-list: the approved photographers (replaces the list) and whether unnamed photos pass
 *   npx tsx pipeline/photos/request-permission.ts --headshot-credit "School" --credit "Line" [--photographer "Name"]
 *         the school's own credit for roster headshots (--credit "" resets to the default); also
 *         rewrites its live headshots and pending suggestions (--dry to preview). The line may
 *         hold {photographer}: "{photographer} - USF Athletics" --photographer "Christina Leung"
 *         names each photo's own photographer, the default only where none is named
 *   npx tsx pipeline/photos/request-permission.ts --clear "School" --names "A; B; C"   athlete-list:
 *         mark the athletes the school approved by name (all or nothing; --dry to preview)
 *   (contact-changed: the person has left — then import the new contact and send as usual)
 *
 * contacts.csv: school,email,name[,title,source]  (school = schools.name or common_name).
 * The CSVs live in pipeline/photos/contacts/, which is gitignored: they name real people and
 * the repo is public. Keep them local; never commit them or paste their addresses into docs.
 * Never sent: to a school with any state set, with a send not followed by a bounce or a
 * contact change, to an
 * address mailed in the last 90 days, or without --send. No automatic follow-ups.
 */
import { readFileSync } from "node:fs";
import { createD1Client, type D1Client } from "../lib/d1-client";
import { buildPermissionEmail } from "./permission-email";
import { photographerListValue } from "../../src/lib/photo-permission";
import { hasPhotographerPlaceholder, headshotCredit } from "../../src/lib/photo-credit";
import { REOPENING_EVENTS, daysSince, emailCooledDown, parseResponse } from "./permission-state";

const SENDER = { name: "Mikkel Guldbjerg Jensen", email: "info@studentathlete.dk" };
const LIVE_SITES = ["studentathlete.dk", "student-athlete.co.uk"]; // update when a market goes live
/** athletes.home_country of the live sites, for the athlete-list check in --status. */
const LIVE_COUNTRIES = ["DK", "UK"];
/** One-off paragraphs for individual schools (Mikkel 2026-11-02). */
const SCHOOL_NOTES: Record<string, string> = {
  "Lincoln Memorial University":
    "While finding your address I also came across the name Adam Haley, so if I have mixed up your names, I apologize.",
};
/** The name the email uses where schools.common_name reads badly (each athletics site's own
 *  short form). Email-only, so site display is untouched. */
const EMAIL_SCHOOL_NAMES: Record<string, string> = {
  "Missouri University of Science and Technology": "Missouri S&T",
  "University of Illinois at Springfield": "UIS",
  "University of Missouri–St. Louis": "UMSL",
  "University of Indianapolis": "UIndy",
  "Lincoln University (MO)": "Lincoln University",
  "Florida Institute of Technology": "Florida Tech",
  "Embry-Riddle Aeronautical University": "Embry-Riddle",
  // common_name "Mississippi" would read as the University of Mississippi, and the school
  // is now Mississippi Christian University (its athletics site, gochoctaws.com, 2026-11-23).
  "Mississippi College": "Mississippi Christian",
  "University of North Carolina at Pembroke": "UNC Pembroke",
  "University of Alabama in Huntsville": "UAH",
  "Auburn University at Montgomery": "AUM",
  "University of West Alabama": "West Alabama",
  "University of West Florida": "West Florida",
  "University of Findlay": "Findlay",
  "University of Mount Olive": "Mount Olive",
  "University of Montevallo": "Montevallo",
  // One-word common names that read oddly alone in "… Athletics".
  "King University": "King University",
  "Union University": "Union University",
  "Lee University": "Lee University",
  // NE-10 / Peach Belt / PSAC, 2026-12-07: the names the schools' athletics sites use.
  "American International College": "AIC",
  "Southern New Hampshire University": "SNHU",
  "Georgia College & State University": "Georgia College",
  "University of North Georgia": "North Georgia",
  "University of South Carolina Aiken": "USC Aiken",
  "University of South Carolina Beaufort": "USC Beaufort",
  "Commonwealth University-Bloomsburg": "Bloomsburg",
  "Commonwealth University-Lock Haven": "Lock Haven",
  "University of Pittsburgh at Johnstown": "Pitt-Johnstown",
  // Remaining D2, 2026-12-08.
  "California State Polytechnic University, Pomona": "Cal Poly Pomona",
  "California State University, East Bay": "Cal State East Bay",
  "California State University, Los Angeles": "Cal State LA",
  "California State University, Monterey Bay": "CSUMB",
  "California State University, Stanislaus": "Stanislaus State",
  "Post University": "Post University",
  "Mercy University": "Mercy University",
  "Queens College": "Queens College",
  "Michigan Technological University": "Michigan Tech",
  "University of Alaska Anchorage": "Alaska Anchorage",
  "University of Texas Permian Basin": "UT Permian Basin",
  "University of Texas at Tyler": "UT Tyler",
  "University of Nebraska at Kearney": "Nebraska Kearney",
  "Minnesota State University, Mankato": "Minnesota State",
  "University of Minnesota Crookston": "Minnesota Crookston",
  "Concordia University Irvine": "CUI", // Ben Rosehart 2026-12-17: no hyphen; short form Concordia or CUI, never «Concordia Irvine»
  "Dominican University of California": "Dominican",
  "Colorado State University–Pueblo": "CSU Pueblo",
  "Metropolitan State University of Denver": "MSU Denver",
  "University of Colorado Colorado Springs": "UCCS",
  // D1, 2026-12-08: common_name holds a slash, a qualifier or a bare word.
  "Queens University of Charlotte": "Queens",
  "California State University, Bakersfield": "CSUB",
  "California State University, Northridge": "CSUN",
  "University of Massachusetts Amherst": "UMass",
  "Loyola University Maryland": "Loyola Maryland",
  "Southern University and A&M College": "Southern University",
};
/** 8-15 minutes between emails by default, a few a day: a burst of cold mail lands in spam. */
const DEFAULT_PAUSE_MIN = [8, 15] as const;
const pauseMs = ([lo, hi]: readonly [number, number]) => (lo + Math.random() * (hi - lo)) * 60_000;

/** "4-7" → [4, 7] minutes; anything malformed falls back to the default. */
function parsePause(s: string | null): readonly [number, number] {
  const m = s?.match(/^(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)$/);
  return m && Number(m[1]) <= Number(m[2]) ? [Number(m[1]), Number(m[2])] : DEFAULT_PAUSE_MIN;
}

function parseArgs() {
  const a = process.argv.slice(2);
  const val = (f: string) => { const i = a.indexOf(f); return i >= 0 ? a[i + 1] ?? null : null; };
  return {
    importFile: val("--import"),
    send: a.includes("--send"),
    status: a.includes("--status"),
    respond: val("--respond"),
    clear: val("--clear"),
    photographers: val("--photographers"),
    headshotCredit: val("--headshot-credit"),
    credit: val("--credit"),
    photographer: val("--photographer"),
    unnamedOk: val("--unnamed-ok"),
    names: val("--names"),
    dry: a.includes("--dry"),
    publicLog: a.includes("--public-log"),
    keyword: val("--respond") ? a[a.indexOf("--respond") + 2] ?? null : null,
    note: val("--note"),
    conference: val("--conference"),
    limit: Number(val("--limit") ?? 3),
    pause: parsePause(val("--pause")),
  };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function parseCsv(file: string): { school: string; email: string; name: string | null }[] {
  const rows = readFileSync(file, "utf8").split(/\r?\n/).filter((l) => l.trim());
  return rows.slice(1).map((line) => {
    // Quoted fields may hold commas («California State University, East Bay», 2026-12-08).
    const cells = (line.match(/("([^"]|"")*"|[^,]*)(,|$)/g) ?? []).map((c) => c.replace(/,$/, ""));
    const [school, email, name] = cells.map((s) => s.trim().replace(/^"|"$/g, "").replace(/""/g, '"'));
    return { school, email, name: name || null };
  });
}

async function findSchool(db: D1Client, name: string): Promise<{ id: number; name: string } | null> {
  const res = await db.query<{ id: number; name: string }>(
    "SELECT id, name FROM schools WHERE name = ? OR common_name = ?", [name, name]);
  return res.results.length === 1 ? res.results[0] : null;
}

async function importContacts(file: string) {
  const db = createD1Client();
  let saved = 0;
  for (const r of parseCsv(file)) {
    if (!EMAIL_RE.test(r.email)) { console.error(`skip «${r.school}»: bad email «${r.email}»`); continue; }
    const school = await findSchool(db, r.school);
    if (!school) { console.error(`skip «${r.school}»: no single school match`); continue; }
    await db.query("UPDATE schools SET sid_email = ?, sid_name = ? WHERE id = ?", [r.email, r.name, school.id]);
    saved++;
  }
  console.log(`Saved ${saved} contacts`);
}

async function record(db: D1Client, schoolId: number, event: string, f: { to?: string; subject?: string; messageId?: string; detail?: string } = {}) {
  await db.query(
    "INSERT INTO photo_events (school_id, event, to_email, subject, message_id, detail) VALUES (?,?,?,?,?,?)",
    [schoolId, event, f.to ?? null, f.subject ?? null, f.messageId ?? null, f.detail ?? null],
  );
}

async function respond(name: string, keyword: string | null, note: string | null) {
  if (!keyword) throw new Error("Usage: --respond \"School\" granted|conditional|athlete-list|photographer-list|declined|forwarded|bounced|contact-changed|do-not-contact|note [--note \"text\"]");
  const { event, state } = parseResponse(keyword);
  const db = createD1Client();
  const school = await findSchool(db, name);
  if (!school) throw new Error(`No single school matches «${name}»`);
  await record(db, school.id, event, { detail: note ?? undefined });
  if (state) {
    await db.query(
      "UPDATE schools SET photo_permission = ?, photo_permission_at = datetime('now'), photo_permission_note = COALESCE(?, photo_permission_note) WHERE id = ?",
      [state, note, school.id]);
  }
  if ((REOPENING_EVENTS as readonly string[]).includes(event)) {
    // The address is dead or the person has left: drop it, and let the school be
    // contacted again once a new one is imported.
    await db.query("UPDATE schools SET sid_email = NULL, photo_permission = NULL, photo_permission_at = NULL WHERE id = ?", [school.id]);
  }
  console.log(`${school.name}: recorded ${event}${state ? ` → ${state}` : ""}`);
}

/**
 * Mark athletes a school approved by name (state athlete_list): photos then show for them
 * only. Every name must match exactly one athlete at the school, or nothing is written.
 */
async function clearAthletes(name: string, namesArg: string | null, dry: boolean) {
  const names = (namesArg ?? "").split(/[;,]/).map((n) => n.trim()).filter(Boolean);
  if (!names.length) throw new Error('Usage: --clear "School" --names "A; B; C" [--dry]');
  const db = createD1Client();
  const school = await findSchool(db, name);
  if (!school) throw new Error(`No single school matches «${name}»`);
  const roster = (await db.query<{ id: number; name: string; active: number; photo_cleared: number | null }>(
    "SELECT id, name, active, photo_cleared FROM athletes WHERE university = ?", [school.name])).results;
  const ids: number[] = [];
  const problems: string[] = [];
  for (const n of names) {
    const hits = roster.filter((r) => r.name.toLowerCase() === n.toLowerCase());
    const live = hits.filter((r) => r.active === 1);
    const pick = live.length === 1 ? live : hits;
    if (pick.length === 1) ids.push(pick[0].id);
    else problems.push(`«${n}»: ${pick.length} matches`);
  }
  if (problems.length) throw new Error(`Nothing written. ${problems.join("; ")}`);
  console.log(`${school.name}: ${ids.length} athletes to clear${dry ? " (dry run)" : ""}`);
  if (dry) return;
  for (const id of ids) await db.query("UPDATE athletes SET photo_cleared = 1 WHERE id = ?", [id]);
  await record(db, school.id, "athletes_cleared", { detail: names.join("; ") });
  console.log("done");
}

/** Set a photographer_list school's approved photographers and whether unnamed photos pass. */
async function setPhotographers(name: string, namesArg: string | null, unnamedArg: string | null) {
  const names = (namesArg ?? "").split(/[;,]/).map((n) => n.trim()).filter(Boolean);
  if (!names.length || !["yes", "no"].includes(unnamedArg ?? "")) {
    throw new Error('Usage: --photographers "School" --names "A; B" --unnamed-ok yes|no');
  }
  const db = createD1Client();
  const school = await findSchool(db, name);
  if (!school) throw new Error(`No single school matches «${name}»`);
  const list = photographerListValue(names);
  const unnamed = unnamedArg === "yes" ? 1 : 0;
  await db.query("UPDATE schools SET photo_photographers = ?, photo_unnamed_ok = ? WHERE id = ?", [list, unnamed, school.id]);
  await record(db, school.id, "photographers_set", { detail: `${names.join("; ")} | unnamed ${unnamedArg}` });
  console.log(`${school.name}: photographers «${list}», unnamed photos ${unnamed ? "allowed" : "blocked"}`);
}

/**
 * A school's own credit for its roster headshots (migration 089). Stored on the school
 * for new suggestions (suggest-photos.ts), and written onto what is already there: live
 * headshots (athlete photos with no photographer — article-sourced ones name theirs)
 * and pending suggestions.
 */
async function setHeadshotCredit(name: string, creditArg: string | null, photographerArg: string | null, dry: boolean) {
  if (creditArg === null) throw new Error('Usage: --headshot-credit "School" --credit "Line" [--photographer "Name"] [--dry]');
  const db = createD1Client();
  const school = await findSchool(db, name);
  if (!school) throw new Error(`No single school matches «${name}»`);
  const stored = { credit: creditArg.trim() || null, photographer: photographerArg?.trim() || null };
  const { credit, photographer } = headshotCredit(school.name, stored);
  // With {photographer} every photo keeps its own photographer (an article photo, or a
  // headshot whose page named one), so every live photo is rewritten, each with its name.
  // A name that was only the school's previous default is not the photo's own.
  const template = hasPhotographerPlaceholder(stored.credit);
  const live = (await db.query<{ id: number; name: string; own: string | null }>(
    `SELECT id, name,
            CASE WHEN photo_photographer = (SELECT photo_headshot_photographer FROM schools WHERE id = ?) THEN NULL
                 ELSE photo_photographer END AS own
       FROM athletes WHERE university = ? AND photo_url IS NOT NULL
       AND (? OR photo_photographer IS NULL OR photo_photographer = (SELECT photo_headshot_photographer FROM schools WHERE id = ?))`,
    [school.id, school.name, template ? 1 : 0, school.id])).results;
  const pending = (await db.query<{ id: number; own: string | null }>(
    `SELECT ps.id, ps.photographer AS own FROM photo_suggestions ps JOIN athletes a ON a.id = ps.athlete_id
      WHERE a.university = ? AND ps.status = 'pending' AND (? OR ps.photographer IS NULL)`,
    [school.name, template ? 1 : 0])).results;
  const lineFor = (own: string | null) => template ? headshotCredit(school.name, stored, own) : { credit, photographer };
  console.log(`${school.name}: «${credit}»${photographer ? `, photographer ${photographer}` : ""} → ${live.length} live photos, ${pending.length} pending suggestions${dry ? " (dry run)" : ""}`);
  for (const r of live) console.log(`  ${r.name}: «${lineFor(r.own).credit}»`);
  if (dry) return;
  await db.query("UPDATE schools SET photo_headshot_credit = ?, photo_headshot_photographer = ? WHERE id = ?",
    [stored.credit, stored.photographer, school.id]);
  for (const r of live) {
    const c = lineFor(r.own);
    await db.query("UPDATE athletes SET photo_credit = ?, photo_photographer = ? WHERE id = ?", [c.credit, c.photographer, r.id]);
  }
  for (const r of pending) {
    const c = lineFor(r.own);
    await db.query("UPDATE photo_suggestions SET credit = ?, photographer = ? WHERE id = ?", [c.credit, c.photographer, r.id]);
  }
  await record(db, school.id, "headshot_credit_set", { detail: `${credit}${photographer ? ` | ${photographer}` : ""}` });
  console.log("done");
}

async function status(conference: string | null) {
  const db = createD1Client();
  const rows = (await db.query<{ name: string; conference: string | null; state: string | null; email: string | null; note: string | null; last_at: string | null; last_event: string | null }>(
    `SELECT s.name, s.conference, s.photo_permission AS state, s.sid_email AS email, s.photo_permission_note AS note,
            (SELECT at FROM photo_events e WHERE e.school_id = s.id ORDER BY e.id DESC LIMIT 1) AS last_at,
            (SELECT event FROM photo_events e WHERE e.school_id = s.id ORDER BY e.id DESC LIMIT 1) AS last_event
     FROM schools s
     WHERE (s.sid_email IS NOT NULL OR s.photo_permission IS NOT NULL OR EXISTS (SELECT 1 FROM photo_events e WHERE e.school_id = s.id))
       AND (? IS NULL OR s.conference = ?)
     ORDER BY s.conference, s.name`, [conference, conference])).results;
  const now = new Date();
  const counts: Record<string, number> = {};
  for (const r of rows) {
    const st = r.state ?? "not contacted";
    counts[st] = (counts[st] ?? 0) + 1;
    const d = daysSince(r.last_at, now);
    console.log(`${(r.conference ?? "").padEnd(28)} ${r.name.padEnd(40)} ${st.padEnd(15)} ${(r.last_event ?? "-").padEnd(18)} ${d === null ? "" : d + "d ago"}  ${r.email ?? ""}${r.note ? "  [" + r.note + "]" : ""}`);
  }
  console.log(`\n${rows.length} schools: ` + Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(", "));

  // Athlete-list schools: our athletes the school has not approved by name show no photo
  // until Mikkel emails the school about them and records the yes with --clear.
  const waiting = (await db.query<{ school: string; name: string; sport: string }>(
    `SELECT s.name AS school, a.name, a.sport FROM schools s
       JOIN athletes a ON a.university = s.name
      WHERE s.photo_permission = 'athlete_list' AND (? IS NULL OR s.conference = ?)
        AND a.active = 1 AND a.home_country IN (${LIVE_COUNTRIES.map(() => "?").join(", ")})
        AND COALESCE(a.photo_cleared, 0) = 0
      ORDER BY s.name, a.name`, [conference, conference, ...LIVE_COUNTRIES])).results;
  if (waiting.length) {
    console.log(`\nNot approved by name yet (no photo until you email the school and run --clear):`);
    for (const w of waiting) console.log(`  ${w.school.padEnd(40)} ${w.name} (${w.sport})`);
  }
}

async function sendBrevo(to: string, email: { subject: string; text: string; html: string }): Promise<string> {
  const key = process.env.BREVO_API_KEY;
  if (!key) throw new Error("Missing BREVO_API_KEY");
  const res = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "api-key": key, "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      sender: SENDER,
      replyTo: { email: SENDER.email },
      to: [{ email: to }],
      subject: email.subject,
      textContent: email.text,
      htmlContent: email.html,
    }),
  });
  const body = await res.text();
  if (!res.ok) throw new Error(`Brevo ${res.status}: ${body.slice(0, 200)}`);
  return (JSON.parse(body) as { messageId?: string }).messageId ?? "";
}

interface Target { id: number; name: string; common_name: string | null; sid_email: string; sid_name: string | null }

async function sendRun(args: ReturnType<typeof parseArgs>) {
  const db = createD1Client();
  // Ready = has a contact, no state yet, and no send that a bounce hasn't cancelled.
  const targets = (await db.query<Target>(
    `SELECT s.id, s.name, s.common_name, s.sid_email, s.sid_name FROM schools s
     WHERE s.sid_email IS NOT NULL AND s.photo_permission IS NULL
       AND NOT EXISTS (SELECT 1 FROM photo_events e WHERE e.school_id = s.id AND e.event = 'sent'
                       AND NOT EXISTS (SELECT 1 FROM photo_events b WHERE b.school_id = s.id AND b.event IN ('bounced', 'contact_changed') AND b.id > e.id))
       AND (? IS NULL OR s.conference = ?)
     ORDER BY s.conference, s.name`, [args.conference, args.conference])).results;
  console.log(`${targets.length} schools ready (${args.send ? "SEND" : "dry run"}, limit ${args.limit})`);

  // The repo is public, so its Actions logs are too: there only counts are printed.
  const detail = (line: string) => { if (!args.publicLog) console.log(line); };
  let sent = 0;
  let failed = 0;
  let skipped = 0;
  for (const t of targets) {
    if (sent >= args.limit) break;
    // Pause BEFORE the 90-day check, so the check sees anything another run sent meanwhile
    // (2026-12-07: two runs started at once; one passed the check, paused, and nearly re-sent AIC).
    if (args.send && sent > 0) await new Promise((r) => setTimeout(r, pauseMs(args.pause)));
    const state = await db.query<{ p: string | null }>("SELECT photo_permission AS p FROM schools WHERE id = ?", [t.id]);
    if (state.results[0]?.p != null) {
      skipped++;
      detail(`skip ${t.name}: state is now ${state.results[0].p}`);
      continue;
    }
    const last = await db.query<{ at: string }>(
      "SELECT MAX(at) AS at FROM photo_events WHERE event = 'sent' AND lower(to_email) = lower(?)", [t.sid_email]);
    if (!emailCooledDown(last.results[0]?.at ?? null, new Date())) {
      skipped++;
      detail(`skip ${t.name}: ${t.sid_email} was mailed in the last 90 days`);
      continue;
    }
    // The school's own short name in the text («Stony Brook Athletics», not «State
    // University of New York at Stony Brook Athletics») — Mikkel 2026-11-04.
    const email = buildPermissionEmail({ schoolName: EMAIL_SCHOOL_NAMES[t.name] ?? (t.common_name || t.name), contactName: t.sid_name, liveSites: LIVE_SITES, note: SCHOOL_NOTES[t.name] });
    detail(`\n--- ${t.name}\nTo: ${t.sid_email}\nSubject: ${email.subject}\n\n${email.text}`);
    sent++;
    if (!args.send) continue;
    try {
      const id = await sendBrevo(t.sid_email, email);
      await record(db, t.id, "sent", { to: t.sid_email, subject: email.subject, messageId: id });
      await db.query("UPDATE schools SET photo_permission = 'asked', photo_permission_at = datetime('now') WHERE id = ?", [t.id]);
      detail(`sent (${id})`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      await record(db, t.id, "failed", { to: t.sid_email, subject: email.subject, detail: msg });
      failed++;
      // The reason is in photo_events; it can quote the address, so not in a public log.
      console.error(args.publicLog ? "FAILED: one send (reason in photo_events)" : `FAILED ${t.name}: ${msg}`);
    }
  }
  console.log(`${args.send ? "Sent" : "Would send"} ${sent - failed}, failed ${failed}, skipped ${skipped}`);
  if (failed) process.exitCode = 1; // so a scheduled run alerts instead of looking green
}

async function main() {
  const args = parseArgs();
  if (args.importFile) return importContacts(args.importFile);
  if (args.respond) return respond(args.respond, args.keyword, args.note);
  if (args.clear) return clearAthletes(args.clear, args.names, args.dry);
  if (args.headshotCredit) return setHeadshotCredit(args.headshotCredit, args.credit, args.photographer, args.dry);
  if (args.photographers) return setPhotographers(args.photographers, args.names, args.unnamedOk);
  if (args.status) return status(args.conference);
  return sendRun(args);
}

main().catch((e) => { console.error(e); process.exit(1); });
