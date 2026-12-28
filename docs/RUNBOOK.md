# Runbook — procedures and traps that stay true

Durable how-tos and lessons. Not state (that is `projekt-status.md`) and not rules
(that is `CLAUDE.md`). Add an entry when something cost real time and will happen
again; delete it when the code makes it impossible.

## Access map — what we can reach, and with what

Check here before saying «we can't see X». Names only; values live where the table says
and are never written into the repo or chat. An access is real only once it has been
used (the «Verified» column). Inventory 2026-10-29: `~/.bashrc` exports, `gh secret list`,
`wrangler secret list`, `~/.config/gcloud/`. Update the table when a credential is added
or dies.

**Don't answer «can we?» from memory — try it.** Ops MCP `access_check` makes one harmless read per
service (Cloudflare token/D1/R2/zones, GA4 both properties, Search Console, `gh` scopes, Brevo, Worker
secret names) and says can / cannot / unknown. Run it before saying «we can't» or «we can», and after
any token change. It cannot test the Worker's own `GITHUB_TOKEN` (only the Worker knows the value) or
anything that needs a write; for those, say «unverified» rather than guessing.

| Service | Credential (where) | Reaches | Read-only way in | Verified |
|---|---|---|---|---|
| D1 + Workers | `CLOUDFLARE_API_TOKEN`, `_ACCOUNT_ID`, `_D1_DATABASE_ID` (`~/.bashrc` + repo secrets) | D1 read/write, Worker deploy, analytics (`wrangler d1 insights`, `platform-limits.ts`) | ops MCP `d1_query` / `d1_top_reads` | 2026-10-28 |
| Cloudflare R2 | same token | **not yet**: `access_check` 2026-10-29 → «token lacks permission». Needs «Workers R2 Storage: Edit» on the token, and R2 enabled on the account | `access_check` | 2026-10-29 (refused) |
| Cloudflare zones | same token | zones list works (2026-10-29); **not** zone bot settings (auth error 2026-10-27); cache purge by URL works (2026-11-02) | `access_check` | partly |
| GA4 (.dk 370967469, .co.uk 557937554) | service account, key `~/.config/gcloud/sa-searchconsole.json` (`GOOGLE_SEARCH_CONSOLE_KEY`) — Editor on both properties | Admin API (`scripts/ga4-admin.ts`) **and Data API** (reports) | `pipeline/report/social-retention.ts` | 2026-10-29 |
| Search Console | same service account | both sites' search data | `scripts/search-console.sh`, `pipeline/report/search-console.ts` | weekly via seo-friday |
| AdSense | OAuth as Mikkel (`~/.config/gcloud/adsense-client.json` + `adsense-token.json`) — the AdSense API refuses service accounts | reports | `scripts/adsense-report.ts` (`adsense-auth.ts` to renew) | — |
| GitHub | `gh` logged in (repo, workflow) on the PC; `GH_SECRETS_PAT` (repo secret, renews IG tokens) | PRs, runs, secrets/variables | ops MCP `ci_runs` / `ci_failure`, `status` | 2026-10-29 |
| Claude | `CLAUDE_CODE_OAUTH_TOKEN` + `_FALLBACK` (repo secrets); the PC's own CLI login | subscription calls in CI / locally | ops MCP `claude_usage`, `claude_quota` | 2026-10-28 |
| Free LLM chain | `GEMINI_API_KEY`, `MISTRAL_API_KEY`, `GROQ_API_KEY`, `NVIDIA_API_KEY` (bashrc + secrets), `OPENROUTER_API_KEY` (bashrc only) | drafting fallback, checks | `pipeline/checks/llm-health.ts` (llm-check.yml) | llm-check failing 4/8 |
| Bluesky | `BLUESKY_HANDLE`/`_APP_PASSWORD` (DK), `BLUESKY_UK_*` (repo secrets) | posting | — | social-post runs |
| Instagram / Facebook / Threads | `IG_*`, `IG_UK_*`, `FB_*`, `FB_UK_*`, `FB_APP_*`, `THREADS_UK_*` (repo secrets) | posting (FB disabled: Meta ad restriction) | `meta-check.yml` (token check) | daily |
| Discord | `DISCORD_WEBHOOK_URL` (alerts), `DISCORD_BOT_TOKEN`/`_APP_ID` (repo secrets) | alerts, bot commands | — | alerts fire |
| Worker secrets | `ADMIN_TOKEN`, `ANALYTICS_SALT`, `ANALYTICS_EXCLUDE_IPS`, `GITHUB_TOKEN` (`wrangler secret`) | /admin, analytics hashing, admin-triggered workflows | — | — |
| Worker MCP (Claude Desktop / claude.ai) | `MCP_TOKEN` (`wrangler secret`, set 2026-10-29; the value is only in Mikkel's password manager) | drafts and pages on the live site; writes need `confirm: true` | `SETUP-mcp-desktop.md` | 401 without token, 2026-10-29 |
| Brevo (email) | `BREVO_API_KEY` (`~/.bashrc` only, set 2026-10-29; v3 keys are unscoped — can do anything in the account) | transactional send for photo-permission mails; free plan, 300/day | `GET /v3/account` (read-only) | 2026-10-29 |

**Referenced but not set (2026-10-29)** — the step that uses it falls back or stays inert:
`THREADS_DK_*` (no DK Threads
profile), `X_*` (no X account), `ANTHROPIC_API_KEY` (API drafting not used — subscription
instead), `DISCORD_WEBHOOK_DK`/`_UK` (alerts fall back to `DISCORD_WEBHOOK_URL`).
`CLOUDFLARE_EMAIL_TOKEN` and `VERCEL_TOKEN` in `~/.bashrc` are not used by this repo.

## Procedures

### Give someone access to /admin (built 2026-12-17)
Two lists, both needed: (1) the Access policy on the admin app in Cloudflare Zero Trust (Mikkel,
by hand), (2) `/admin/brugere`, which writes `admin_users`. The only role is **editor**: read,
correct, approve and reject drafts on their own site, write articles, see the statistics. Published
articles and everything else stay the owner's. Never put an address in the code: the repo is public.
A new admin page or route is owner-only until it is put on the lists in `_admin-roles-test.ts`.
To see the editor's view locally, send the header `x-admin-as: editor:DK` to `next dev`.

### Fix an athlete's name (diacritics the roster dropped)
Rosters fold ø/æ/å (Thøgersen → Thogersen) and the scraper copies it. `npx tsx pipeline/fix/fix-athlete-name.ts <id> "<new name>"`
shows the plan; `--apply` writes: athlete (roster_name kept as match key, name_locked, old slug → 301 alias) and the
athlete's articles (title, summary, text) with a visible correction note. Article slugs stay (shared links, no alias
table). Then `CARD_STORE=r2 npx tsx pipeline/render/render-cards.ts --article N --force` and purge the media URLs — the
token can purge by URL (worked 2026-11-02). Posts already on social keep the old spelling. First use: #12036 Sofia Thøgersen.

