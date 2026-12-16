/**
 * Social-kø: enqueue + dræn (modul 7).
 *
 * Kør: npx tsx pipeline/social/post-social.ts [--dry-run]
 *
 * Flow pr. kørsel (timevis cron i social-post.yml):
 *  1. Enqueue: publicerede artikler (published_at inden for friskhedsvinduet)
 *     uden kø-række → én række pr. KONFIGURERET kanal. Ukonfigurerede kanaler
 *     får aldrig kø-rækker, så secrets kan tilføjes gradvist (Bluesky først).
 *  2. Expiry: kø-rækker ældre end 48t markeres 'expired' — gamle nyheder
 *     postes ikke.
 *  3. Dræn: pr. kanal — adaptiv gap ud fra kø-dybde (se pacing.ts). Kørslen
 *     sender så mange af de ÆLDSTE i køen som gap'et har budgetteret siden
 *     sidste opslag, højst `maxPerRun`. Den indhentning er ikke pynt: cron'en
 *     fyrer 6-8 gange i døgnet, ikke 24, og med ét opslag pr. kørsel udløb 7
 *     britiske artikler uden at være forsøgt (4. og 7. september 2026).
 *
 * Fejl: attempts tælles op; 3 mislykkede forsøg → status 'failed'. Enhver
 * fejl giver exit 1, så workflowens failure-Discord fyrer.
 */

import { createD1Client, type D1Client } from "../lib/d1-client";
import {
  CARD_VERSION,
  getArticleCoverUrl,
  getArticleIgCardUrl,
  getArticleUrl,
  metaDescription,
} from "../../src/lib/seo";
import { countryProfile } from "../../src/lib/countries";
import { siteBaseUrl, siteIsLive } from "../../src/lib/site";
import { absoluteUrl } from "../../src/lib/og-static";
import {
  DEFAULT_PACING,
  IN_RUN_SPACING_MINUTES,
  computeGapMinutes,
  minutesUntilExpiry,
  pacingFor,
  parseUtc,
  postsAllowedNow,
  postsFittingInRun,
  SHARE_WINDOW_DAYS,
  selectTopShare,
  shareEvery,
  type ScoredArticle,
  spacingWouldCostPosts,
} from "./pacing";
import { buildPostText } from "./copy";
import { articlePhotoSql, articlePostPhoto, type ArticlePhotoFields } from "../../src/lib/article-photo";
import { ChannelAuthError, type CardKind, type PostContent, type SocialChannel } from "./types";
import { collabEnabled, loadCandidates, refreshInviteStatus, normaliseHandle, pickCollaborators, recordInvites } from "./collab";
import { createBlueskyChannel } from "./channels/bluesky";
// X droppet 2026-06-15: X fjernede sit gratis API-tier (nu pay-per-use, ~$0,01/opslag).
// Adapter + secrets bevares — for at gen-aktivere: gendan importen og føj `x` til
// ALL_CHANNELS igen (kræver pay-per-use-kredit på X-kontoen).
// import { x } from "./channels/x";
import { createFacebookChannel } from "./channels/facebook";
import { createInstagramChannel, graphFor } from "./channels/instagram";
import { createThreadsChannel } from "./channels/threads";
import { allAccounts, readAccountEnv } from "./registry";
import { sourceParam } from "../../src/lib/routes";
import type { Platform } from "./types";

/** One factory per platform in SOCIAL_PLATFORMS; each builds one country's account. */
const CHANNEL_FACTORIES: Partial<Record<Platform, (country: string) => SocialChannel>> = {
  bluesky: createBlueskyChannel,
  facebook: createFacebookChannel,
  instagram: createInstagramChannel,
  threads: createThreadsChannel,
};

/**
 * Alle kendte konti. Ukonfigurerede springes over i main(), så en konto kan
 * stå her længe før dens secrets findes — det er sådan UK-kontoen kom til.
 *
 * Generated from the registry (countries × platforms) since 2026-10-01, so a
 * new market is: create the accounts, set the secrets. No code.
 */
