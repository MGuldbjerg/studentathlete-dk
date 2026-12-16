/**
 * The credit line next to a photo (src/lib/photo-credit.ts, rendered by
 * src/components/ui/PhotoCredit.tsx). Run: npx tsx src/lib/_photo-credit-test.ts
 *
 * Holds the wording the permission email promises: photographer when known,
 * "{School} Athletics", a Source link — on both sites.
 */
import { creditedSchoolName, fillCreditTemplate, headshotCredit, photoCreditParts, photoCreditText, safeSourceUrl } from "./photo-credit";

let passed = 0;
let failed = 0;
function eq(actual: unknown, expected: unknown, name: string): void {
  if (JSON.stringify(actual) === JSON.stringify(expected)) passed++;
  else { failed++; console.error(`  ✗ ${name}\n    got:      ${JSON.stringify(actual)}\n    expected: ${JSON.stringify(expected)}`); }
}

const url = "https://goduke.com/sports/mens-soccer/roster/jane-doe/123";

// Full line
eq(photoCreditText({ photographer: "Jane Doe", schoolName: "Duke", sourceUrl: url, lang: "da" }),
  "Foto: Jane Doe · Duke Athletics · Kilde", "da: photographer · school · Kilde");
eq(photoCreditText({ photographer: "Jane Doe", schoolName: "Duke", sourceUrl: url, lang: "en" }),
  "Photo: Jane Doe · Duke Athletics · Source", "en: photographer · school · Source");

// Without photographer / without URL
eq(photoCreditText({ schoolName: "Duke", sourceUrl: url, lang: "en" }), "Photo: Duke Athletics · Source", "no photographer");
eq(photoCreditParts({ photographer: "Jane Doe", schoolName: "Duke", lang: "da" }),
  { text: "Foto: Jane Doe · Duke Athletics", link: null }, "no URL → no link");
eq(photoCreditParts({ sourceUrl: url, lang: "en" }), { text: "", link: { href: url, label: "Source" } }, "only a URL → the link alone");
eq(photoCreditParts({ lang: "en" }), { text: "", link: null }, "nothing known → nothing");

// The link itself
eq(photoCreditParts({ schoolName: "Duke", sourceUrl: url, lang: "da" }).link, { href: url, label: "Kilde" }, "link href and label");
eq(safeSourceUrl("javascript:alert(1)"), null, "javascript: is never linked");
eq(safeSourceUrl("/relative/path"), null, "a relative path is never linked");
eq(safeSourceUrl("  " + url + " "), url, "spaces trimmed");

// Legacy rows (before migration 080): only photo_credit
eq(photoCreditText({ creditLine: "Foto: NC State Athletics", lang: "da" }), "Foto: NC State Athletics", "legacy da as stored");
eq(photoCreditText({ creditLine: "Foto: NC State Athletics", lang: "en" }), "Photo: NC State Athletics", "legacy en: Foto → Photo");
eq(photoCreditText({ creditLine: "Photo: NC State Athletics", lang: "da" }), "Foto: NC State Athletics", "legacy da: Photo → Foto");

// The default credit suggest-photos.ts writes says the same as the structured line
eq(photoCreditText({ schoolName: "Duke", creditLine: "Foto: Duke Athletics", sourceUrl: url, lang: "en" }),
  "Photo: Duke Athletics · Source", "default stored credit = structured line");
// A school's preferred line wins, and its photographer is not repeated
eq(photoCreditText({ photographer: "Jane Doe", schoolName: "Duke", creditLine: "Jane Doe/Duke Athletics Communications", sourceUrl: url, lang: "en" }),
  "Photo: Jane Doe/Duke Athletics Communications · Source", "preferred credit line wins, no repeat");

// The school's short name (Mikkel, 2026-11-04): the email promises «Stony Brook Athletics»
const sb = { official: "State University of New York at Stony Brook", credited: creditedSchoolName("State University of New York at Stony Brook", "Stony Brook") };
eq(sb.credited, "Stony Brook", "short name preferred");
eq(creditedSchoolName("Duke University", null), "Duke University", "no short name → official");
eq(creditedSchoolName("Duke University", "  "), "Duke University", "blank short name → official");
eq(photoCreditText({ schoolName: sb.credited, schoolNames: sb, creditLine: "Foto: State University of New York at Stony Brook Athletics", sourceUrl: url, lang: "en" }),
  "Photo: Stony Brook Athletics · Source", "stored default with the official name → short name");
eq(photoCreditText({ schoolNames: sb, creditLine: "Foto: State University of New York at Stony Brook Athletics", lang: "da" }),
  "Foto: Stony Brook Athletics", "legacy row (no school passed) also gets the short name");
eq(photoCreditText({ schoolName: sb.credited, schoolNames: sb, creditLine: "Stony Brook Athletics/John Smith", lang: "en" }),
  "Photo: Stony Brook Athletics/John Smith", "a school's own line is left alone");

// A school's own headshot credit (Barry, 2026-11-18: «Credit all head shots to
// Michelle Murch/Barry Athletic Communications»), stored on schools (migration 089).
eq(headshotCredit("Duke University", {}), { credit: "Foto: Duke University Athletics", photographer: null },
  "no school wish → the default line, no photographer");
eq(headshotCredit("Barry University", { credit: "Barry Athletic Communications", photographer: "Michelle Murch" }),
  { credit: "Barry Athletic Communications", photographer: "Michelle Murch" }, "school wish → its line and photographer");