**Prevention — the Nordic name check** (`name-check.yml`, nightly 00:30 UTC; table `name_checks`, migration 081).
Judges each new DK/NO/SE/FI/IS athlete once, the night after the roster scrape; Haiku proposes the spelling, a guard
accepts it only if it is the same name with Nordic letters restored. FLAGS ONLY: suspects go to Discord and
`npx tsx pipeline/checks/name-check.ts --report`, each with its fix command; `--dismiss <id>` when the printed
spelling is right. Off switch: repo variable `NAME_CHECK=off`. A plain-o-for-ø can't be found by a rule, hence the model.

### Fix a published card (three steps, in this order)
The card URL is versioned (`/og/cards/card-<id>-v9.webp`) and never changes, so
re-rendering alone does not reach readers.
1. `render-cards.ts --article N --force` (both formats, if an `ig-` card exists).
2. `bash scripts/deploy-live.sh` — the deploy copies `card_blobs` to static files;
   a deploy before step 1 ships the old card.
3. Purge the URLs in Cloudflare (by URL, with and without the query string) — the
   edge answered `HIT` with the old file after step 2.
Posts already on Bluesky/Facebook/Instagram keep the old image.

**Once cards are in R2** (`MEDIA_BASE_URL_CONFIG` set): step 1 runs with the
workflows' `CARD_STORE` (`CARD_STORE=r2` in the shell when run by hand), step 2 is
not needed, and step 3 purges `https://media.studentathlete.dk/cards/card-<id>-v9.webp`
(and `ig-<id>-v9.jpg`) instead.

