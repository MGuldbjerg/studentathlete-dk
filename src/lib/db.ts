import { getCloudflareContext } from "@opennextjs/cloudflare";
import { DEFAULT_COUNTRY, countryProfile } from "./countries";
import { contentCountry } from "./site-server";
import type { Article, ArticleListItem, Athlete, School } from "./types";
import { ARTICLE_LIST_SELECT, toListItem } from "./article-list";
import { cardReadySql } from "./seo";
import { readNextQuery, pickReadNext } from "./read-next";
import { SPORT_ACTIVE_COUNTS_SQL, activeBySport, countsForSport, type SportActiveCount } from "./sport-counts";
import { isSportKey } from "./sports";
import { recordsOf } from "./athlete-hub";
import { seasonFromDate } from "./athlete-events";
import type { AthleteEventRow } from "./athlete-events";
import { MOCK_ARTICLES, MOCK_ATHLETES, MOCK_SCHOOLS } from "./mock-data";
import { articlePhotoClearedSql, gatePhoto } from "./photo-permission";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function getDB(): Promise<any | null> {
  try {
    const ctx = await getCloudflareContext({ async: true });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (ctx.env as any).DB ?? null;
  } catch {
    return null;
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function getEnv(): Promise<Record<string, any>> {
  try {
    const ctx = await getCloudflareContext({ async: true });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return ctx.env as any;
  } catch {
    return {};
  }
}

/**
 * Hvilket lands indhold hentes der? Nationalitet er DATA (migration 034), så
 * listerne filtrerer eksplicit i stedet for at antage at "alle rækker" er danske.
 *
 * **Uden argument afgøres landet af VÆRTEN**, ikke af en konstant. Det var
 * fejlen ved UK-launchen: filtrene fandtes, men ingen kalder sendte et land med,
 * så hvert site fik standardlandets indhold — .co.uk viste danske atleter og et
 * sitemap identisk med .dk's, altså en dublet. Ingen side kaldte forkert; det
 * var defaulten der var forkert.
 *
 * Uden request-kontekst (byggetid, scripts, tests) falder `contentCountry()`
 * tilbage til standardsitet, præcis som før. I admin er svaret landevælgerens
 * land, ikke værtens — se `contentCountry()`.
 */
export async function siteCountry(country?: string): Promise<string> {
  if (country) return country.toUpperCase();
  try {
    return (await contentCountry()).toUpperCase();
  } catch {
    return DEFAULT_COUNTRY.toUpperCase();
  }
}

/**
 * Read-through cache for the handful of aggregates the site renders constantly.
 *
 * Measured 2026-09-05: three `athletes` aggregates were 43 % of the day's D1
 * rows read (821k of 1.93M) across only 280 runs. There are 2,823 active
 * athletes, so each run walked nearly the whole set to produce a few numbers.
 * No index fixes that — the scans need columns (`sport`, `name`) no index
 * covers. The fix is to stop asking 280 times a day.
 *
 * The cache heals itself: the first render to find a row older than the TTL
 * recomputes and writes it back, so there is no cron to forget and a dropped
 * table costs nothing but one slow render. Every failure path falls through to
 * `compute()` — a missing table (before migration 049), a bad row, a write that
 * does not land. The cache can only ever make this cheaper, never wrong.
 *
 * TTL is deliberately short. At ~11 renders/hour a 60-minute window still cuts
 * the work by ~90 %, and an hour is close enough for counts that change when a
 * roster scrape lands.
 */
export const STATS_TTL_MINUTES = 60;

export async function cachedStat<T>(
  key: string,
  country: string,
  compute: () => Promise<T>,
): Promise<T> {
  const db = await getDB();
  if (!db) return compute();

  try {
    const row = (await db
      .prepare(
        `SELECT value FROM stats_cache
          WHERE key = ? AND country = ?
            AND computed_at >= datetime('now', ?)`,
      )
      .bind(key, country, `-${STATS_TTL_MINUTES} minutes`)
      .first()) as { value: string } | null;
    if (row?.value) return JSON.parse(row.value) as T;
  } catch {
    /* no table, unreadable row — fall through and compute */
  }

  const fresh = await compute();

  try {
    await db
      .prepare(
        `INSERT OR REPLACE INTO stats_cache (key, country, value, computed_at)
         VALUES (?, ?, ?, datetime('now'))`,
      )
      .bind(key, country, JSON.stringify(fresh))
      .run();
  } catch {
    /* a cache that cannot be written is still a correct page */
  }

  return fresh;
}

export const ARTICLE_SELECT = `
  a.id, a.title, a.slug, a.summary, a.content, a.article_type, a.index_words,
  a.author, a.author_role, a.cover_image_url, a.published, a.published_at,
  a.created_at, a.updated_at, a.athlete_id, a.source_url,
  a.model_used, a.llm_provider, a.original_content, a.featured,
  a.correction_note, a.corrected_at,
  a.fabrication_risk, a.fact_flags, a.story_id,
  a.country, a.photo_url, a.photo_photographer, a.photo_school, a.photo_source_url,
  CASE WHEN a.photo_url IS NULL THEN NULL
       ELSE (SELECT ps.photo_permission FROM schools ps WHERE ps.name = a.photo_school LIMIT 1) END AS photo_school_permission,
  CASE WHEN a.photo_url IS NULL THEN NULL
       ELSE (SELECT ps.common_name FROM schools ps WHERE ps.name = a.photo_school LIMIT 1) END AS photo_school_common_name,
  CASE WHEN a.photo_url IS NULL THEN NULL
       ELSE (SELECT ps.photo_headshot_credit FROM schools ps WHERE ps.name = a.photo_school LIMIT 1) END AS photo_school_credit,
  CASE WHEN a.photo_url IS NULL THEN NULL
       ELSE (SELECT ps.photo_headshot_photographer FROM schools ps WHERE ps.name = a.photo_school LIMIT 1) END AS photo_school_photographer,
  CASE WHEN a.photo_url IS NULL THEN NULL
       ELSE (SELECT ps.photo_photographers FROM schools ps WHERE ps.name = a.photo_school LIMIT 1) END AS photo_school_photographers,
  CASE WHEN a.photo_url IS NULL THEN NULL
       ELSE (SELECT ps.photo_unnamed_ok FROM schools ps WHERE ps.name = a.photo_school LIMIT 1) END AS photo_school_unnamed_ok,
  ${articlePhotoClearedSql("a")} AS photo_athletes_cleared,
  ${cardReadySql("a")} AS card_ready,
  at.name as athlete_name, at.sport, at.slug as athlete_slug
`;

// ─── Artikler ────────────────────────────────────────────────────────────────

export async function getLatestArticles(limit = 5, country?: string): Promise<ArticleListItem[]> {
  const db = await getDB();
  if (!db) {
    return MOCK_ARTICLES
      .filter((a) => a.published === 1)
      .sort((a, b) => (b.published_at ?? "").localeCompare(a.published_at ?? ""))
      .slice(0, limit).map(toListItem);
  }
  try {
    const r = await db
      .prepare(
        `SELECT ${ARTICLE_LIST_SELECT}
         FROM articles a
         LEFT JOIN athletes at ON a.athlete_id = at.id
         WHERE a.published = 1 AND a.country = ?
         ORDER BY a.published_at DESC LIMIT ?`
      )
      .bind(await siteCountry(country), limit)
      .all();
    return (r.results ?? []) as ArticleListItem[];
  } catch { return []; }
}

/** Fastgjorte artikler til forsidens karrusel (nyeste først). */
export async function getFeaturedArticles(limit = 5, country?: string): Promise<ArticleListItem[]> {
  const db = await getDB();
  if (!db) return [];
  try {
    const r = await db
      .prepare(
        `SELECT ${ARTICLE_LIST_SELECT}
         FROM articles a
         LEFT JOIN athletes at ON a.athlete_id = at.id
         WHERE a.published = 1 AND a.featured = 1 AND a.country = ?
         ORDER BY a.published_at DESC LIMIT ?`,
      )
      .bind(await siteCountry(country), limit)
      .all();
    return (r.results ?? []) as ArticleListItem[];
  } catch {
    return [];
  }
}

/**
 * Artiklen med den slug — PÅ DETTE SITE. Et andet lands artikel giver `null`
 * (altså 404), i stedet for at ligge på begge domæner som en dublet.
 */
/**
 * En databasefejl er IKKE «findes ikke».
 * =====================================
 *
 * Opslag pr. slug returnerede `null` både når atleten ikke fandtes, og når D1
 * svarede med en fejl — og siden kalder `notFound()` på `null`. Resultatet så
 * man 2. september: D1's daglige læsegrænse blev ramt, og
 * `/atleter/sebastian-tirsgaard-larsen` begyndte at svare **404** til alle,
 * Google inklusive. 404 betyder «denne side findes ikke, glem den»; 500
 * betyder «prøv igen senere». Vi sagde det første om hver eneste atlet på
 * sitet, mens vi netop kæmpede for at få .co.uk indekseret.
 *
 * Derfor: en fejl kastes videre. Next viser fejlsiden (5xx), crawleren kommer
 * igen, og siden beholder sin plads i indekset. Kun et TOMT svar er «findes
 * ikke».
 */
function rethrowDbError(err: unknown, what: string): never {
  const msg = err instanceof Error ? err.message : String(err);
  throw new Error(`D1-opslag fejlede (${what}): ${msg}`);
}

export async function getArticleBySlug(slug: string, country?: string): Promise<Article | null> {
  const db = await getDB();
  if (!db) {
    return MOCK_ARTICLES.find((a) => a.slug === slug && a.published === 1) ?? null;
  }
  try {
    const r = await db
      .prepare(
        `SELECT ${ARTICLE_SELECT}
         FROM articles a
         LEFT JOIN athletes at ON a.athlete_id = at.id
         WHERE a.slug = ? AND a.published = 1 AND a.country = ?`
      )
      .bind(slug, await siteCountry(country))
      .first();
    return (r as Article) ?? null;
  } catch (err) { rethrowDbError(err, "artikel"); }
}

export async function getArticles({
  q = "", sport = "", limit = 18, offset = 0, country,
}: { q?: string; sport?: string; limit?: number; offset?: number; country?: string } = {}): Promise<ArticleListItem[]> {
  const db = await getDB();
  if (!db) {
    let filtered = MOCK_ARTICLES.filter((a) => a.published === 1);
    if (q) {
      const lq = q.toLowerCase();
      filtered = filtered.filter(
        (a) =>
          a.title.toLowerCase().includes(lq) ||
          (a.summary ?? "").toLowerCase().includes(lq) ||
          (a.athlete_name ?? "").toLowerCase().includes(lq),
      );
    }
    if (sport) {
      filtered = filtered.filter((a) => a.sport === sport);
    }
    return filtered
      .sort((a, b) => (b.published_at ?? "").localeCompare(a.published_at ?? ""))
      .slice(offset, offset + limit).map(toListItem);
  }
  try {
    const conditions: string[] = ["a.published = 1", "a.country = ?"];
    const params: (string | number)[] = [await siteCountry(country)];
    if (q) {
      conditions.push("(a.title LIKE ? OR a.summary LIKE ? OR at.name LIKE ?)");
      params.push(`%${q}%`, `%${q}%`, `%${q}%`);
    }
    if (sport) { conditions.push("at.sport = ?"); params.push(sport); }
    params.push(limit, offset);
    const r = await db
      .prepare(
        `SELECT ${ARTICLE_LIST_SELECT}
         FROM articles a
         LEFT JOIN athletes at ON a.athlete_id = at.id
         WHERE ${conditions.join(" AND ")}
         ORDER BY a.published_at DESC LIMIT ? OFFSET ?`
      )
      .bind(...params)
      .all();
    return (r.results ?? []) as ArticleListItem[];
  } catch { return []; }
}

/**
 * Antal artikler der matcher SAMME filtre som `getArticles`. Bruges til
 * paginering på arkivsiden — derfor skal WHERE-delen holdes identisk med
 * getArticles ovenfor, ellers viser sidetallet noget andet end listen.
 */
export async function countArticles({
  q = "", sport = "", country,
}: { q?: string; sport?: string; country?: string } = {}): Promise<number> {
  const db = await getDB();
  if (!db) {
    let filtered = MOCK_ARTICLES.filter((a) => a.published === 1);
    if (q) {
      const lq = q.toLowerCase();
      filtered = filtered.filter(
        (a) =>
          a.title.toLowerCase().includes(lq) ||
          (a.summary ?? "").toLowerCase().includes(lq) ||
          (a.athlete_name ?? "").toLowerCase().includes(lq),
      );
    }
    if (sport) filtered = filtered.filter((a) => a.sport === sport);
    return filtered.length;
  }
  try {
    const conditions: string[] = ["a.published = 1", "a.country = ?"];
    const params: (string | number)[] = [await siteCountry(country)];
    if (q) {
      conditions.push("(a.title LIKE ? OR a.summary LIKE ? OR at.name LIKE ?)");
      params.push(`%${q}%`, `%${q}%`, `%${q}%`);
    }
    if (sport) { conditions.push("at.sport = ?"); params.push(sport); }
    const r = await db
      .prepare(
        `SELECT COUNT(*) AS n
         FROM articles a
         LEFT JOIN athletes at ON a.athlete_id = at.id
         WHERE ${conditions.join(" AND ")}`
      )
      .bind(...params)
      .all();
    return Number((r.results?.[0] as { n?: number } | undefined)?.n ?? 0);
  } catch { return 0; }
}

export interface SiteCounts {
  athletes: number;
  universities: number;
  sports: number;
  newThisWeek: number;
}

/**
 * Tallene til forsidens datastribe. Kun størrelser vi FAKTISK har i basen —
 * ingen personlige rekorder eller ranglister (se mockup-noten): antal aktive
 * atleter, hvor mange universiteter de går på, hvor mange sportsgrene de
 * fordeler sig over, og hvor mange artikler der er udkommet de sidste syv dage.
 */
export async function getSiteCounts(country?: string): Promise<SiteCounts> {
  const db = await getDB();
  const code = await siteCountry(country);
  if (!db) {
    const active = MOCK_ATHLETES.filter((a) => a.active === 1);
    return {
      athletes: active.length,
      universities: new Set(active.map((a) => a.university)).size,
      sports: new Set(active.map((a) => a.sport)).size,
      newThisWeek: 0,
    };
  }
  try {
    // The athlete aggregate is cached; the 7-day article count is not. The
    // article table is small, and it is the number that moves when Mikkel
    // publishes — an hour of staleness there would be visible.
    const [who, fresh] = await Promise.all([
      cachedStat<{ athletes: number; universities: number; sports: number }>(
        "site_counts",
        code,
        async () => {
          const r = (await db
            .prepare(
              `SELECT COUNT(*) AS athletes,
                      COUNT(DISTINCT university) AS universities,
                      COUNT(DISTINCT sport) AS sports
               FROM athletes WHERE active = 1 AND home_country = ?`
            )
            .bind(code)
            .first()) as { athletes?: number; universities?: number; sports?: number } | null;
          return {
            athletes: Number(r?.athletes ?? 0),
            universities: Number(r?.universities ?? 0),
            sports: Number(r?.sports ?? 0),
          };
        },
      ),
      db
        .prepare(
          `SELECT COUNT(*) AS n FROM articles
           WHERE published = 1 AND country = ?
             AND published_at >= datetime('now', '-7 days')`
        )
        .bind(code)
        .first(),
    ]);
    return {
      athletes: who.athletes,
      universities: who.universities,
      sports: who.sports,
      newThisWeek: Number((fresh as { n?: number } | null)?.n ?? 0),
    };
  } catch {
    return { athletes: 0, universities: 0, sports: 0, newThisWeek: 0 };
  }
}

/**
 * Athletes per (sport, active) on a site, cached hourly — the home page's sport
 * bands and every sport landing page read this one row (see sport-counts.ts).
 * A new key, not `sport_counts`: that row holds the older shape, and a cache
 * read must never meet a shape it does not expect.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function sportActiveCounts(db: any, code: string): Promise<SportActiveCount[]> {
  return cachedStat<SportActiveCount[]>("sport_active_counts", code, async () => {
    const r = await db.prepare(SPORT_ACTIVE_COUNTS_SQL).bind(code).all();
    return (r.results ?? []) as SportActiveCount[];
  });
}

/** Sports with active athletes on the site, largest first: the digest's tick boxes. Reads the cached row. */
export async function getDigestSports(country?: string): Promise<string[]> {
  const db = await getDB();
  if (!db) return [];
  const code = await siteCountry(country);
  try {
    return [...activeBySport(await sportActiveCounts(db, code))]
      .filter(([sport, n]) => n > 0 && sport !== "other" && isSportKey(sport))
      .sort((a, b) => b[1] - a[1])
      .map(([sport]) => sport);
  } catch {
    return [];
  }
}

export interface SportGroup {
  sport: string;
  athleteCount: number;
  articles: ArticleListItem[];
}

/**
 * Artikler grupperet efter sport til forsidens tekstbånd. Ét opslag henter de
 * seneste artikler bredt, ét henter atlet-antal pr. sport — grupperingen sker
 * i JS, så vi undgår et opslag pr. sportsgren.
 *
 * `excludeIds` holder båndet fri af de artikler forsiden allerede har vist
 * længere oppe; sportsgrene sorteres efter nyeste artikel.
 */
export async function getArticlesGroupedBySport({
  sports = 4, perSport = 2, excludeIds = [], country,
}: {
  sports?: number; perSport?: number; excludeIds?: number[]; country?: string;
} = {}): Promise<SportGroup[]> {
  const db = await getDB();
  const code = await siteCountry(country);
  if (!db) return [];
  try {
    const [recent, counts] = await Promise.all([
      db
        .prepare(
          `SELECT ${ARTICLE_LIST_SELECT}
           FROM articles a
           LEFT JOIN athletes at ON a.athlete_id = at.id
           WHERE a.published = 1 AND a.country = ? AND at.sport IS NOT NULL
           ORDER BY a.published_at DESC LIMIT 60`
        )
        .bind(code)
        .all(),
      sportActiveCounts(db, code),
    ]);

    const perSportCount = activeBySport(counts);

    const skip = new Set(excludeIds);
    const grouped = new Map<string, ArticleListItem[]>();
    for (const a of (recent.results ?? []) as ArticleListItem[]) {
      if (!a.sport || skip.has(a.id)) continue;
      const bucket = grouped.get(a.sport) ?? [];
      if (bucket.length >= perSport) continue;
      bucket.push(a);
      grouped.set(a.sport, bucket);
    }

    // Rækkefølgen fra SQL er nyeste først, så Map'ens indsættelsesorden er
    // allerede "sport med den friskeste artikel først".
    return [...grouped.entries()]
      .slice(0, sports)
      .map(([sport, articles]) => ({
        sport,
        athleteCount: perSportCount.get(sport) ?? 0,
        articles,
      }));
  } catch { return []; }
}

export async function getArticlesByAthleteId(
  athleteId: number, limit = 6, country?: string
): Promise<ArticleListItem[]> {
  const db = await getDB();
  if (!db) {
    return MOCK_ARTICLES
      .filter((a) => a.athlete_id === athleteId && a.published === 1)
      .sort((a, b) => (b.published_at ?? "").localeCompare(a.published_at ?? ""))
      .slice(0, limit).map(toListItem);
  }
  try {
    const r = await db
      .prepare(
        `SELECT ${ARTICLE_LIST_SELECT}
         FROM articles a
         LEFT JOIN athletes at ON a.athlete_id = at.id
         WHERE a.published = 1 AND a.country = ?
           AND a.id IN (SELECT id FROM articles WHERE athlete_id = ?
                        UNION SELECT article_id FROM article_athletes WHERE athlete_id = ?)
         ORDER BY a.published_at DESC LIMIT ?`
      )
      // About the athlete OR naming them (article_athletes): an athlete who is
      // public only through a team-mate's article must not show «No articles
      // yet» — 35 .co.uk profiles did (site-check, 2026-10-12). Both halves
      // of the UNION are index lookups.
      .bind(await siteCountry(country), athleteId, athleteId, limit)
      .all();
    return (r.results ?? []) as ArticleListItem[];
  } catch { return []; }
}

export async function getArticlesByUniversity(
  university: string, limit = 4, country?: string
): Promise<ArticleListItem[]> {
  const db = await getDB();
  if (!db) {
    const athleteIds = MOCK_ATHLETES
      .filter((a) => a.university === university)
      .map((a) => a.id);
    return MOCK_ARTICLES
      .filter((a) => a.athlete_id !== null && athleteIds.includes(a.athlete_id) && a.published === 1)
      .sort((a, b) => (b.published_at ?? "").localeCompare(a.published_at ?? ""))
      .slice(0, limit).map(toListItem);
  }
  try {
    const r = await db
      .prepare(
        `SELECT ${ARTICLE_LIST_SELECT}
         FROM articles a
         LEFT JOIN athletes at ON a.athlete_id = at.id
         WHERE at.university = ? AND a.published = 1 AND a.country = ?
         ORDER BY a.published_at DESC LIMIT ?`
      )
      .bind(university, await siteCountry(country), limit)
      .all();
    return (r.results ?? []) as ArticleListItem[];
  } catch { return []; }
}

/**
 * «Read next» under an article (src/lib/read-next.ts): up to four of this
 * site's articles — same athlete, then sport, then school, then newest. One
 * D1 round trip; each tier walks an index to its LIMIT.
 */
export async function getReadNext(
  article: { id: number; athlete_id: number | null; sport?: string | null },
  country?: string,
): Promise<ArticleListItem[]> {
  const db = await getDB();
  if (!db) {
    const by = (f: (a: Article) => boolean, tier: number) => MOCK_ARTICLES
      .filter((a) => a.published === 1 && f(a))
      .map((a) => ({ ...toListItem(a), tier }));
    const uni = MOCK_ATHLETES.find((x) => x.id === article.athlete_id)?.university;
    const uniIds = new Set(MOCK_ATHLETES.filter((x) => uni && x.university === uni).map((x) => x.id));
    return pickReadNext([
      ...by((a) => article.athlete_id != null && a.athlete_id === article.athlete_id, 1),
      ...by((a) => !!article.sport && a.sport === article.sport, 2),
      ...by((a) => a.athlete_id != null && uniIds.has(a.athlete_id), 3),
      ...by(() => true, 4),
    ], article.id);
  }
  try {
    const { sql, params } = readNextQuery({
      articleId: article.id,
      country: await siteCountry(country),
      athleteId: article.athlete_id ?? null,
      sport: article.sport ?? null,
    });
    const r = await db.prepare(sql).bind(...params).all();
    return pickReadNext((r.results ?? []) as (ArticleListItem & { tier: number })[], article.id);
  } catch { return []; }
}

// ─── Atleter ─────────────────────────────────────────────────────────────────

/**
 * Atleten med den slug — PÅ DETTE SITE. Et andet lands atlet giver `null`, så
 * profilen kun findes ét sted (samme grund som `getArticleBySlug`).
 */
/**
 * Does athlete `a` have a published article — as its subject (articles.athlete_id)
 * or named in one (article_athletes)? Both lookups are indexed. Decides whether
 * a school is indexed where the site sets `profileIndexMinArticles`.
 */
const hasArticleSql = (t: string) => `(EXISTS (SELECT 1 FROM articles ar WHERE ar.athlete_id = ${t}.id AND ar.published = 1)
  OR EXISTS (SELECT 1 FROM article_athletes aa JOIN articles ar ON ar.id = aa.article_id
             WHERE aa.athlete_id = ${t}.id AND ar.published = 1))`;
const HAS_ARTICLE_SQL = hasArticleSql("a");

/**
 * How many published articles are about athlete `t` or name it. Two indexed
 * counts, not one with OR (an OR across the two keys would scan `articles`);
 * the second leaves out articles already counted as the subject.
 */
const articleCountSql = (t: string) => `((SELECT COUNT(*) FROM articles ar WHERE ar.athlete_id = ${t}.id AND ar.published = 1)
  + (SELECT COUNT(*) FROM article_athletes aa JOIN articles ar ON ar.id = aa.article_id
     WHERE aa.athlete_id = ${t}.id AND ar.published = 1 AND ar.athlete_id IS NOT ${t}.id))`;

/**
 * The condition that keeps a listing to PUBLIC profiles on this site
 * (CountryProfile.profilePublicMinArticles), or "" where every profile is
 * public. One article is the common case and costs two index probes (EXISTS);
 * a higher bar counts.
 */
function publicAthleteClause(code: string, t = "a"): string {
  const min = countryProfile(code).profilePublicMinArticles;
  if (min <= 0) return "";
  const articles = min === 1 ? hasArticleSql(t) : `${articleCountSql(t)} >= ${min}`;
  return `AND (${articles} OR ${hasStatsSql(t)})`;
}

/**
 * Does athlete `t` have this season's stats from the school's own page
 * (athlete_season_stats, migration 067)? Such a profile has real, dated
 * numbers and is public and indexed even before we have written about the
 * athlete (Mikkel 2026-10-12, PLAN-adsense-uk.md). Primary-key lookup. The
 * season is a literal from our own clock, never input.
 */
const hasStatsSql = (t: string) =>
  `EXISTS (SELECT 1 FROM athlete_season_stats st WHERE st.athlete_id = ${t}.id AND st.season = '${seasonFromDate(null)}' AND st.games > 0)`;

/**
 * The word floor on indexable pages (PLAN-content-floor-uk.md, step 6;
 * CountryProfile.indexMinWords, 0 = none). `index_words` is counted daily by
 * pipeline/report/index-words.ts with the page's own text builder; NULL = not
 * counted yet, judged by the older rules alone.
 */
export function meetsWordFloor(words: number | null | undefined, code: string): boolean {
  const floor = countryProfile(code).indexMinWords ?? 0;
  return floor <= 0 || words == null || words >= floor;
}

/** SQL: the row `t` (an athlete or an article) meets the word floor — listings and the sitemap. */
function listedClause(code: string, t = "a"): string {
  const floor = countryProfile(code).indexMinWords ?? 0;
  return floor > 0 ? `AND (${t}.index_words IS NULL OR ${t}.index_words >= ${floor})` : "";
}

/** SQL: school `t` is not counted under the floor on this site (school_index). */
function listedSchoolClause(code: string, t = "schools"): string {
  const floor = countryProfile(code).indexMinWords ?? 0;
  return floor > 0 ? `AND ${t}.id NOT IN (SELECT school_id FROM school_index WHERE country = '${code}' AND words < ${floor})` : "";
}

/** A school page's counted words on a site (school_index), or null. Primary-key lookup. */
export async function getSchoolIndexWords(schoolId: number, country?: string): Promise<number | null> {
  const db = await getDB();
  if (!db) return null;
  try {
    const r = (await db.prepare(`SELECT words FROM school_index WHERE country = ? AND school_id = ?`)
      .bind(await siteCountry(country), schoolId).first()) as { words: number } | null;
    return r?.words ?? null;
  } catch { return null; }
}

/** Stats cached per site must not mix the filtered and the unfiltered answer. */
const publicKey = (key: string, code: string) =>
  countryProfile(code).profilePublicMinArticles > 0 ? `${key}_public` : key;

export async function getAthleteBySlug(slug: string, country?: string): Promise<Athlete | null> {
  const db = await getDB();
  if (!db) {
    return MOCK_ATHLETES.find((a) => a.slug === slug) ?? null;
  }
  try {
    // Skolens slug kommer med i SAMME forespørgsel. Et separat opslag ville
    // være en ekstra rundtur pr. profilvisning; joinen koster ingenting efter
    // migration-057 (indeks på schools.name) — uden det var den en fuld scan.
    const r = await db
      .prepare(
        `SELECT a.*, s.slug AS school_slug, s.photo_permission AS school_photo_permission,
                s.photo_photographers AS school_photo_photographers, s.photo_unnamed_ok AS school_photo_unnamed_ok,
                s.common_name AS school_common_name, s.photo_headshot_credit AS school_photo_credit,
                s.photo_headshot_photographer AS school_photo_photographer,
                ${HAS_ARTICLE_SQL} AS has_article, ${hasStatsSql("a")} AS has_stats,
                ${articleCountSql("a")} AS article_count
           FROM athletes a
           LEFT JOIN schools s ON s.name = a.university
          WHERE a.slug = ? AND a.home_country = ?`,
      )
      .bind(slug, await siteCountry(country))
      .first();
    // Photo gate at read time: a school that declined shows no photo (src/lib/photo-permission.ts).
    const athlete = (r as Athlete | null) ?? null;
    return athlete ? gatePhoto(athlete, athlete.school_photo_permission) : null;
  } catch (err) { rethrowDbError(err, "atlet"); }
}

/**
 * Every athlete an article is about, the primary athlete first.
 *
 * `article_athletes` links an article to all athletes it covers (role
 * 'primary' or 'featured'); the article row itself names only the primary one.
 * The fact cards at the bottom of an article showed that one alone, so a
 * report naming five British players had a card for one (Mikkel, 2026-10-07).
 * Only athletes of the site's own country are returned, like getAthleteBySlug.
 */
export async function getArticleAthletes(articleId: number, country?: string): Promise<Athlete[]> {
  const db = await getDB();
  if (!db) return [];
  try {
    const r = await db
      .prepare(
        `SELECT a.*, s.slug AS school_slug, s.photo_permission AS school_photo_permission,
                s.photo_photographers AS school_photo_photographers, s.photo_unnamed_ok AS school_photo_unnamed_ok,
                s.common_name AS school_common_name, s.photo_headshot_credit AS school_photo_credit,
                s.photo_headshot_photographer AS school_photo_photographer
           FROM article_athletes aa
           JOIN athletes a ON a.id = aa.athlete_id
           LEFT JOIN schools s ON s.name = a.university
          WHERE aa.article_id = ? AND a.home_country = ?
          ORDER BY (aa.role = 'primary') DESC, a.name`,
      )
      .bind(articleId, await siteCountry(country))
      .all();
    // Photo gate at read time, same as getAthleteBySlug.
    return ((r.results ?? []) as Athlete[]).map((a) => gatePhoto(a, a.school_photo_permission));
  } catch (err) { rethrowDbError(err, "artiklens atleter"); }
}

/**
 * Slår en NEDLAGT atlet-slug op → atletens nuværende slug (301-mål).
 *
 * Slugs dør på to måder: skolen ændrer atletens navn, eller to rækker viser sig
 * at være samme person og flettes. Begge dele efterlader en URL der kan være
 * delt, linket fra en artikel eller indekseret — athlete_aliases holder den i live.
 * Slås kun op når `athletes` ikke selv har slug'en, så en levende atlet altid
 * vinder over et gammelt alias (ingen redirect-løkke).
 */
export async function getAthleteSlugByAlias(slug: string): Promise<string | null> {
  const db = await getDB();
  if (!db) return null;
  try {
    const r = await db
      .prepare(
        `SELECT a.slug FROM athlete_aliases al
         JOIN athletes a ON a.id = al.athlete_id
         WHERE al.slug = ?`,
      )
      .bind(slug)
      .first();
    return (r as { slug: string } | null)?.slug ?? null;
  } catch (err) {
    // Tavs fejl her = døde links uden spor. Logges, så `wrangler tail` viser den.
    console.error("getAthleteSlugByAlias fejlede:", err);
    return null;
  }
}

export async function getAthletesByUniversity(
  university: string, limit = 20, country?: string, opts: { listed?: boolean } = {},
): Promise<Athlete[]> {
  const db = await getDB();
  if (!db) {
    return MOCK_ATHLETES
      .filter((a) => a.university === university && a.active === 1)
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, limit);
  }
  try {
    const code = await siteCountry(country);
    const r = await db
      .prepare(
        // The school's photo permission is one lookup on idx_schools_name (migration 057).
        // A scalar subquery, not a join: a duplicate school name must not duplicate the roster.
        `SELECT a.*, (SELECT s.photo_permission FROM schools s WHERE s.name = a.university LIMIT 1) AS school_photo_permission,
                (SELECT s.photo_photographers FROM schools s WHERE s.name = a.university LIMIT 1) AS school_photo_photographers,
                (SELECT s.photo_unnamed_ok FROM schools s WHERE s.name = a.university LIMIT 1) AS school_photo_unnamed_ok
           FROM athletes a
          WHERE a.university = ? AND a.home_country = ? AND a.active = 1
           ${publicAthleteClause(code)} ${opts.listed ? listedClause(code) : ""} ORDER BY a.name LIMIT ?`
      )
      .bind(university, code, limit)
      .all();
    // Photo gate at read time (src/lib/photo-permission.ts): the school page's roster shows photos.
    return ((r.results ?? []) as Athlete[]).map((a) => gatePhoto(a, a.school_photo_permission));
  } catch { return []; }
}

/**
 * Players from this site's country on the athlete's own TEAM — same school,
 * sport and (when known) gender, active. A number for the profile's fact box;
 * the profile itself is one of them. Index: idx_athletes_uni_active_country.
 */
export async function countTeamCompatriots(a: Athlete, country?: string): Promise<number> {
  const db = await getDB();
  if (!db || !a.university || !a.sport) return 0;
  try {
    const g = (a as Athlete & { gender?: string | null }).gender ?? null;
    const r = (await db
      .prepare(
        `SELECT COUNT(*) AS n FROM athletes
          WHERE university = ? AND home_country = ? AND active = 1 AND sport = ?
            AND (? IS NULL OR gender = ?)`,
      )
      .bind(a.university, await siteCountry(country), a.sport, g, g)
      .first()) as { n: number } | null;
    return r?.n ?? 0;
  } catch { return 0; }
}

export interface SeasonStatsRow {
  kind: "outfield" | "keeper" | "tennis";
  games: number;
  cells: string;
  line: string | null;
  school: string;
  source_url: string;
  fetched_on: string;
  /** Team context JSON (src/lib/team-context.ts), migration 070; null before the first fill. */
  team: string | null;
  /** Rank among the site's players (src/lib/standing.ts), migration 071. */
  standing: string | null;
}

/**
 * The athlete's EARLIER seasons (pipeline/stats/backfill-career.ts), newest
 * first, as src/lib/career.ts reads them. Primary-key range on athlete_id.
 */
export async function getCareerSeasons(athleteId: number): Promise<import("./career").CareerSeason[]> {
  const db = await getDB();
  if (!db) return [];
  try {
    const rows = ((await db
      .prepare(
        `SELECT season, kind, games, cells, school, team FROM athlete_season_stats
          WHERE athlete_id = ? AND season < ? AND games > 0 AND kind IN ('outfield', 'keeper') ORDER BY season DESC`,
      )
      .bind(athleteId, seasonFromDate(null))
      .all()).results ?? []) as Array<{ season: string; kind: "outfield" | "keeper"; games: number; cells: string; school: string; team: string | null }>;
    return rows.map((r) => {
      let cells: Record<string, string> = {}, record = null;
      try { cells = JSON.parse(r.cells); } catch { /* no cells */ }
      try { record = r.team ? (JSON.parse(r.team)?.record ?? null) : null; } catch { /* no record */ }
      return { season: r.season, kind: r.kind, games: r.games, cells, school: r.school, record };
    });
  } catch { return []; }
}

/**
 * This season's stats of the site's players at one school (S1/S3 on the school
 * page). The athletes by university (indexed), then their stats by primary key.
 */
export async function getSchoolSeason(university: string, country?: string): Promise<import("./school-season").SchoolPlayer[]> {
  const db = await getDB();
  if (!db) return [];
  try {
    const code = await siteCountry(country);
    const rows = ((await db
      .prepare(
        `SELECT a.name, a.slug, a.sport, a.gender, st.kind, st.games, st.cells, st.team FROM athletes a
           JOIN athlete_season_stats st ON st.athlete_id = a.id AND st.season = ? AND st.games > 0
          WHERE a.university = ? AND a.home_country = ? AND a.active = 1 AND st.kind IN ('outfield', 'keeper')
          ORDER BY a.name`,
      )
      .bind(seasonFromDate(null), university, code)
      .all()).results ?? []) as Array<{ name: string; slug: string; sport: string; gender: string | null; kind: "outfield" | "keeper"; games: number; cells: string; team: string | null }>;
    return rows.map((r) => {
      let cells: Record<string, string> = {};
      try { cells = JSON.parse(r.cells); } catch { /* none */ }
      return { name: r.name, slug: r.slug, sport: r.sport, gender: r.gender, kind: r.kind, games: r.games, cells, team: r.team };
    });
  } catch { return []; }
}

/** Sport and class year of every active athlete of the site's country at a school — counts only, no names. */
export async function getSchoolMix(university: string, country?: string): Promise<Array<{ sport: string; class_year: string | null }>> {
  const db = await getDB();
  if (!db) return [];
  try {
    const code = await siteCountry(country);
    return ((await db
      .prepare(`SELECT sport, class_year FROM athletes WHERE university = ? AND home_country = ? AND active = 1`)
      .bind(university, code)
      .all()).results ?? []) as Array<{ sport: string; class_year: string | null }>;
  } catch { return []; }
}

/** This season's stats row for the athlete (athlete_season_stats), or null. Primary-key lookup. */
export async function getSeasonStats(athleteId: number): Promise<SeasonStatsRow | null> {
  const db = await getDB();
  if (!db) return null;
  try {
    return ((await db
      .prepare(
        `SELECT kind, games, cells, line, school, source_url, fetched_on, team, standing FROM athlete_season_stats
          WHERE athlete_id = ? AND season = ? AND games > 0`,
      )
      .bind(athleteId, seasonFromDate(null))
      .first()) as SeasonStatsRow | null) ?? null;
  } catch { return null; }
}

/**
 * The `records` lines of the athlete's newest published article on this site
 * (src/lib/athlete-hub.ts reads them). One indexed lookup on athlete_id.
 */
export async function getLatestRecords(athleteId: number, country?: string): Promise<string[]> {
  const db = await getDB();
  if (!db) return [];
  try {
    const r = (await db
      .prepare(
        `SELECT s.fact_sheet FROM articles a JOIN stories s ON s.id = a.story_id
          WHERE a.athlete_id = ? AND a.published = 1 AND a.country = ? AND s.fact_sheet LIKE '%"records"%'
          ORDER BY a.published_at DESC LIMIT 1`,
      )
      .bind(athleteId, await siteCountry(country))
      .first()) as { fact_sheet: string | null } | null;
    return recordsOf(r?.fact_sheet ?? null);
  } catch { return []; }
}

/**
 * All active athletes from this site's country at a school, public or not —
 * a NUMBER for the school page («plus 8 more»), never names.
 */
export async function countAthletesAtUniversity(university: string, country?: string): Promise<number> {
  const db = await getDB();
  if (!db) return MOCK_ATHLETES.filter((a) => a.university === university && a.active === 1).length;
  try {
    const r = (await db
      .prepare("SELECT COUNT(*) AS n FROM athletes WHERE university = ? AND home_country = ? AND active = 1")
      .bind(university, await siteCountry(country))
      .first()) as { n: number } | null;
    return r?.n ?? 0;
  } catch { return 0; }
}

/**
 * Every active athlete. The admin needs all of them; the public «all athletes»
 * page passes `publicOnly` (CountryProfile.profilePublicMinArticles).
 */
export async function getAllAthletes(country?: string, opts: { publicOnly?: boolean } = {}): Promise<Athlete[]> {
  const db = await getDB();
  if (!db) {
    return MOCK_ATHLETES
      .filter((a) => a.active === 1)
      .sort((a, b) => a.name.localeCompare(b.name));
  }
  try {
    const code = await siteCountry(country);
    const r = await db
      .prepare(`SELECT a.* FROM athletes a WHERE a.home_country = ? AND a.active = 1
                ${opts.publicOnly ? `${publicAthleteClause(code)} ${listedClause(code)}` : ""} ORDER BY a.sport, a.name`)
      .bind(code)
      .all();
    return (r.results ?? []) as Athlete[];
  } catch { return []; }
}

/**
 * Atleterne under ÉT forbogstav — filtreret i SQL, ikke i JavaScript.
 *
 * Bogstavsiderne hentede før HELE listen (2.343 rækker på .co.uk) og kastede
 * ~90% væk i JS. Det kostede 330-380 ms TTFB mod 140 ms på en artikelside.
 *
 * Begge kasser af bogstavet bindes som parametre, fordi SQLite's `upper()` er
 * ASCII-only: den kan ikke se at «ø» og «Ø» er samme bogstav, og et dansk
 * efternavn ville falde ud af sin egen side.
 *
 * `substr(a.name, 1, 1)` must stay exactly that expression: it is what
 * `idx_athletes_country_active_initial` (migration 079) indexes, and any other
 * spelling of it sends the query back to reading the whole country.
 */
export async function getAthletesByLetter(
  upper: string,
  lower: string,
  country?: string,
): Promise<Athlete[]> {
  const db = await getDB();
  if (!db) return [];
  try {
    const code = await siteCountry(country);
    const r = await db
      .prepare(
        `SELECT a.* FROM athletes a
         WHERE a.home_country = ? AND a.active = 1
           AND (substr(a.name, 1, 1) = ? OR substr(a.name, 1, 1) = ?)
           ${publicAthleteClause(code)} ${listedClause(code)}
         ORDER BY a.name`,
      )
      .bind(code, upper, lower)
      .all();
    return (r.results ?? []) as Athlete[];
  } catch (err) {
    // Tom liste = «bogstavet har ingen atleter» → siden kalder notFound().
    // En D1-fejl må derfor ikke returnere tom liste: så bliver et nedbrud til
    // 404 på /atleter/s, præcis som det skete for atletsiderne 2. september.
    rethrowDbError(err, "atleter pr. bogstav");
  }
}

/**
 * Antal aktive atleter pr. forbogstav — ét lille resultat i stedet for hele
 * tabellen. Foldningen af store/små bogstaver sker i JS, hvor Unicode virker.
 */
export async function getAthleteInitialCounts(
  country?: string,
): Promise<Array<{ initial: string; n: number }>> {
  const db = await getDB();
  if (!db) return [];
  const code = await siteCountry(country);
  try {
    return await cachedStat<Array<{ initial: string; n: number }>>(
      `${publicKey("initials", code)}_listed`,
      code,
      async () => {
        const r = await db
          .prepare(
            `SELECT substr(a.name, 1, 1) AS initial, COUNT(*) AS n
             FROM athletes a WHERE a.home_country = ? AND a.active = 1 ${publicAthleteClause(code)} ${listedClause(code)}
             GROUP BY initial`,
          )
          .bind(code)
          .all();
        return (r.results ?? []) as Array<{ initial: string; n: number }>;
      },
    );
  } catch { return []; }
}

export async function getAlumniAthletes(country?: string, opts: { publicOnly?: boolean } = {}): Promise<Athlete[]> {
  const db = await getDB();
  if (!db) {
    return MOCK_ATHLETES
      .filter((a) => a.active === 0)
      .sort((a, b) => a.name.localeCompare(b.name));
  }
  try {
    const code = await siteCountry(country);
    const r = await db
      .prepare(`SELECT a.* FROM athletes a WHERE a.home_country = ? AND a.active = 0
                ${opts.publicOnly ? publicAthleteClause(code) : ""} ORDER BY a.sport, a.name`)
      .bind(code)
      .all();
    return (r.results ?? []) as Athlete[];
  } catch { return []; }
}

/**
 * Antal alumner — som TAL, ikke som rækker.
 *
 * `/atleter` hentede hele alumne-listen for at vise `alumni.length`. Sammen med
 * `getAllAthletes()` var det ~3.000 rækker, der blev serialiseret, sendt og
 * pakket ud i workeren for at skrive to tal og 25 links. Det er både D1-rækker
 * og CPU — og CPU er det, der vælter siden (fejl 1102).
 */
export async function getAlumniCount(country?: string): Promise<number> {
  const db = await getDB();
  if (!db) return MOCK_ATHLETES.filter((a) => a.active === 0).length;
  const code = await siteCountry(country);
  try {
    // Shown next to the public alumni list, so it counts what that list shows.
    return await cachedStat<number>(publicKey("alumni_count", code), code, async () => {
      const r = (await db
        .prepare(`SELECT COUNT(*) AS n FROM athletes a WHERE a.home_country = ? AND a.active = 0 ${publicAthleteClause(code)}`)
        .bind(code)
        .first()) as { n: number } | null;
      return r?.n ?? 0;
    });
  } catch {
    return 0;
  }
}

export async function getAthletesBySport(
  sport: string, limit = 50, country?: string
): Promise<Athlete[]> {
  const db = await getDB();
  if (!db) {
    return MOCK_ATHLETES
      .filter((a) => a.sport.toLowerCase() === sport.toLowerCase() && a.active === 1)
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, limit);
  }
  try {
    const code = await siteCountry(country);
    const r = await db
      .prepare(`SELECT a.* FROM athletes a WHERE a.sport = ? AND a.home_country = ? AND a.active = 1
                ${publicAthleteClause(code)} ${listedClause(code)} ORDER BY a.name LIMIT ?`)
      .bind(sport, code, limit)
      .all();
    return (r.results ?? []) as Athlete[];
  } catch { return []; }
}

