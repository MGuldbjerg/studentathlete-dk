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
 */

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

export function headshotPhotographer(html: string, imageUrl: string): string | null {
  const path = imagePath(imageUrl);
  if (!path) return null;
  const m = html.match(/<script[^>]*id="__NUXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) return null;
  let data: unknown[];
  try {
    const parsed = JSON.parse(m[1]);
    if (!Array.isArray(parsed)) return null;
    data = parsed;
  } catch {
    return null;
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
    if (typeof name === "string" && name.trim()) names.add(name.replace(/\s+/g, " ").trim());
  }
  return names.size === 1 ? [...names][0] : null;
}