### Cards in R2 (built 2026-10-29, branch `cards-r2`)
`pipeline/lib/card-store.ts` holds the design. Switches: repo variable `CARD_STORE`
(`d1` default | `both` | `r2`, read by render-cards in `render-cards.yml` and
`social-post.yml`) and the constant `MEDIA_BASE_URL_CONFIG` in `src/lib/og-static.ts`
(empty = today's `/og/cards/` URLs; a build-time constant, because client components
build the URL too). Order: bucket + domain → `CARD_STORE=both` → backfill
(`migrate-cards-to-r2.ts --dry-run`, then for real) → set the constant, push, deploy
→ `CARD_STORE=r2`. Setting the constant before the backfill breaks every card image.
In `r2` mode card_blobs keeps an EMPTY marker row per card: it is the social queue's
«card exists» gate (`cardReadyClause`) and render-cards' skip check.
**Card at publish (#91):** pages link the bucket only when the
card_blobs row exists (`card_ready`, `cardReadySql` in seo.ts), else `/api/og`, which
draws it (cached 5 min) and 302s to the bucket once the row is there.
`apply-draft-decisions.ts` renders the card before `published = 1`; /admin and MCP
publishes dispatch `render-cards.yml` with `article=<id>` (Worker secret `GITHUB_TOKEN`,
needs Actions write). A hand run of apply-draft-decisions needs `CARD_STORE` set like the
workflows — render-cards refuses `d1` while `MEDIA_BASE_URL_CONFIG` is set. Social posts wait
until the card row is at least 6 minutes old (`CARD_SETTLE_MINUTES`).
**Not done, a separate decision:** emptying the old rows. Keep the rows (markers) and
clear the bytes — `UPDATE card_blobs SET png_base64 = '' WHERE key LIKE 'card-%' OR key
LIKE 'ig-%'` — never `DELETE`, or the queue waits forever and render-cards re-renders
everything. Check afterwards whether D1's reported size actually drops.

### Find a school's staff email
The fetch tool returns empty shells on Sidearm athletics sites. Use
`curl -sL -A "Mozilla/5.0" https://<site>/staff-directory` and parse the raw HTML
(emails are built from JS `firstHalf`/`secondHalf` in the name's row). Harvard and
Yale keep emails out of the HTML. **Never infer an address from a pattern.**
Nuxt-era Sidearm pages hold staff in `__NUXT_DATA__` with `emailUsername` + `emailDomain`
(`email` is empty). WMT sites (Michigan, Arizona, Kentucky …) put plain text in the page; a
few link a separate media-relations page. Pick the head of athletic communications.

### Article photo upload
`npx tsx pipeline/photos/article-photo.ts --set <id> --image <url> --source <page> --school "X" [--photographer "Name"] [--dry]`
prints EXIF Artist/Copyright (name the photographer from it), compresses to ≤1200 px
mozjpeg q80, puts `photos/article-<id>.jpg` in R2 and sets the article's photo columns.
`--recompress [--dry]` re-encodes stored photos in place when it saves ≥10% (done 16/12:
60 photos, 21.2 MB → 7.8 MB). Never upload an article photo by hand.

### Photo-permission outreach run
`.github/workflows/photo-outreach.yml` sends 12 emails a batch, weekdays 14:13 and 18:13 UTC,
only while the repo variable `PHOTO_OUTREACH_SEND` is `1`; otherwise it counts the queue. The
log is public, so it prints counts only (`--public-log`); who and why is in `photo_events`.
- **Before switching it on:** stop the old WSL timer, so there is one sender:
  `systemctl --user disable --now outreach-step.timer`.
- **New contacts:** with the variable on, every imported contact is mailed. Import only
  contacts Mikkel has approved, and set the variable to `0` when the queue is empty.
- `--send` skips schools already asked, so a cut-short batch is safe to rerun.

### Diagnose a failed workflow
The Discord alert already names the failed step (`.github/actions/notify-failure` — every
workflow's `if: failure()` step uses it; add it the same way to new workflows). For the log,
use the ops MCP server (`SETUP-ops-mcp.md`): `ci_runs failed_only` → `ci_failure <id>`.
Claude-account failures («No Claude account answered») are the usage limit or a dead
token; the early switch in `pipeline/lib/claude-run.ts` moves runs to the fallback
account at 85 % (5 h) / 90 % (7 d).

### Restore the database from a backup
`weekly-backup.yml` stores `backup.sql.gz.gpg` (AES-256, passphrase in secret
`D1_BACKUP_PASSPHRASE`; Mikkel's copy: `~/studentathlete-private/backup-passphrase.txt`).
Download the artifact from the run page (or `gh run download <id>`), then:
`gpg --decrypt backup.sql.gz.gpg | gunzip > restore.sql`. Test it locally first
(`sqlite3 test.db < restore.sql`, compare row counts with live) before any
`wrangler d1 execute --file` against production — that is Mikkel's call, never automatic.
D1 Time Travel covers the last 30 days without a file.

## Traps

- **The repo is PUBLIC, and so are its Actions artifacts** (anyone signed in to GitHub can
  download them). Never upload data as an artifact unencrypted; the D1 backup was plain SQL
  until 2026-11-23. Contact lists live only in the gitignored `pipeline/photos/contacts/`.

- **A social channel name is a database value.** `social_posts.channel` drives pacing,
  queue depth, «last posted» and dedup. Renaming a channel loses its history and
  requeues the whole archive. So `bluesky` (the DANISH account), `bluesky_uk`,
  `facebook`, `instagram` keep their names; new accounts are `<platform>_<country>`.
- **Editing a `.sh` through `\\wsl.localhost` drops its +x bit** in git. Check
  `git ls-files -s <file>` (100755) before committing.
- **CI typechecks `pipeline/` with its own tsconfig:** run
  `npx tsc -p pipeline/tsconfig.json --noEmit` as well as the root one.
- **Scheduled workflows run from `main`, not from the deploy.** A pipeline change is
  live at the next scheduled run after merge — no deploy needed, no deploy stops it.
- **GitHub Actions clock skew:** `run.created_at` is stamped ~200 ms before
  `triggeredAt` reaches the client — compare with a buffer.
- **satori / ImageResponse on Workers:** no default font (text vanishes silently),
  `inset` shorthand is ignored, alpha-hex in gradients fails silently. Ship TTF fonts
  explicitly (static weights, not variable), use explicit top/left/right/bottom and
  rgba(); the Worker can't fetch its own zone — inline assets as data URIs.
- **Google News** as a source needs exact whole-word name matching + LLM verification
  + a domain blocklist + an obituary filter; without them it brings namesakes and scam
  redirects (removed April 2026 for that, back since June with the fixes).

## Closed tracks — don't spend time on them again

- **Static pre-rendering:** `siteFromHost()` reads the Host header per request and
  falls back to Danish; a pre-rendered page is built without a request → Danish
  content on the UK domain, silently. Needs one build per host.
- **Netlify:** the free plan is credit-based (~20 production deploys/month) and traffic
  STOPS when credits run out; `DB` is a D1 binding that only exists on Cloudflare.
- **Separate Cloudflare accounts per site:** no capacity gain — the CPU limit is per
  call, not per account, and there is one Worker.

- **Facial recognition — NEVER, in any form** (Mikkel, 2026-10-29: «Under no circumstances
  facial recognition — ever»). Not to match photos to athletes, not to sort, not as a
  «helper». It is biometric data (GDPR Art. 9) about named young people, and it is a no
  regardless of tooling or cost. Identity of a person in a photo comes from the school's
  own text (below), never from the face.

## Standing decisions worth knowing

- **Sourced table facts may publish straight to profiles** (Mikkel, 17 Sep 2026: «This
  is table data, not prose, and directly from official sources»). The no-auto-publish
  rule governs PROSE about named people.
- **Which athlete is in a photo** (Mikkel, 2026-10-29). Roster headshots come from the
  athlete's own roster page — the right person by construction. An ARTICLE photo may be
  used for our athlete only when the image's caption or alt text names the athlete by full
  name (first + last, diacritics folded); several players in the photo is fine. A caption's
  «Photo by …» names the photographer, not the motif. Photos that don't match go to a review
  queue (Mikkel accepts the delay, to fill articles with real photos rather than template
  graphics); the queue drops photos for articles too old to use. Surname-only matches never
  count. Image hunting runs ONLY for stories the assignment desk decided as an ARTICLE — not
  lines, folds, skips or holds: no fetching, queueing or review effort for a story that will
  never get a page.