export async function getArticlesBySport(
  sport: string, limit = 12, country?: string
): Promise<ArticleListItem[]> {
  const db = await getDB();
  if (!db) {
    return MOCK_ARTICLES
      .filter((a) => a.sport?.toLowerCase() === sport.toLowerCase() && a.published === 1)
      .sort((a, b) => (b.published_at ?? "").localeCompare(a.published_at ?? ""))
      .slice(0, limit).map(toListItem);
  }
  try {
    const r = await db
      .prepare(
        `SELECT ${ARTICLE_LIST_SELECT}
         FROM articles a
         LEFT JOIN athletes at ON a.athlete_id = at.id
         WHERE at.sport = ? AND a.country = ? AND a.published = 1
         ORDER BY a.published_at DESC LIMIT ?`
      )
      .bind(sport, await siteCountry(country), limit)
      .all();
    return (r.results ?? []) as ArticleListItem[];
  } catch { return []; }
}

export async function countAthletesBySport(sport: string, country?: string): Promise<{ active: number; alumni: number }> {
  const db = await getDB();
  if (!db) {
    const active = MOCK_ATHLETES.filter((a) => a.sport.toLowerCase() === sport.toLowerCase() && a.active === 1).length;
    const alumni = MOCK_ATHLETES.filter((a) => a.sport.toLowerCase() === sport.toLowerCase() && a.active === 0).length;
    return { active, alumni };
  }
  try {
    return countsForSport(await sportActiveCounts(db, await siteCountry(country)), sport);
  } catch { return { active: 0, alumni: 0 }; }
}

