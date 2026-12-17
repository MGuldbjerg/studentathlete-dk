/**
 * Who gets in where in /admin. The rule is default-deny: a page or route is the owner's
 * unless it is on the two lists below, so opening something to editors is a decision
 * made here and not a side effect.
 *
 * Run: npx tsx src/lib/_admin-roles-test.ts
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { mayChangeArticle, mayUseCountry } from "./admin-roles";
import type { AdminUser } from "./admin-auth";

let failed = 0;
function ok(label: string, cond: boolean): void {
  if (!cond) {
    failed++;
    console.error("FAIL:", label);
  }
}

const root = path.join(__dirname, "..", "app");
const files = (dir: string, name: string) =>
  (readdirSync(path.join(root, dir), { recursive: true }) as string[])
    .map((f) => f.replaceAll("\\", "/"))
    .filter((f) => f === name || f.endsWith(`/${name}`))
    .sort();
const read = (dir: string, f: string) => readFileSync(path.join(root, dir, f), "utf8").replaceAll("\r\n", "\n");

const EDITOR_PAGES = [
  "page.tsx",
  "[id]/page.tsx",
  "tjek/[id]/page.tsx",
  "rediger/[id]/page.tsx",
  "ny-artikel/page.tsx",
  "analytics/page.tsx",
];
const pages = files("admin", "page.tsx");
ok("found the admin pages", pages.length > 15);
for (const f of pages) {
  const guard = EDITOR_PAGES.includes(f) ? "requireEditor" : "requireOwner";
  // The first statement of the component: nothing may be read before the check.
  const first = new RegExp(
    String.raw`export default async function \w+\([\s\S]*?\) \{\n  (const user = )?await ${guard}\(\);`,
  );
  const src = read("admin", f);
  const head = src.slice(src.indexOf("export default async function")).split(/\n  (?:const|let) (?!user = )/)[0];
  ok(`admin/${f} starts with ${guard}()`, first.test(head));
}

const EDITOR_ROUTES = ["action/route.ts", "article/route.ts", "article/[id]/route.ts", "land/route.ts"];
const routes = files("api/admin", "route.ts");
ok("found the admin routes", routes.length > 15);
for (const f of routes) {
  const src = read("api/admin", f);
  const handlers = src.match(/export async function (GET|POST|PUT|PATCH|DELETE)\b/g)?.length ?? 0;
  const editor = EDITOR_ROUTES.includes(f);
  const pattern = editor
    ? /await getAdminUser\(req\.headers\);\n\s*if \(!user\)/g
    : /if \(!\(await isAdmin\(req\.headers\)\)\)/g;
  const checks = src.match(pattern)?.length ?? 0;
  ok(`api/admin/${f}: every handler checks (${checks}/${handlers})`, handlers > 0 && checks === handlers);
  if (editor) ok(`api/admin/${f}: an editor's site is checked`, /!may(ChangeArticle|UseCountry)\(user/.test(src));
  else ok(`api/admin/${f}: owner only`, !src.includes("getAdminUser"));
}

const owner: AdminUser = { email: "o", role: "owner", country: null };
const dk: AdminUser = { email: "e", role: "editor", country: "DK" };
const all: AdminUser = { email: "e", role: "editor", country: null };
const draft = (country: string | null) => ({ published: 0, country });
ok("owner: published", mayChangeArticle(owner, { published: 1, country: "UK" }));
ok("editor: own draft", mayChangeArticle(dk, draft("DK")));
ok("editor: a draft without a country is Danish", mayChangeArticle(dk, draft(null)));
ok("editor: not the other site's draft", !mayChangeArticle(dk, draft("UK")));
ok("editor: not a published article", !mayChangeArticle(dk, { published: 1, country: "DK" }));
ok("editor on all sites: still not published", !mayChangeArticle(all, { published: 1, country: "DK" }));
ok("editor on all sites: any draft", mayChangeArticle(all, draft("UK")));
ok("editor: not an unknown article", !mayChangeArticle(dk, null));
ok("editor: own site only", mayUseCountry(dk, "DK") && !mayUseCountry(dk, "UK") && mayUseCountry(all, "UK"));

if (failed) {
  console.error(`${failed} failed`);
  process.exit(1);
}
console.log("admin roles: all passed");