export const ALL_CHANNELS: SocialChannel[] = allAccounts().map((a) => {
  const factory = CHANNEL_FACTORIES[a.platform];
  if (!factory) throw new Error(`No channel factory for platform ${a.platform}`);
  return factory(a.country);
});

/**
 * Is this article still new enough for the channel to queue it?
 *
 * The same window as the enqueue below (`expiryMinutes`), as a pure function so
 * render-cards can ask it too: a card for an article the queue will never take
 * is wasted space in D1 (222 old British IG cards, 2026-10-01).
 */
export function withinQueueWindow(publishedAt: string | null, channel: string, now: Date = new Date()): boolean {
  if (!publishedAt) return false;
  return now.getTime() - parseUtc(publishedAt).getTime() <= pacingFor(channel).expiryMinutes * 60_000;
}

/**
 * Må dette lands artikler distribueres overhovedet?
 *
 * Dark launch betyder "domænet peger på sitet, men ingen distribution" — også
 * på sociale medier. Spærren ligger HER og ikke kun i kanalens landefilter,
 * fordi den skal gælde selv hvis nogen senere opretter en konto for landet.
 */
export function distributionAllowed(country: string): boolean {
  return profileAllowsDistribution(countryProfile(country));
}

/**
 * Selve reglen, adskilt fra opslaget i landetabellen — så testen kan holde fast
 * i MEKANISMEN og ikke i hvilke lande der tilfældigvis er dark launch i dag.
 * (UK var det fra 5. til 21. august; en test der hårdkodede «UK er spærret»
 * ville have holdt op med at måle noget den dag flaget blev slået fra.)
 */
export function profileAllowsDistribution(profile: { darkLaunch?: boolean }): boolean {
  // Samme flag, samme regel som footerens familielinje (`siteIsLive`): et
  // dark launch-site hverken linkes til eller distribueres fra. To kopier af
  // reglen ville kunne skride fra hinanden præcis når det gør mest skade.
  return siteIsLive(profile);
}

/**
 * Kanaler slået fra med vilje, ved navn.
 *
 * Forskellen på «ukonfigureret» og «slået fra» er værd at holde: en
 * ukonfigureret kanal mangler secrets og kan komme til når som helst, mens en
 * frakoblet kanal HAR sine secrets og er stoppet af en grund et menneske kender.
 *
 * Skrevet 22. september 2026 til Facebook. Siden ejes af en
 * virksomhedsportefølje, Mikkels adgang går gennem porteføljen, og `/me/accounts`
 * viser kun sider med en klassisk rolle — så der kan ikke mintes et
 * PAGE-token. Vejen udenom (systembruger i en rigtig portefølje) er lukket:
 * hans konto har en PERMANENT annonceringsbegrænsning, og Meta lægger
 * oprettelse af porteføljer under annoncerettigheder.
 *
 * Uden det her fejler drænet hver time for evigt: rød kørsel og en
 * Discord-besked i timen om noget ingen kan gøre noget ved i dag. Kanariefuglen
 * bliver ved med at tjekke tokenet, så dagen det virker igen, siger den det —
 * det er dér man fjerner navnet herfra igen.
 *
 * Sættes i `social-post.yml`, ikke som secret: det er konfiguration, ikke en
 * hemmelighed, og så står begrundelsen i git ved siden af værdien.
 */
