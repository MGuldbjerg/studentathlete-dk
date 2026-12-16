/**
 * Tests for headshot-photographer.ts. Run: npx tsx pipeline/scrape/_headshot-photographer-test.ts
 *
 * The payload is shaped like usfdons.com's (2026-12-16): the athlete's page lists the
 * whole roster's headshots plus news photos, each image object pointing at its url and
 * creditName by index, and the same image may appear twice (once with no credit).
 */
import { decodeEntities, headshotCreditInfo, headshotPhotographer, imagePath, isRightsNotice, photographerFromNotice } from "./headshot-photographer";

let passed = 0;
let failed = 0;
function eq(actual: unknown, expected: unknown, name: string): void {
  if (JSON.stringify(actual) === JSON.stringify(expected)) { passed++; return; }
  failed++;
  console.error(`✗ ${name}\n   expected ${JSON.stringify(expected)}\n   got      ${JSON.stringify(actual)}`);
}

const CDN = "https://dxbhsrqyrr690.cloudfront.net/sidearm.nextgen.sites/usfca.sidearmsports.com";
const resize = (path: string) => `https://images.sidearmdev.com/resize?url=${encodeURIComponent(CDN + path)}&width=1600&type=jpeg`;

const payload = [
  { data: 1 },
  "Christina Leung",                                    // 1
  "/images/2025/8/27/Herbie_Johnson_Headshot.jpg",      // 2
  "Anthony Ulberg",                                     // 3
  "/images/2026/8/18/usf3cl02321_55457490418_o.jpg",    // 4
  "/images/2026/9/11/shaw.png",                         // 5
  "/images/2026/1/1/disputed.jpg",                      // 6
  { url: 2, creditName: 1, altText: 9 },                 // Herbie, credited
  { url: 2, creditName: 10 },                            // Herbie again, roster list: no credit
  "Herbie Johnson Headshot",                            // 9
  null,                                                 // 10
  { url: 4, creditName: 3 },                             // Oscar's action photo by Anthony Ulberg
  { url: 5, creditName: 10 },                            // Keira: listed, nobody named
  { url: 6, creditName: 1 },
  { url: 6, creditName: 3 },                             // two names for one image
];
const page = (data: unknown) =>
  `<html><body><img src="x"><script type="application/json" id="__NUXT_DATA__" data-ssr="true">${JSON.stringify(data)}</script></body></html>`;
const html = page(payload);

eq(imagePath(resize("/images/2025/8/27/Herbie_Johnson_Headshot.jpg")), "/images/2025/8/27/Herbie_Johnson_Headshot.jpg", "path from a resize URL");
eq(imagePath(CDN + "/images/2026/9/11/shaw.png?w=10"), "/images/2026/9/11/shaw.png", "path from a plain URL, query dropped");
eq(imagePath("https://example.com/logo.png"), null, "no /images/ path → null");

eq(headshotPhotographer(html, resize("/images/2025/8/27/Herbie_Johnson_Headshot.jpg")), "Christina Leung", "credited headshot, uncredited duplicate ignored");
eq(headshotPhotographer(html, resize("/images/2026/8/18/usf3cl02321_55457490418_o.jpg")), "Anthony Ulberg", "another photographer is read as such");
eq(headshotPhotographer(html, resize("/images/2026/9/11/shaw.png")), null, "image listed with no credit → null");
eq(headshotPhotographer(html, resize("/images/2026/1/1/disputed.jpg")), null, "two names for one image → null, never a guess");
eq(headshotPhotographer(html, resize("/images/2020/1/1/elsewhere.jpg")), null, "image not on the page → null, not some other photo's credit");
eq(headshotPhotographer("<html>no payload</html>", resize("/images/2025/8/27/Herbie_Johnson_Headshot.jpg")), null, "no payload → null");
eq(headshotPhotographer(page("not json") .replace('"not json"', "{broken"), resize("/images/2025/8/27/Herbie_Johnson_Headshot.jpg")), null, "broken payload → null");

// Bowling Green, 2026-12-16: a copyright notice where a name should be.
const bg = page([
  { data: 1 },
  "/images/2026/8/17/Christensen_Mads_5_080326BrianDempsey.jpg",  // 1
  "ALL RIGHTS RESERVED &amp; COPYRIGHT BY GLASS CITY PHOTOGRAPY LLC", // 2
  { url: 1, creditName: 2 },
  "/images/2026/1/1/both.jpg",                                       // 4
  "Drake Harlett, BGSU Athletics",                                   // 5
  { url: 4, creditName: 5 },
  { url: 4, creditName: 2 },
  "/images/2026/1/1/amp.jpg",                                        // 8
  "Smith &amp; Jones Photo",                                         // 9
  { url: 8, creditName: 9 },
]);
const mads = resize("/images/2026/8/17/Christensen_Mads_5_080326BrianDempsey.jpg");
eq(headshotCreditInfo(bg, mads), { photographer: "Glass City Photograpy", rightsNotice: "ALL RIGHTS RESERVED & COPYRIGHT BY GLASS CITY PHOTOGRAPY LLC" },
  "copyright notice → the holder it names is credited (Mikkel 2026-12-16), notice kept for the log");
eq(headshotPhotographer(bg, mads), "Glass City Photograpy", "the notice itself is never the photographer, the holder's name is");
eq(headshotCreditInfo(bg, resize("/images/2026/1/1/both.jpg")), { photographer: null, rightsNotice: "ALL RIGHTS RESERVED & COPYRIGHT BY GLASS CITY PHOTOGRAPY LLC" },
  "a name next to a notice → still held back");
eq(headshotPhotographer(bg, resize("/images/2026/1/1/amp.jpg")), "Smith & Jones Photo", "entities decoded in a real name");
eq(isRightsNotice("© 2026 Jane Doe"), true, "© is a notice");
eq(photographerFromNotice("© 2026 Jane Doe"), "Jane Doe", "© year name");
eq(photographerFromNotice("Copyright 2025 Smith Photo, Inc."), "Smith Photo", "company suffix dropped");
eq(photographerFromNotice("ALL RIGHTS RESERVED"), null, "no holder → null");
eq(photographerFromNotice("© 2026 Getty Images"), null, "wire agency → never credited this way");
eq(photographerFromNotice("Copyright USA TODAY Sports"), null, "wire agency (USA TODAY) → null");
const wire = page([{ data: 1 }, "/images/2026/2/2/w.jpg", "© 2026 Getty Images", { url: 1, creditName: 2 }]);
eq(headshotCreditInfo(wire, resize("/images/2026/2/2/w.jpg")), { photographer: null, rightsNotice: "© 2026 Getty Images" }, "wire photo → held back");
eq(isRightsNotice("Christina Leung"), false, "a name is not");
eq(decodeEntities("A &amp; B &#39;C&#39;"), "A & B 'C'", "entities");

// Radford story photo, 2026-12-16: the name is in creditText, creditName is null.
const rad = page([{ data: 1 }, "/images/2026/11/3/M2R-7.jpg", "Matthew Maldonado", null, { url: 1, creditText: 2, creditName: 3 },
  "/images/2026/1/1/same.jpg", "Jane Doe", { url: 5, creditText: 6, creditName: 6 }]);
eq(headshotPhotographer(rad, resize("/images/2026/11/3/M2R-7.jpg")), "Matthew Maldonado", "creditText is read");
eq(headshotPhotographer(rad, resize("/images/2026/1/1/same.jpg")), "Jane Doe", "same name in both fields → one name");

console.log(`\nheadshot-photographer: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