// ─── Skoler ──────────────────────────────────────────────────────────────────

export async function getSchoolBySlug(slug: string): Promise<School | null> {
  const db = await getDB();
  if (!db) {
    return MOCK_SCHOOLS.find((s) => s.slug === slug) ?? null;
  }
  try {
    const r = await db
      .prepare("SELECT * FROM schools WHERE slug = ?")
      .bind(slug)
      .first();
    return (r as School) ?? null;
  } catch (err) { rethrowDbError(err, "skole"); }
}

/** Skoler med mindst én aktiv atlet FRA DETTE SITES LAND, med antal — /skoler-hubben. */
export async function getSchoolsWithAthletes(country?: string): Promise<
  (School & { athlete_count: number })[]
> {
  const db = await getDB();
  if (!db) return [];
  const code = await siteCountry(country);
  const onlyPublic = publicAthleteClause(code);
  try {
    const r = await db
      .prepare(
        // Tællingen sker FØRST, på den lille side. Grupperingen læser kun
        // landets aktive atleter; derefter er der præcis ét skoleopslag pr.
        // navn. `HAVING > 0` er unødvendig nu: et indre join giver aldrig 0.
        `SELECT s.*, c.athlete_count
         FROM (
           SELECT university, COUNT(*) AS athlete_count
           FROM athletes
           WHERE home_country = ? AND active = 1
           GROUP BY university
         ) c
         JOIN schools s ON s.name = c.university
         ${onlyPublic ? `WHERE c.university IN (SELECT a.university FROM athletes a
           WHERE a.home_country = ? AND a.active = 1 ${onlyPublic}) ${listedSchoolClause(code, "s")}` : ""}
         ORDER BY s.division ASC, c.athlete_count DESC, s.name ASC`,
      )
      // The count stays every athlete (a number, no names); the list only has
      // schools a visitor can open (CountryProfile.profilePublicMinArticles).
      .bind(...(onlyPublic ? [code, code] : [code]))
      .all();
    return (r.results ?? []) as (School & { athlete_count: number })[];
  } catch {
    return [];
  }
}

