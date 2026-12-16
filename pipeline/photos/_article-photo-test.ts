import assert from "node:assert/strict";
import sharp from "sharp";
import { compressArticlePhoto, exifCredit, worthReplacing, articlePhotoKey } from "./article-photo";

let pass = 0;
async function t(name: string, fn: () => Promise<void> | void) {
  await fn();
  pass++;
  console.log(`✓ ${name}`);
}

const noisy = async (w: number, h: number) =>
  sharp(Buffer.from(Array.from({ length: w * h * 3 }, (_, i) => (i * 7919) % 251)), { raw: { width: w, height: h, channels: 3 } })
    .jpeg({ quality: 98 })
    .withExif({ IFD0: { Artist: "Rich Schultz", Copyright: "Copyright 2026 Iona Athletics" } })
    .toBuffer();

async function main() {
  await t("a wide photo is shrunk to 1200 px and gets smaller", async () => {
    const big = await noisy(1920, 1080);
    const out = await compressArticlePhoto(big);
    assert.equal(out.width, 1200);
    assert.equal(out.height, 675);
    assert.ok(out.bytes.length < big.length);
  });

  await t("a small photo is never enlarged", async () => {
    const out = await compressArticlePhoto(await noisy(800, 600));
    assert.equal(out.width, 800);
  });

  await t("EXIF is dropped from the output", async () => {
    const out = await compressArticlePhoto(await noisy(400, 300));
    assert.equal((await sharp(out.bytes).metadata()).exif, undefined);
  });

  await t("EXIF Artist and Copyright are read", async () => {
    const meta = await sharp(await noisy(100, 100)).metadata();
    assert.deepEqual(exifCredit(meta.exif), { artist: "Rich Schultz", copyright: "Copyright 2026 Iona Athletics" });
  });

  await t("no EXIF gives nulls", () => {
    assert.deepEqual(exifCredit(undefined), { artist: null, copyright: null });
    assert.deepEqual(exifCredit(Buffer.from("junk")), { artist: null, copyright: null });
  });

  await t("only a 10% saving replaces the file", () => {
    assert.equal(worthReplacing(100_000, 90_000), true);
    assert.equal(worthReplacing(100_000, 95_000), false);
  });

  await t("key", () => assert.equal(articlePhotoKey(966), "photos/article-966.jpg"));

  console.log(`${pass} pass`);
}

main().catch((err) => { console.error(err); process.exit(1); });