export function channelIsDisabled(name: string, raw = process.env.SOCIAL_DISABLED_CHANNELS): boolean {
  return (raw ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .includes(name);
}

const MAX_ATTEMPTS = 3;

interface QueuedRow {
  id: number;
  article_id: number;
  attempts: number;
  title: string;
  summary: string | null;
  /** Brødteksten — reserve for beskrivelsen når ingressen er tom. */
  content: string | null;
  slug: string;
  sport: string | null;
  cover_image_url: string | null;
  country: string;
  photo_url?: string | null;
  photo_photographer?: string | null;
  photo_school?: string | null;
  photo_source_url?: string | null;
  photo_school_permission?: string | null;
  photo_school_common_name?: string | null;
  photo_school_credit?: string | null;
  photo_school_photographer?: string | null;
}

/** The site's articles of the last SHARE_WINDOW_DAYS with their social score (~70 rows). */
async function recentScored(db: D1Client, country: string): Promise<ScoredArticle[]> {
  const where = `WHERE published = 1 AND country = ? AND published_at >= datetime('now', '-${SHARE_WINDOW_DAYS} days')`;
  try {
    return (await db.query<ScoredArticle>(`SELECT id, social_score FROM articles ${where}`, [country])).results;
  } catch {
    // Before migration 086 the column does not exist: rank unscored (= the old every-Nth rule).
    return (await db.query<{ id: number }>(`SELECT id FROM articles ${where}`, [country])).results
      .map((r) => ({ id: r.id, social_score: null }));
  }
}

async function enqueue(db: D1Client, channels: SocialChannel[]): Promise<number> {
  let added = 0;
  for (const ch of channels) {
    if (!distributionAllowed(ch.country)) {
      console.log(`  ${ch.name}: ${ch.country} er dark launch — intet distribueres`);
      continue;
    }
    // `a.country = ch.country` er hele pointen: en kanal er en KONTO i ét land.
    // Uden det led postede den danske Facebook-side og Bluesky-konto en
    // britisk artikel (2026-08-05), midt i UK-sitets dark launch.
    // Facebook UK takes the best half, Threads UK the best quarter (pacing.ts, selectTopShare).
    const every = shareEvery(ch.name);
    let only = "";
    if (every > 1) {
      const picked = [...selectTopShare(await recentScored(db, ch.country), every)];
      if (!picked.length) continue;
      only = ` AND a.id IN (${picked.map((id) => Number(id)).join(",")})`;
    }
    const res = await db.execute(
      `INSERT OR IGNORE INTO social_posts (article_id, channel)
       SELECT a.id, ?
       FROM articles a
       WHERE a.published = 1
         AND a.country = ?
         AND a.published_at >= datetime('now', ?)${only}`,
      [ch.name, ch.country, `-${pacingFor(ch.name).expiryMinutes} minutes`],
    );
    added += res.meta.changes;
  }
  return added;
}

async function expireStale(db: D1Client): Promise<number> {
  const res = await db.execute(
    `UPDATE social_posts SET status = 'expired'
     WHERE status = 'queued'
       AND created_at < datetime('now', ?)`,
    [`-${DEFAULT_PACING.expiryMinutes} minutes`],
  );
  return res.meta.changes;
}

/**
 * The article link as the CHANNEL posts it: `?kilde=bluesky_uk` on .dk,
 * `?source=…` on .co.uk (the site's own parameter name).
 *
 * Without it the dashboard could not tell which post sent a visit: app clicks
 * often carry no referrer — 30 days to 2026-10-05 had dozens of British
 * Bluesky posts and zero bsky.app referrers. The channel name is the
 * social_posts.channel value, so visits join straight onto posts.
 */
export function taggedArticleUrl(url: string, channel: string, lang: string): string {
  const sep = url.includes("?") ? "&" : "?";
  return `${url}${sep}${sourceParam(lang)}=${encodeURIComponent(channel)}`;
}

function buildContent(row: QueuedRow, channel: SocialChannel): PostContent {
  // Artiklens EGET site — ikke modul-konstanten. Den britiske artikel blev
  // postet med et .dk-link, som ikke engang findes på det site.
  const profile = countryProfile(row.country);
  const base = siteBaseUrl(profile);
  // Sproget skal med: sport-sluggen i adressen er sitets, ikke standardsitets.
  const url = taggedArticleUrl(
    base + getArticleUrl({ slug: row.slug, sport: row.sport }, profile.language),
    channel.name,
    profile.language,
  );
  // Kanalens eget kort: Instagram kan kun bruge 1080×1350-JPEG'et, resten
  // bruger delekortet. Se CardKind.
  // absoluteUrl: with cards in R2 the URL is already absolute (media domain).
  // The card is known to exist: postOne only takes rows that passed
  // cardReadyClause for this channel's card kind.
  const imageUrl = absoluteUrl(
    base,
    channel.cardKind === "ig"
      ? getArticleIgCardUrl({ id: row.article_id, ig_card_ready: 1 })
      : getArticleCoverUrl({ id: row.article_id, card_ready: 1 }),
  );
  // Samme beskrivelse som sitets egen meta-tag: klippet ved sætningsgrænse, og
  // med brødteksten som reserve, så et opslag ikke kan ende som en nøgen titel.
  const description = metaDescription({ summary: row.summary, content: row.content });
  // A school's photo on the article (migration 085) replaces the card, with its
  // credit in the text. Facebook and Threads take the image from the page's
  // og:image, which shows the same photo (src/app/[...segments]/page.tsx).
  const photo = articlePostPhoto(
    { ...(row as ArticlePhotoFields), id: row.article_id, card_ready: 1 },
    profile.language,
    channel.cardKind === "ig",
  );
  return {
    text: buildPostText(
      { title: row.title, description, url, lang: profile.language, sport: row.sport, country: row.country,
        photoCredit: photo?.credit ?? null },
      channel.platform,
    ),
    url,
    title: row.title,
    summary: description,
    imageUrl: photo?.imageUrl ?? imageUrl,
  };
}

/**
 * "Har artiklen et færdigt kampkort?" som SQL — ÉT sted, så drænet og
 * advarslen ikke kan komme til at spørge om hver sin nøgle. Nøgleformatet er
 * `cardBlobKey()`s (src/lib/seo.ts); testen holder de to sammen.
 */
export function cardReadyClause(alias = "a", kind: CardKind = "share"): string {
  // Nøgleformaterne er cardBlobKey()'s og igCardBlobKey()'s (src/lib/seo.ts);
  // testen binder dem sammen, så en ændring dér ikke kan skride fra SQL'en.
  // The card_blobs row is the "card exists" index in EVERY card-store mode:
  // with CARD_STORE=r2 it is an empty marker written after the R2 upload
  // succeeded (pipeline/lib/card-store.ts), so this gate needs no R2 call.
  //
  // AND the row must be CARD_SETTLE_MINUTES old (one rule, every channel).
  // Facebook and Threads scrape the article page's og:image themselves; a page
  // viewed before the render may have left a drawn 600×315 fallback in the
  // edge cache for up to 5 minutes (/api/og, DRAWN_CARD_CACHE). After 6 minutes
  // that is gone and every URL answers with the real card. created_at is set on
  // insert and refreshed on every re-render (card-store.ts UPSERT), in every
  // mode — in r2 mode it is the marker's timestamp. A post held by this simply
  // goes out in a later run.
  const prefix = kind === "ig" ? "ig-" : "card-";
  return `EXISTS (SELECT 1 FROM card_blobs cb WHERE cb.key = '${prefix}' || ${alias}.id || '-v${CARD_VERSION}'` +
    ` AND cb.created_at <= datetime('now', '-${CARD_SETTLE_MINUTES} minutes'))`;
}

/** Minutes a stored card must be old before the queue posts with it (> /api/og's 5-min drawn cache). */
export const CARD_SETTLE_MINUTES = 6;

/**
 * Køen er ikke tom — den venter på kort. Sig det højt, med navn og id.
 *
 * Uden linjen ligner "intet postet" en stille no-op, og et permanent brudt
 * kort-render ville standse al distribution uden at nogen kunne se hvorfor
 * (kø-rækkerne udløber tavst efter 48 timer).
 */
async function warnIfWaitingForCards(db: D1Client, ch: SocialChannel): Promise<void> {
  const { results } = await db.query<{ id: number; title: string }>(
    `SELECT a.id, a.title
       FROM social_posts sp
       JOIN articles a ON a.id = sp.article_id
      WHERE sp.channel = ? AND sp.status = 'queued' AND a.country = ?
        AND NOT ${cardReadyClause("a", ch.cardKind)}
      ORDER BY sp.created_at ASC`,
    [ch.name, ch.country],
  );
  for (const r of results) {
    const prefix = ch.cardKind === "ig" ? "ig" : "card";
    console.warn(`  ⚠ ${ch.name}: #${r.id} "${r.title}" venter på sit kampkort (${prefix}-${r.id}-v${CARD_VERSION}) — ikke postet.`);
  }
}

/**
 * Post ÉT opslag på kanalen: tag den ældste kø-række der er klar, og send den.
 *
 * Skilt ud fra drænet fordi kørslen nu kan sende flere ad gangen (se
 * pacing.ts). `empty` betyder "der var ikke mere at tage" — ikke en fejl, men
 * grunden til at bygen stopper før sit loft.
 */
export async function postOne(
  db: D1Client,
  ch: SocialChannel,
  dryRun: boolean,
): Promise<{ posted: boolean; error: string | null; empty: boolean; fatal: boolean }> {
  // KORTET SKAL FINDES FØRST. Facebook (og Bluesky) bygger forhåndsvisningen af
  // sin EGEN scrape af siden, og siden lover `og:image:width=1200`. Mangler
  // blob'en, serverer /api/og sit 600×315-fallback — halvdelen af det lovede —
  // og Facebook viser opslaget uden billede OG husker det i ~30 dage.
  //
  // Rækkefølgen var tænkt løst med cron (kort :05, social :15), men GitHub
  // Actions' skemalægning skrider: 18. august postede Amtrup-artiklen 07:07 og
  // fik sit kort 07:46; 20. august postede #108 07:58 og fik kortet 08:50.
  // Begge opslag blev uden billede. En rækkefølge man ØNSKER, er ikke en
  // rækkefølge man HAR — derfor er den nu en betingelse i forespørgslen:
  // en artikel uden kort er ikke klar til at blive delt og bliver stående i
  // køen, mens de andre kan komme forbi.
  const [row] = (
    await db.query<QueuedRow>(
      `SELECT sp.id, sp.article_id, sp.attempts,
              a.title, a.summary, a.content, a.slug, a.cover_image_url, a.country,
              ${articlePhotoSql("a")},
              ath.sport
       FROM social_posts sp
       JOIN articles a ON a.id = sp.article_id
       LEFT JOIN athletes ath ON ath.id = a.athlete_id
       WHERE sp.channel = ? AND sp.status = 'queued'
         AND a.country = ?
         AND ${cardReadyClause("a", ch.cardKind)}
       ORDER BY sp.created_at ASC, sp.id ASC
       LIMIT 1`,
      [ch.name, ch.country],
    )
  ).results;
  if (!row) {
    await warnIfWaitingForCards(db, ch);
    return { posted: false, error: null, empty: true, fatal: false };
  }

  // Sidste kontrol før noget forlader huset. En kø-række kan være oprettet af
  // en ældre version af koden — den må ikke kunne poste alligevel.
  if (row.country !== ch.country || !distributionAllowed(row.country)) {
    console.log(`  ${ch.name}: springer ${row.country}-artikel over (kanalen er ${ch.country})`);
    await db.execute("UPDATE social_posts SET status = 'expired' WHERE id = ?", [row.id]);
    return { posted: false, error: null, empty: false, fatal: false };
  }

  const content = buildContent(row, ch);

  // Instagram: invite the article's athletes as collaborators (collab.ts).
  const invites =
    ch.platform === "instagram" && collabEnabled()
      ? pickCollaborators(await loadCandidates(db, row.article_id, ch.country))
      : [];
  if (invites.length) content.collaborators = invites.map((c) => normaliseHandle(c.handle));

  if (dryRun) {
    console.log(
      `  ${ch.name} [dry-run]: ville poste "${row.title}" → ${content.url}` +
        (invites.length ? ` (collab: ${content.collaborators!.join(", ")})` : ""),
    );
    // Dry-run skriver intet, så næste runde ville hente den SAMME række og
    // kunne love det samme opslag fire gange. Stop bygen efter ét.
    return { posted: false, error: null, empty: true, fatal: false };
  }

  // Claim the row BEFORE anything leaves the house (2026-11-23, from the Skovkort
  // review's "a retried write must not count twice"). The post used to go out and
  // THEN the row was marked posted; if that write failed, the catch below put the
  // row back to 'queued' and the next run posted the article a second time. Now:
  // queued → posting → posted. A row that stays 'posting' (the post went out but
  // could not be recorded, or the runner died mid-post) is never picked again —
  // the queue reads 'queued' only. Find them with `WHERE status = 'posting'`.
  await db.execute(
    "UPDATE social_posts SET status = 'posting' WHERE id = ? AND status = 'queued'",
    [row.id],
  );

  let result: Awaited<ReturnType<SocialChannel["post"]>>;
  try {
    result = await ch.post(content);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);

    // Kontoen kunne ikke logge ind: lad kø-rækken være HELT i fred. Artiklen
    // fejlede ikke — den nåede aldrig ud af huset. Talte vi forsøg op her,
    // ville et forkert kodeord tømme køen i timen, tre timer pr. artikel.
    // (It is only released from 'posting' back to 'queued', attempts untouched.)
    if (err instanceof ChannelAuthError) {
      await db.execute("UPDATE social_posts SET status = 'queued' WHERE id = ?", [row.id]);
      console.error(`  ${ch.name}: KONTO-FEJL — intet forsøg brugt, køen står urørt: ${msg}`);
      return { posted: false, error: msg, empty: false, fatal: true };
    }

    const exhausted = row.attempts + 1 >= MAX_ATTEMPTS;
    await db.execute(
      `UPDATE social_posts
       SET attempts = attempts + 1, last_error = ?, status = ?
       WHERE id = ?`,
      [msg.slice(0, 500), exhausted ? "failed" : "queued", row.id],
    );
    console.error(`  ${ch.name}: FEJL (forsøg ${row.attempts + 1}/${MAX_ATTEMPTS}): ${msg}`);
    return { posted: false, error: msg, empty: false, fatal: true };
  }

  // The post is OUT. From here nothing may put the row back in the queue.
  const { postUrl, mediaId, collaborators } = result;
  try {
    await db.execute(
      `UPDATE social_posts
       SET status = 'posted', posted_at = datetime('now'), post_url = ?, attempts = attempts + 1
       WHERE id = ?`,
      [postUrl, row.id],
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`  ${ch.name}: POSTED "${row.title}"${postUrl ? ` → ${postUrl}` : ""} but NOT recorded — `
      + `the row stays 'posting' and will not be posted again: ${msg}`);
    // Stop this channel's burst: the database is not answering.
    return { posted: true, error: msg, empty: false, fatal: true };
  }
  console.log(`  ${ch.name}: postet "${row.title}"${postUrl ? ` → ${postUrl}` : ""}`);
  // Only the invites that actually went out count against the weekly limit.
  const sent = invites.filter((c) => (collaborators ?? []).includes(normaliseHandle(c.handle)));
  if (sent.length) {
    try {
      await recordInvites(db, sent, row.article_id, ch.name, mediaId ?? null);
      console.log(`  ${ch.name}: collab invite → ${sent.map((c) => normaliseHandle(c.handle)).join(", ")}`);
    } catch (err) {
      // The post is out; a failed bookkeeping row must not mark it failed.
      console.error(`  ${ch.name}: collab invites sent but not recorded: ${err instanceof Error ? err.message : err}`);
    }
  }
  return { posted: true, error: null, empty: false, fatal: false };
}