/** Karriere-tidslinje for én atlet (æresbevisninger først, nyeste sæson først). */
export async function getAthleteEvents(athleteId: number): Promise<AthleteEventRow[]> {
  const db = await getDB();
  if (!db) return [];
  try {
    const r = await db
      .prepare(
        `SELECT id, season, kind, award_name, summary, significance, source_url, occurred_on, article_id
         FROM athlete_events WHERE athlete_id = ?
         ORDER BY CASE significance WHEN 'honor' THEN 0 WHEN 'notable' THEN 1 ELSE 2 END, season DESC, id DESC`,
      )
      .bind(athleteId)
      .all();
    return (r.results ?? []) as AthleteEventRow[];
  } catch {
    return [];
  }
}

// ─── Sitemap / Feed hjælpere ────────────────────────────────────────────────

export async function getAllArticleSlugs(country?: string): Promise<
  { slug: string; sport: string | null; updated_at: string }[]
> {
  const db = await getDB();
  if (!db) {
    return MOCK_ARTICLES
      .filter((a) => a.published === 1)
      .sort((a, b) => (b.published_at ?? "").localeCompare(a.published_at ?? ""))
      .map((a) => ({ slug: a.slug, sport: a.sport ?? null, updated_at: a.updated_at }));
  }
  try {
    const r = await db
      .prepare(
        `SELECT a.slug, at.sport, a.updated_at
         FROM articles a
         LEFT JOIN athletes at ON a.athlete_id = at.id
         WHERE a.published = 1 AND a.country = ? ${listedClause(await siteCountry(country))}
         ORDER BY a.published_at DESC`
      )
      .bind(await siteCountry(country))
      .all();
    return (r.results ?? []) as { slug: string; sport: string | null; updated_at: string }[];
  } catch (err) { rethrowDbError(err, "artikel-slugs til sitemap"); }
}

