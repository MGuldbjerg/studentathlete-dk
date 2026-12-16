/**
 * The photographer a school's own page names for one image.
 *
 * Sidearm's Nuxt sites (usfdons.com and others) ship every image with its metadata
 * in the page's `__NUXT_DATA__` payload: a flat JSON array where objects hold indexes
 * into the array. An image object carries `url` and `creditName`; the caption the page
 * shows («Photo by: Christina Leung») comes from that `creditName`.
 *
 * The same page also lists the whole roster's headshots and its news photos, so the
 * credit is read only from objects that point at THIS image's path, never from the
 * page in general. If those objects disagree, or none names anyone, the answer is
 * null: no name is better than a wrong one (USF, 2026-12-16 — the school's default
 * photographer then fills in, see headshotCredit in src/lib/photo-credit.ts).
 *
 * `creditName` is not always a name. Bowling Green (2026-12-16) has «ALL RIGHTS RESERVED
 * &amp; COPYRIGHT BY GLASS CITY PHOTOGRAPY LLC» on a headshot: an outside agency's
 * copyright, which the school's permission may not cover. Such a notice is never a
 * photographer; headshotCreditInfo returns it as `rightsNotice` so the caller can hold
 * the photo back for Mikkel instead of crediting the notice.
 */

/** The few entities Sidearm leaves in payload strings ("&amp;"). */
export function decodeEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
}

/** A copyright or licensing notice rather than a person's name. */
export function isRightsNotice(credit: string): boolean {
  return /copyright|all rights reserved|©|\(c\)\s|licen[cs]ed|getty|usa today|imagn|associated press/i.test(credit);
}

/** "/images/2025/8/27/Herbie_Johnson_Headshot.jpg" from a plain or resize-wrapped image URL. */
export function imagePath(url: string): string | null {
  let u = url;
  try {
    const parsed = new URL(url);
    // images.sidearmdev.com/resize?url=<encoded original>&width=…
    const inner = parsed.searchParams.get("url");
    if (inner) u = inner;
  } catch {
    /* not absolute: use as given */
  }
  const m = u.split("?")[0].match(/\/images\/.+$/);
  return m ? m[0] : null;
}

export interface HeadshotCreditInfo {
  /** The one name the page gives this image, or null. */
  photographer: string | null;
  /** A copyright notice the page gives this image instead of a name, or null. */
  rightsNotice: string | null;
}

export function headshotPhotographer(html: string, imageUrl: string): string | null {
  return headshotCreditInfo(html, imageUrl).photographer;
}

export function headshotCreditInfo(html: string, imageUrl: string): HeadshotCreditInfo {
  const none = { photographer: null, rightsNotice: null };
  const path = imagePath(imageUrl);
  if (!path) return none;
  const m = html.match(/<script[^>]*id="__NUXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) return none;
  let data: unknown[];
  try {
    const parsed = JSON.parse(m[1]);
    if (!Array.isArray(parsed)) return none;
    data = parsed;
  } catch {
    return none;
  }
  const at = (v: unknown): unknown => (typeof v === "number" && Number.isInteger(v) && v >= 0 && v < data.length ? data[v] : undefined);
  const names = new Set<string>();
  for (const o of data) {
    if (!o || typeof o !== "object" || Array.isArray(o) || !("creditName" in o)) continue;
    const obj = o as Record<string, unknown>;
    const pointsHere = Object.values(obj).some((v) => {
      const s = at(v);
      return typeof s === "string" && imagePath(s) === path;
    });
    if (!pointsHere) continue;
    const name = at(obj.creditName);
    if (typeof name === "string" && name.trim()) names.add(decodeEntities(name).replace(/\s+/g, " ").trim());
  }
  const notices = [...names].filter(isRightsNotice);
  const people = [...names].filter((n) => !isRightsNotice(n));
  return {
    photographer: notices.length === 0 && people.length === 1 ? people[0] : null,
    rightsNotice: notices[0] ?? null,
  };
}