/**
 * Dræn én kanal: post så mange fra køen som pacingen har budgetteret siden
 * sidste opslag (se `postsAllowedNow` — og hvorfor det ikke længere er ét).
 *
 * Bygen stopper ved første fejl. En kanal der lige har afvist et opslag, skal
 * ikke have tre til i samme sekund: ved en platform-nedetid ville det brænde
 * tre forsøg af på tre artikler i stedet for ét på én.
 */
async function drainChannel(
  db: D1Client,
  ch: SocialChannel,
  dryRun: boolean,
): Promise<{ posted: number; error: string | null }> {
  const [{ depth }] = (
    await db.query<{ depth: number }>(
      `SELECT COUNT(*) AS depth FROM social_posts WHERE channel = ? AND status = 'queued'`,
      [ch.name],
    )
  ).results;

  const [last] = (
    await db.query<{ posted_at: string | null }>(
      `SELECT MAX(posted_at) AS posted_at FROM social_posts WHERE channel = ? AND status = 'posted'`,
      [ch.name],
    )
  ).results;

  // Hvor lang tid har den ÆLDSTE i køen igen? Pacingen skal kende sin deadline,
  // ellers spacer den de sidste artikler med 3 timer mens de har 4 tilbage.
  // Bemærk: rækken behøver ikke have sit kampkort — den udløber uanset.
  const [oldest] = (
    await db.query<{ created_at: string | null }>(
      `SELECT MIN(created_at) AS created_at FROM social_posts WHERE channel = ? AND status = 'queued'`,
      [ch.name],
    )
  ).results;
  // Kanalens egen config hele vejen — også til udløbet. De to er ens i dag,
  // men et Bluesky-specifikt expiry ville ellers blive regnet med DEFAULT her
  // og med kanalens tal to linjer nede.
  const cfg = pacingFor(ch.name);
  const leftMin = oldest?.created_at ? minutesUntilExpiry(oldest.created_at, new Date(), cfg) : null;

  const allowed = postsAllowedNow(last?.posted_at ?? null, depth, new Date(), cfg, leftMin);
  const gap = computeGapMinutes(depth, cfg, leftMin);
  if (allowed === 0) {
    console.log(`  ${ch.name}: venter (kø ${depth}, gap ${gap} min, sidst ${last?.posted_at ?? "aldrig"})`);
    return { posted: 0, error: null };
  }
  if (allowed > 1) {
    console.log(
      `  ${ch.name}: indhenter — kø ${depth}, gap ${gap} min` +
        `${leftMin !== null ? `, ældste udløber om ${Math.round(leftMin / 60)} t` : ""}` +
        `, sidst ${last?.posted_at}, sender op til ${allowed}`,
    );
  }

  // Afstanden inden i kørslen. `allowed` siger hvor mange vi SKYLDER; her
  // afgøres hvor mange der kan nå at blive sendt med luft imellem, og om der
  // overhovedet er tid til luft. Se IN_RUN_SPACING_MINUTES.
  const rushing = spacingWouldCostPosts(depth, leftMin);
  const toSend = rushing ? allowed : postsFittingInRun(allowed);
  if (allowed > 1) {
    console.log(
      rushing
        ? `  ${ch.name}: ingen spredning — køen når ikke at blive tom inden den ældste udløber`
        : `  ${ch.name}: sender ${toSend} med ${IN_RUN_SPACING_MINUTES} min mellemrum`,
    );
  }

  let posted = 0;
  for (let i = 0; i < toSend; i++) {
    // Vent FØR opslaget, aldrig efter: en ventetid efter det sidste opslag er
    // ren spildt jobtid, og kørslen skal slutte når der ikke er mere at sende.
    if (i > 0 && !rushing && !dryRun) {
      console.log(`  ${ch.name}: venter ${IN_RUN_SPACING_MINUTES} min før næste opslag…`);
      await new Promise((r) => setTimeout(r, IN_RUN_SPACING_MINUTES * 60_000));
    }
    const res = await postOne(db, ch, dryRun);
    if (res.posted) posted++;
    if (res.empty || res.fatal) return { posted, error: res.error };
  }
  return { posted, error: null };
}