/**
 * En databasefejl er heller ikke ET KORTERE SITEMAP.
 * =================================================
 *
 * De tre slug-opslag herunder sluttede i `catch { return [] }`, og et tomt
 * svar ser ud som et gyldigt svar. Da læsegrænsen blev håndhævet 2. september
 * svarede `/sitemap.xml` derfor **200 OK med 57 URL'er** i stedet for 550 —
 * skiftevis, fra sekund til sekund, alt efter om D1 afviste netop den
 * forespørgsel. Begge domæner leverede samtidig det SAMME sitemap, altså
 * netop den dublet landefiltret var bygget til at fjerne.
 *
 * Et sitemap der mangler 2.400 adresser er værre end intet sitemap: Google
 * læser det som en liste over hvad sitet HAR. Et 500 betyder «kunne ikke
 * hentes, prøv igen», og de kendte adresser beholder deres plads.
 *
 * Derfor kaster de nu, ligesom slug-opslagene ovenfor. Kun et ægte tomt
 * resultat er en tom liste — et dark launch-land har lov at have nul artikler.
 */
/**
 * Alle atlet-slugs til sitemappet — bÅDE aktive og alumni, for begge har en
 * profilside. `name` og `active` er med, fordi sitemappet også skal kunne
 * udlede hvilke BOGSTAVSIDER der findes (kun bogstaver med aktive atleter).
 */
