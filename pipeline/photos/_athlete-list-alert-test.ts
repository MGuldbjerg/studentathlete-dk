/**
 * The athlete_list alert message (pipeline/photos/athlete-list-alert.ts).
 * Run: npx tsx pipeline/photos/_athlete-list-alert-test.ts
 */
import { alertEmbed, type UnapprovedAthlete } from "./athlete-list-alert";

let passed = 0, failed = 0;
function ok(cond: boolean, name: string): void {
  if (cond) passed++; else { failed++; console.error(`  ✗ ${name}`); }
}

ok(alertEmbed([]) === null, "nothing new → no message");

const a = (id: number, name: string, school = "McKendree University"): UnapprovedAthlete =>
  ({ id, school, name, sport: "soccer", home_country: "UK", contact: "sid@example.edu" });

const one = alertEmbed([a(1, "Jane Doe")])!;
ok(one.title.includes("1 new athlete needs"), "singular title");
ok(one.fields!.length === 1 && one.fields![0].name === "McKendree University — sid@example.edu", "school + contact");
ok(one.fields![0].value.includes("• Jane Doe (soccer, UK)"), "athlete line");
ok(one.fields![0].value.includes('--clear "McKendree University" --names "Jane Doe"'), "ready --clear command");

const two = alertEmbed([a(1, "Jane Doe"), a(2, "John Roe"), a(3, "Ann Poe", "Other College")])!;
ok(two.title.includes("3 new athletes need"), "plural title");
ok(two.fields!.length === 2, "grouped by school");
ok(two.fields![0].value.includes('--names "Jane Doe; John Roe"'), "names joined for --clear");
ok(two.fields!.every((f) => f.value.length <= 1024), "fields within Discord's 1024 limit");

console.log(`\nathlete-list-alert: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