/**
 * Drain every channel AT THE SAME TIME.
 *
 * The in-run spacing (RUN_BUDGET_MINUTES) is a budget per CHANNEL, but the
 * channels used to run one after another, so their waits added up: three
 * British channels with two posts each = 90 minutes of sleeping against the
 * job's 70-minute timeout. 5 of 8 runs from 3-5 October were killed that way,
 * always before the channels at the end of the list — and Threads is last.
 * In parallel, a run lasts as long as its slowest channel.
 *
 * A channel that throws is recorded as that channel's error; it never stops
 * the others (they post to different accounts and different queue rows).
 */
export async function drainAll<C extends { name: string }>(
  channels: C[],
  drain: (ch: C) => Promise<{ posted: number; error: string | null }>,
): Promise<{ posted: number; errors: string[] }> {
  const results = await Promise.all(
    channels.map((ch) =>
      drain(ch).catch((err: unknown) => ({ posted: 0, error: err instanceof Error ? err.message : String(err) })),
    ),
  );
  const errors = results.flatMap((r, i) => (r.error ? [`${channels[i].name}: ${r.error}`] : []));
  return { posted: results.reduce((s, r) => s + r.posted, 0), errors };
}

async function main(): Promise<void> {
  const dryRun = process.argv.includes("--dry-run");
  const disabled = ALL_CHANNELS.filter((c) => channelIsDisabled(c.name));
  for (const c of disabled) {
    console.log(`  ${c.name}: SLÅET FRA med vilje (SOCIAL_DISABLED_CHANNELS) — se channelIsDisabled`);
  }
  const channels = ALL_CHANNELS.filter((c) => c.isConfigured() && !channelIsDisabled(c.name));

  if (channels.length === 0) {
    console.log("Ingen kanaler konfigureret (secrets mangler) — intet at gøre.");
    return;
  }
  console.log(`Kanaler: ${channels.map((c) => c.name).join(", ")}${dryRun ? " [dry-run]" : ""}`);

  // Sig HØJT hvilke kendte kanaler der springes over. At en ukonfigureret kanal
  // forsvinder lydløst er med vilje (secrets kan komme gradvist), men det gør
  // en manglende LEDNINGSFØRING umulig at skelne fra «ikke sat op endnu»:
  // 15. september stod Instagram klar med secrets i GitHub, men uden env-linjer
  // i social-post.yml — og kanalen forsvandt uden et ord. Linjen her er den
  // eneste grund til at det blev opdaget.
  const skipped = ALL_CHANNELS.filter((c) => !c.isConfigured()).map((c) => c.name);
  if (skipped.length > 0) {
    console.log(`Springes over (mangler secrets i miljøet): ${skipped.join(", ")}`);
  }

  const db = createD1Client();

  const added = await enqueue(db, channels);
  if (added > 0) console.log(`Enqueued ${added} nye kø-rækker.`);

  const expired = await expireStale(db);
  if (expired > 0) console.log(`Markerede ${expired} forældede kø-rækker som expired.`);

  // Read back whether earlier collab invites were accepted or declined; a
  // decline pauses that athlete (collab.ts). Best effort — never stops a run.
  if (!dryRun && collabEnabled()) {
    for (const ch of channels.filter((c) => c.platform === "instagram")) {
      await refreshInviteStatus(
        db,
        ch.name,
        graphFor(ch.country),
        readAccountEnv("instagram", ch.country, "ACCESS_TOKEN")!,
      ).catch((err: unknown) => console.log(`  ${ch.name}: collab status check failed: ${err instanceof Error ? err.message : err}`));
    }
  }

  const { posted: postedTotal, errors } = await drainAll(channels, (ch) => drainChannel(db, ch, dryRun));
  console.log(`I alt postet: ${postedTotal}`);

  if (errors.length > 0) {
    console.error(`\n${errors.length} kanal-fejl — se ovenfor.`);
    process.exit(1);
  }
}

/**
 * Kør KUN når filen er startet direkte.
 *
 * Uden vagten kørte et `import` af denne fil hele posteringen — en test der
 * blot ville tjekke en konstant, ville med secrets i miljøet kunne POSTE.
 * Præcis den slags utilsigtede udsendelse er grunden til at filen findes i
 * denne form i dag.
 */
const runDirectly = process.argv[1]?.endsWith("post-social.ts") ?? false;
if (runDirectly) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