export async function getAllAthleteSlugs(country?: string): Promise<
  { slug: string; updated_at: string; name: string; active: number; has_article: number; article_count: number; has_stats: number; index_words: number | null }[]
> {
  const db = await getDB();
  if (!db) {
    return MOCK_ATHLETES
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((a) => ({ slug: a.slug, updated_at: a.updated_at, name: a.name, active: a.active, has_article: 1, article_count: 1, has_stats: 0, index_words: null }));
  }
  try {
    // Public profiles only: the sitemap and the alphabet must not point at a 404.
    const code = await siteCountry(country);
    const r = await db
      .prepare(`SELECT a.slug, a.updated_at, a.name, a.active, a.index_words, ${HAS_ARTICLE_SQL} AS has_article, ${hasStatsSql("a")} AS has_stats,
                       ${articleCountSql("a")} AS article_count
                  FROM athletes a WHERE a.home_country = ? ${publicAthleteClause(code)} ORDER BY a.name`)
      .bind(code)
      .all();
    return (r.results ?? []) as { slug: string; updated_at: string; name: string; active: number; has_article: number; article_count: number; has_stats: number; index_words: number | null }[];
  } catch (err) { rethrowDbError(err, "atlet-slugs til sitemap"); }
}

/**
 * Kun skoler sitet FAKTISK har atleter på. Uden landefiltret listede begge
 * sitemaps alle 91 skoler — også dem uden en eneste atlet fra landet, hvis
 * skoleside derfor er tom.
 */