eq(headshotCredit("Barry University", { credit: "  ", photographer: " Michelle Murch " }),
  { credit: "Foto: Barry University Athletics", photographer: "Michelle Murch" }, "photographer only → default line + photographer");
const barry = headshotCredit("Barry University", { credit: "Barry Athletic Communications", photographer: "Michelle Murch" });
eq(photoCreditText({ schoolName: "Barry", creditLine: barry.credit, photographer: barry.photographer, sourceUrl: url, lang: "en" }),
  "Photo: Michelle Murch · Barry Athletic Communications · Source", "Barry's line as readers see it");

// A school's own credit line (schools.photo_headshot_credit) is used verbatim
// (Northern Michigan / Millersville, 2026-12-09).
const nmu = { official: "Northern Michigan University", credited: "Northern Michigan", own: "Northern Michigan University Athletics" };
eq(photoCreditText({ schoolNames: nmu, creditLine: "Northern Michigan University Athletics", lang: "en" }),
  "Photo: Northern Michigan University Athletics", "own line equal to the default wording is not shortened");
eq(photoCreditText({ schoolNames: { ...nmu, own: null }, creditLine: "Northern Michigan University Athletics", lang: "en" }),
  "Photo: Northern Michigan Athletics", "without an own line the default is still shortened");
const mu = { official: "Millersville University", credited: "Millersville", own: "Millersville University Athletic Communications" };
eq(photoCreditText({ photographer: "Jane Doe", schoolName: "Millersville", schoolNames: mu, sourceUrl: url, lang: "en" }),
  "Photo: Jane Doe · Millersville University Athletic Communications · Source", "article photo: own line replaces {school} Athletics");
eq(photoCreditText({ schoolName: "Millersville", schoolNames: { ...mu, own: "  " }, lang: "da" }),
  "Foto: Millersville Athletics", "blank own line → default");

// {photographer} in a school's line (USF, 2026-12-16: «credit Christina Leung - USF
// Athletics»; Mikkel: a photographer the page names wins, Christina only when none is).
const usfLine = "{photographer} - USF Athletics";
eq(fillCreditTemplate(usfLine, "Anthony Ulberg"), "Anthony Ulberg - USF Athletics", "template: named photographer");
eq(fillCreditTemplate(usfLine, null), "USF Athletics", "template: no name → placeholder and separator go");
eq(fillCreditTemplate("USF Athletics / {photographer}", " "), "USF Athletics", "template: separator before the placeholder goes too");
eq(fillCreditTemplate("Barry Athletic Communications", "X"), "Barry Athletic Communications", "no placeholder → unchanged");
eq(fillCreditTemplate("{photographer} · BGSU Athletics", "Drake Harlett, BGSU Athletics"), "Drake Harlett, BGSU Athletics",
  "name that already carries the school (BGSU caption) → not doubled");
eq(fillCreditTemplate("{photographer} · BGSU Athletics", "Kate Laney"), "Kate Laney · BGSU Athletics", "BGSU: plain name");
eq(fillCreditTemplate("{photographer} · BGSU Athletics", null), "BGSU Athletics", "BGSU: no name");
eq(headshotCredit("University of San Francisco", { credit: usfLine, photographer: "Christina Leung" }),
  { credit: "Christina Leung - USF Athletics", photographer: "Christina Leung" }, "USF headshot, page names no one → default photographer");
eq(headshotCredit("University of San Francisco", { credit: usfLine, photographer: "Christina Leung" }, "Anthony Ulberg"),
  { credit: "Anthony Ulberg - USF Athletics", photographer: "Anthony Ulberg" }, "USF headshot, page names someone → that name");
eq(headshotCredit("Barry University", { credit: "Barry Athletic Communications", photographer: "Michelle Murch" }, "Someone Else"),
  { credit: "Barry Athletic Communications", photographer: "Michelle Murch" }, "fixed line with its photographer: Barry's «all head shots» wins over the page");
eq(headshotCredit("Duke University", {}, "Jane Doe"), { credit: "Foto: Duke University Athletics", photographer: "Jane Doe" },
  "default school: the page's photographer is named, as the email promises");
const usf = { official: "University of San Francisco", credited: "San Francisco", own: usfLine, ownPhotographer: "Christina Leung" };
eq(photoCreditText({ schoolName: "San Francisco", schoolNames: usf, sourceUrl: url, lang: "en" }),
  "Photo: Christina Leung - USF Athletics · Source", "USF article photo, no photographer → Christina");
eq(photoCreditText({ photographer: "Anthony Ulberg", schoolName: "San Francisco", schoolNames: usf, sourceUrl: url, lang: "en" }),
  "Photo: Anthony Ulberg - USF Athletics · Source", "USF article photo by someone else → that name, once");
const stored = headshotCredit("University of San Francisco", { credit: usfLine, photographer: "Christina Leung" });
eq(photoCreditText({ schoolName: "San Francisco", schoolNames: usf, creditLine: stored.credit, photographer: stored.photographer, lang: "da" }),
  "Foto: Christina Leung - USF Athletics", "USF headshot as stored, photographer not repeated");
eq(photoCreditText({ schoolName: "San Francisco", schoolNames: { ...usf, ownPhotographer: null }, lang: "en" }),
  "Photo: USF Athletics", "template with no name at all never shows the braces");

console.log(`\nphoto-credit: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
