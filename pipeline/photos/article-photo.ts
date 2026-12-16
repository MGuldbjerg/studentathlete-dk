/**
 * Article photos in R2 (photos/article-<id>.jpg, served from media.studentathlete.dk).
 * Every photo is compressed on the way in: at most 1200 px wide (the hero and the
 * 1200×630 share image never need more), mozjpeg quality 80, EXIF dropped
 * (the photographer is kept in articles.photo_photographer instead).
 *
 *   npx tsx pipeline/photos/article-photo.ts --set <articleId> --image <url> --source <pageUrl>
 *        --school "School" [--photographer "Name"] [--dry]
 *   npx tsx pipeline/photos/article-photo.ts --recompress [--dry]
 *
 * --set prints the file's EXIF Artist/Copyright so the photographer can be named (Mikkel 8/12).
 * --recompress re-encodes the photos already stored, under the same key, and only
 * when the result is at least 10% smaller, so running it twice changes nothing.
 */
import sharp from "sharp";
import { createD1Client } from "../lib/d1-client";
import { R2ObjectClient } from "../lib/card-store";

export const ARTICLE_PHOTO_MAX_WIDTH = 1200;
export const ARTICLE_PHOTO_QUALITY = 80;
const MEDIA_BASE = "https://media.studentathlete.dk/";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

export const articlePhotoKey = (articleId: number) => `photos/article-${articleId}.jpg`;

/** A web-sized JPEG: rotated upright, at most 1200 px wide, never enlarged. */
export async function compressArticlePhoto(input: Buffer): Promise<{ bytes: Buffer; width: number; height: number }> {
  const { data, info } = await sharp(input)
    .rotate()
    .resize({ width: ARTICLE_PHOTO_MAX_WIDTH, withoutEnlargement: true })
    .jpeg({ quality: ARTICLE_PHOTO_QUALITY, mozjpeg: true })
    .toBuffer({ resolveWithObject: true });
  return { bytes: data, width: info.width, height: info.height };
}

/** Keep the new file only when it saves at least 10%. */
export const worthReplacing = (oldBytes: number, newBytes: number) => newBytes <= oldBytes * 0.9;

/** EXIF Artist and Copyright, read straight from the TIFF tags (no extra dependency). */
export function exifCredit(exif: Buffer | undefined): { artist: string | null; copyright: string | null } {
  const none = { artist: null, copyright: null };
  if (!exif) return none;
  const start = exif.indexOf("Exif\0\0") >= 0 ? exif.indexOf("Exif\0\0") + 6 : 0;
  const t = exif.subarray(start);
  if (t.length < 8) return none;
  const le = t.toString("latin1", 0, 2) === "II";
  const u16 = (o: number) => (le ? t.readUInt16LE(o) : t.readUInt16BE(o));
  const u32 = (o: number) => (le ? t.readUInt32LE(o) : t.readUInt32BE(o));
  const ifd = u32(4);
  if (ifd + 2 > t.length) return none;
  const out: { artist: string | null; copyright: string | null } = { ...none };
  for (let i = 0, n = u16(ifd); i < n; i++) {
    const e = ifd + 2 + i * 12;
    if (e + 12 > t.length) break;
    const tag = u16(e);
    if ((tag !== 0x013b && tag !== 0x8298) || u16(e + 2) !== 2) continue;
    const count = u32(e + 4);
    const off = count <= 4 ? e + 8 : u32(e + 8);
    if (off + count > t.length) continue;
    const value = t.toString("utf8", off, off + count).replace(/\0+/g, " ").trim() || null;
    if (tag === 0x013b) out.artist = value;
    else out.copyright = value;
  }
  return out;
}

function arg(name: string): string | null {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] ?? null : null;
}

const kb = (n: number) => `${Math.round(n / 1024)} KB`;

async function setPhoto(dry: boolean) {
  const id = Number(arg("--set"));
  const image = arg("--image");
  const source = arg("--source");
  const school = arg("--school");
  const photographer = arg("--photographer");
  if (!id || !image || !source || !school) throw new Error("--set <id> --image <url> --source <url> --school <name> are required");
  const res = await fetch(image, { headers: { "User-Agent": UA } });
  if (!res.ok) throw new Error(`GET ${image}: ${res.status}`);
  const original = Buffer.from(await res.arrayBuffer());
  const meta = await sharp(original).metadata();
  const exif = exifCredit(meta.exif);
  if (exif.artist || exif.copyright) console.log(`EXIF: Artist=${exif.artist ?? "-"} Copyright=${exif.copyright ?? "-"}`);
  const out = await compressArticlePhoto(original);
  console.log(`${meta.width}x${meta.height} ${kb(original.length)} → ${out.width}x${out.height} ${kb(out.bytes.length)}`);
  if (dry) return;
  const key = articlePhotoKey(id);
  await R2ObjectClient.fromEnv().put(key, out.bytes, "image/jpeg");
  const db = createD1Client();
  await db.query(
    `UPDATE articles SET photo_url = ?, photo_photographer = ?, photo_school = ?, photo_source_url = ? WHERE id = ?`,
    [MEDIA_BASE + key, photographer, school, source, id],
  );
  console.log(`article ${id}: ${MEDIA_BASE + key}${photographer ? ` (${photographer})` : ""}`);
}

async function recompress(dry: boolean) {
  const db = createD1Client();
  const rows = (await db.query<{ id: number; photo_url: string }>(
    `SELECT id, photo_url FROM articles WHERE photo_url LIKE ? ORDER BY id`, [MEDIA_BASE + "photos/article-%"])).results;
  const r2 = R2ObjectClient.fromEnv();
  let before = 0, after = 0, replaced = 0;
  for (const row of rows) {
    const key = row.photo_url.slice(MEDIA_BASE.length);
    const stored = await r2.get(key);
    if (!stored) { console.log(`article ${row.id}: ${key} missing in R2`); continue; }
    const old = Buffer.from(stored.bytes);
    const out = await compressArticlePhoto(old);
    const keep = worthReplacing(old.length, out.bytes.length);
    before += old.length;
    after += keep ? out.bytes.length : old.length;
    console.log(`article ${row.id}: ${kb(old.length)} → ${kb(out.bytes.length)} (${out.width}x${out.height})${keep ? "" : " kept as is"}`);
    if (keep && !dry) { await r2.put(key, out.bytes, "image/jpeg"); replaced++; }
  }
  console.log(`${rows.length} photos: ${kb(before)} → ${kb(after)}${dry ? " (dry run)" : `, ${replaced} replaced`}`);
}

if (process.argv[1]?.endsWith("article-photo.ts")) {
  const dry = process.argv.includes("--dry");
  const run = process.argv.includes("--recompress") ? recompress(dry) : setPhoto(dry);
  run.catch((err) => { console.error(err); process.exit(1); });
}