export async function getAllSchoolSlugs(country?: string): Promise<{ slug: string }[]> {
  const db = await getDB();
  if (!db) {
    return MOCK_SCHOOLS
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((s) => ({ slug: s.slug }));
  }
  try {
    const r = await db
      .prepare(
        // Drevet fra ATLETERNE, ikke fra skolerne. Joinet den gamle vej lod
        // planlæggeren vælge `active = 1` som indgang — et prædikat der matcher
        // hver eneste atlet — og derefter skanne alle skoler pr. atlet.
        // Underforespørgslen læser nu kun landets aktive atleter (dækket af
        // idx_athletes_country_active_uni), og `name IN (...)` slår hver skole
        // op i idx_schools_name. Samme resultat, uden krydsproduktet.
        `SELECT slug FROM schools
         WHERE name IN (
           SELECT university FROM athletes
           WHERE home_country = ? AND active = 1
         ) ${listedSchoolClause(await siteCountry(country))}
         ORDER BY name`,
      )
      .bind(await siteCountry(country))
      .all();
    return (r.results ?? []) as { slug: string }[];
  } catch (err) { rethrowDbError(err, "skole-slugs til sitemap"); }
}

/**
 * Schools with at least one athlete FROM THIS SITE'S COUNTRY who has a
 * published article — the school pages that are indexed where the site's
 * `profileIndexMinArticles` is above 0. Read for the sitemap only.
 */
