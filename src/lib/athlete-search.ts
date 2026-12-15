/**
 * Finding and linking athletes in the admin article forms.
 *
 * The forms used to offer every active athlete of the site in one <select>:
 * 2,940 rows on .co.uk, sorted by sport and then name, so linking Riley
 * Moloney meant scrolling the soccer block by hand (Mikkel, 2026-12-15).
 * They now load a slim option list once (getAthleteOptions in admin.ts) and
 * filter it as you type, in the browser, so no keystroke costs a D1 read.
 *
 * Pure functions, shared by the picker, the API routes and the test.
 */

/** What a picker needs to know about an athlete. */
export interface AthleteOption {
  id: number;
  name: string;
  sport: string;
  university: string;
}

/**
 * Lower-case, accents and Nordic letters folded, so "moller-jensen",
 * "Møller-Jensen" and MLS's "Moller-Jensen" all find the same row.
 */
export function foldForSearch(s: string): string {
  return s
    .toLowerCase()
    .replace(/ø/g, "o")
    .replace(/æ/g, "ae")
    .replace(/å/g, "a")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * The options matching every word of the query, in name, school or sport.
 * A name that starts with the query ranks first, then a name with a part (e.g.
 * the surname) starting with it, then a name containing it, then matches on
 * school/sport only; alphabetical within each group.
 */
export function searchAthletes(
  options: AthleteOption[],
  query: string,
  { limit = 15, exclude = [] as number[] } = {},
): AthleteOption[] {
  const words = foldForSearch(query).split(" ").filter(Boolean);
  if (words.length === 0) return [];
  const skip = new Set(exclude);
  const q = words.join(" ");
  const scored: Array<{ o: AthleteOption; rank: number }> = [];
  for (const o of options) {
    if (skip.has(o.id)) continue;
    const name = foldForSearch(o.name);
    const hay = `${name} ${foldForSearch(o.university)} ${foldForSearch(o.sport)}`;
    if (!words.every((w) => hay.includes(w))) continue;
    const rank = name.startsWith(q) ? 0
      : name.split(" ").some((part) => part.startsWith(q)) ? 1
      : name.includes(q) ? 2 : 3;
    scored.push({ o, rank });
  }
  scored.sort((a, b) => a.rank - b.rank || a.o.name.localeCompare(b.o.name));
  return scored.slice(0, limit).map((s) => s.o);
}

/** How an option reads in the list and on a chip. */
export function athleteLabel(o: AthleteOption): string {
  return `${o.name} — ${o.sport}, ${o.university}`;
}

/**
 * The article_athletes rows an article should have: its subject as 'primary',
 * everyone else named in it as 'featured'. Duplicates and the subject's own id
 * among the others are dropped; ids must be positive integers.
 */
export function articleAthleteRows(
  primaryId: number | null,
  otherIds: number[],
): Array<{ athlete_id: number; role: "primary" | "featured" }> {
  const valid = (n: unknown): n is number => Number.isInteger(n) && (n as number) > 0;
  const rows: Array<{ athlete_id: number; role: "primary" | "featured" }> = [];
  const seen = new Set<number>();
  if (valid(primaryId)) {
    rows.push({ athlete_id: primaryId, role: "primary" });
    seen.add(primaryId);
  }
  for (const id of otherIds) {
    if (!valid(id) || seen.has(id)) continue;
    seen.add(id);
    rows.push({ athlete_id: id, role: "featured" });
  }
  return rows;
}

/** A request body's id list, or undefined when the field was not sent. */
export function parseIdList(raw: unknown): number[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) return [];
  return raw.map((x) => Number(x)).filter((n) => Number.isInteger(n) && n > 0);
}
