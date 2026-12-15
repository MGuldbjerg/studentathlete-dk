/**
 * The admin athlete picker (athlete-search.ts): folding, ranking, excluding,
 * and the article_athletes rows the forms write.
 * Run: npx tsx src/lib/_athlete-search-test.ts
 */
import { articleAthleteRows, foldForSearch, parseIdList, searchAthletes, type AthleteOption } from "./athlete-search";

let passed = 0;
let failed = 0;
function ok(cond: boolean, name: string): void {
  if (cond) passed++;
  else { failed++; console.error(`  ✗ ${name}`); }
}

const o = (id: number, name: string, sport = "soccer", university = "Somewhere University"): AthleteOption =>
  ({ id, name, sport, university });
const options: AthleteOption[] = [
  o(1, "Oliver Møller-Jensen", "soccer", "Indiana University"),
  o(2, "Villads Landsperg", "soccer", "Southern Methodist University"),
  o(3, "Riley Moloney", "soccer", "North Carolina State University"),
  o(4, "Molly Riley", "tennis", "Duke University"),
  o(5, "Åse Ærø", "rowing", "Yale University"),
  ...Array.from({ length: 40 }, (_, i) => o(100 + i, `Player ${i}`, "soccer", "Big State")),
];
const ids = (q: string, opts?: Parameters<typeof searchAthletes>[2]) => searchAthletes(options, q, opts).map((x) => x.id);

// Folding
ok(foldForSearch("Møller-Jensen") === "moller jensen", "ø folds to o, hyphen to space");
ok(foldForSearch("Åse Ærø") === "ase aero", "å, æ fold");
ok(foldForSearch("  José  ") === "jose", "accents and outer space");

// Matching
ok(ids("moller").join() === "1", "MLS spelling finds the Danish name");
ok(ids("Møller").join() === "1", "Danish spelling finds it too");
ok(ids("moloney").join() === "3", "surname");
ok(ids("riley nc state").length === 0, "words must all match ('nc' isn't in 'north carolina')");
ok(ids("riley north carolina").join() === "3", "name + school words");
ok(ids("indiana").join() === "1", "school only");
ok(ids("").length === 0 && ids("   ").length === 0, "empty query → nothing (no 3,000-row dump)");
ok(ids("zzz").length === 0, "no match");

// Ranking: a name starting with the query beats one that only contains it
ok(ids("riley").join() === "3,4", `name-start first (got ${ids("riley")})`);
ok(ids("moller").join() === "1" && ids("jensen").join() === "1", "a surname part matches");
ok(ids("lands")[0] === 2, "surname prefix found");

// Limit and exclude
ok(ids("player").length === 15, "default limit 15");
ok(ids("player", { limit: 5 }).length === 5, "custom limit");
ok(!ids("riley", { exclude: [3] }).includes(3), "excluded ids never show");

// article_athletes rows
{
  const rows = articleAthleteRows(3, [2, 3, 2, 1]);
  ok(JSON.stringify(rows) === JSON.stringify([
    { athlete_id: 3, role: "primary" }, { athlete_id: 2, role: "featured" }, { athlete_id: 1, role: "featured" },
  ]), `subject primary, others featured, no duplicates (got ${JSON.stringify(rows)})`);
}
ok(JSON.stringify(articleAthleteRows(null, [1, 2])) === JSON.stringify([
  { athlete_id: 1, role: "featured" }, { athlete_id: 2, role: "featured" },
]), "no subject: everyone featured (the two-Dane article)");
ok(articleAthleteRows(null, []).length === 0, "no athletes → no rows (DELETE only)");
ok(articleAthleteRows(0, [-1, 1.5, NaN]).length === 0, "invalid ids dropped");

// Request parsing
ok(parseIdList(undefined) === undefined, "field not sent → undefined (links untouched)");
ok(JSON.stringify(parseIdList([1, "2", "x", -3, 4.5])) === "[1,2]", "ids coerced and filtered");
ok(JSON.stringify(parseIdList("1,2")) === "[]", "not an array → empty list");

console.log(`athlete-search: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