export async function getCoveredSchoolSlugs(country?: string): Promise<{ slug: string }[]> {
  const db = await getDB();
  if (!db) return MOCK_SCHOOLS.map((s) => ({ slug: s.slug }));
  try {
    // Schools that reach the profiles' index bar in articles (countSchoolArticles).
    const code = await siteCountry(country);
    const min = Math.max(1, countryProfile(code).profileIndexMinArticles);
    const r = await db
      .prepare(
        `SELECT slug FROM schools
         WHERE name IN (
           SELECT a.university FROM articles ar JOIN athletes a ON a.id = ar.athlete_id
           WHERE a.home_country = ? AND ar.published = 1 AND ar.country = ?
           GROUP BY a.university HAVING COUNT(*) >= ?
         ) ${listedSchoolClause(code)}
         ORDER BY name`,
      )
      .bind(code, code, min)
      .all();
    return (r.results ?? []) as { slug: string }[];
  } catch (err) { rethrowDbError(err, "dækkede skole-slugs til sitemap"); }
}

/**
 * Published articles on this site about athletes from this site's country at a
 * school — decides whether the school page is INDEXED (CountryProfile.
 * profileIndexMinArticles, the profiles' bar). Indexed lookup on university.
 */
export async function countSchoolArticles(schoolName: string, country?: string): Promise<number> {
  const db = await getDB();
  if (!db) return 1;
  try {
    const code = await siteCountry(country);
    const r = (await db
      .prepare(
        `SELECT COUNT(*) AS n FROM articles ar JOIN athletes a ON a.id = ar.athlete_id
          WHERE a.university = ? AND a.home_country = ? AND ar.published = 1 AND ar.country = ?`,
      )
      .bind(schoolName, code, code)
      .first()) as { n: number } | null;
    return r?.n ?? 0;
  } catch { return 0; }
}

/** Does this school have an athlete from this site's country with a published article? */
export async function schoolHasCoverage(schoolName: string, country?: string): Promise<boolean> {
  const db = await getDB();
  if (!db) return true;
  try {
    const r = await db
      .prepare(
        `SELECT 1 AS ok FROM athletes a
          WHERE a.university = ? AND a.home_country = ? AND (${HAS_ARTICLE_SQL} OR ${hasStatsSql("a")})
          LIMIT 1`,
      )
      .bind(schoolName, await siteCountry(country))
      .first();
    return r != null;
  } catch (err) { rethrowDbError(err, "skole-dækning"); }
}

// ─── Stats page (/statistik · /statistics) ──────────────────────────────────

/**
 * The day's numbers for one site, computed by pipeline/report/build-stats.ts
 * into site_stats (migration 059). Null until the first run — or before the
 * migration — and the page says so instead of failing.
 */
/** This season's award tally (src/lib/award-tally.ts), computed daily by build-stats. One row. */
export async function getAwardTally(country: string): Promise<import("./award-tally").AwardTally | null> {
  const db = await getDB();
  if (!db) return null;
  try {
    const row = (await db
      .prepare("SELECT value FROM stats_cache WHERE key = 'awards' AND country = ?")
      .bind(country)
      .first()) as { value: string } | null;
    return row ? (JSON.parse(row.value) as import("./award-tally").AwardTally) : null;
  } catch {
    return null;
  }
}

/** The end-of-season honours page for one sport (src/lib/season-honours.ts). One row. */
export async function getSeasonHonours(country: string, sport: string): Promise<import("./season-honours").SeasonHonours | null> {
  const db = await getDB();
  if (!db) return null;
  try {
    const row = (await db
      .prepare("SELECT value FROM stats_cache WHERE key = ? AND country = ?")
      .bind(`season_honours:${sport}`, country)
      .first()) as { value: string } | null;
    return row ? (JSON.parse(row.value) as import("./season-honours").SeasonHonours) : null;
  } catch {
    return null;
  }
}

/** One weekly update of the leaderboard (src/lib/leaderboard-week.ts), by its Monday. One row. */
export async function getLeaderboardWeek(country: string, day: string): Promise<import("./leaderboard-week").LeaderboardWeek | null> {
  const db = await getDB();
  if (!db) return null;
  try {
    const row = (await db
      .prepare("SELECT value FROM stats_cache WHERE key = ? AND country = ?")
      .bind(`leaderboard_week:${day}`, country)
      .first()) as { value: string } | null;
    return row ? (JSON.parse(row.value) as import("./leaderboard-week").LeaderboardWeek) : null;
  } catch {
    return null;
  }
}

/** The days of the weekly updates on a site, newest first. A key range, so the primary key serves it. */
export async function getLeaderboardWeekDays(country: string): Promise<string[]> {
  const db = await getDB();
  if (!db) return [];
  try {
    const rows = (await db
      .prepare("SELECT key FROM stats_cache WHERE key >= 'leaderboard_week:' AND key < 'leaderboard_week;' AND country = ? ORDER BY key DESC")
      .bind(country)
      .all()).results as Array<{ key: string }>;
    return rows.map((r) => r.key.slice("leaderboard_week:".length));
  } catch {
    return [];
  }
}

/** The national leaderboard (src/lib/leaderboard.ts), computed daily by the stats fill. One row. */
export async function getLeaderboard(country: string): Promise<import("./leaderboard").Leaderboard | null> {
  const db = await getDB();
  if (!db) return null;
  try {
    const row = (await db
      .prepare("SELECT value FROM stats_cache WHERE key = 'leaderboard' AND country = ?")
      .bind(country)
      .first()) as { value: string } | null;
    return row ? (JSON.parse(row.value) as import("./leaderboard").Leaderboard) : null;
  } catch {
    return null;
  }
}

export async function getSiteStats(
  country: string,
): Promise<{ stats: import("./athlete-stats").SiteStats; computedAt: string } | null> {
  const db = await getDB();
  if (!db) return null;
  try {
    const row = (await db
      .prepare("SELECT data, computed_at FROM site_stats WHERE country = ?")
      .bind(country)
      .first()) as { data: string; computed_at: string } | null;
    if (!row) return null;
    return { stats: JSON.parse(row.data), computedAt: row.computed_at };
  } catch {
    return null;
  }
}
