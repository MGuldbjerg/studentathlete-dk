# StudentAthlete — status

**Updated 2026-10-28.** This file holds what is true NOW and what is open — nothing else.
Done work lives in `git log` / the PRs; procedures and traps in `docs/RUNBOOK.md`; rules in
`CLAUDE.md`. **CI fails above 250 lines** (`ci.yml`): when it does, delete what is done
instead of raising the limit. The long history before this rewrite: `git show
2135676:projekt-status.md` (3,841 lines, narrative from June to 28 Oct 2026).

Start a session with the ops MCP server's `status` tool (`SETUP-ops-mcp.md`); before saying «we can't reach X» run its `access_check`. Work in
your own worktree (`bash scripts/worktree.sh <name>`), never in the shared checkout.

---

## 📅 NCAA season calendar — LIVE (#116); data in `src/lib/season-calendar.ts`, swap in 2027–28 each July; GSC check task 2027-01-14
## 🏁 Road to pro (2026-12-09) — soccer guides LIVE (#119), per `PLAN-seo-road-to-pro.md` (approved)
Both guides listed in their hubs and linked from the soccer/fodbold pages. The .dk guide is a `pages` row (slug vejen-til-pro-fodbold, category pro): edit it there, the code copy is only the fallback. MLS draft watch 2027 (2026-12-15): covers only Showcase invitees (Mikkel). DK article 1437 LIVE (Møller-Jensen, Landsperg; no athletes linked yet). UK article 1438 (Moloney, athlete linked) was a draft with a cloud-review `reject` (hand-written, no pipeline source): publish it from /admin or the 01:00 run deletes it. Photos: none cleared (schools only "asked"; Sidearm terms forbid reuse), so cards. Admin forms got a searchable athlete picker + "other athletes" → article_athletes (#120, deployed). Next: follow-up on 21 Dec draft results, UK basketball + American football guides Jan–Feb, draft dates in the season calendar.

## 🏅 Season-honours page (2026-11-09) — LIVE (UK soccer)

`/statistics/awards/football-2026` on .co.uk: every end-of-season honour (All-Conference/Region/American, X of the Year, All-Freshman) for UK players, grouped women/men → division → conference → surname. No ranking. Source link per honour. Built daily by `build-stats.ts` into stats_cache `season_honours:<sport>`; switched on per site by `seasonHonourSports` in the country profile (UK `["soccer"]`, DK `[]`).
- The honours scraper now stores the release's own label in `athlete_events.summary` (`FoundHonour.detail`), reads "F – Name" position lists, and prefixes the conference when a label is exactly a bucket name ("Sun Belt Player of the Year"; `conferenceShort` in conference-sites.ts).
- Display: `src/lib/honour-label.ts`. English gets the label tidied (capitals → title case, sport phrase dropped). Other languages get the translated bucket. Article sentences give the honour they name (`labelFromSentence`), else a deliberately general label.
- Backfill since 2026-08-20 run: +266 honours, ~670 rows reworded. Snapshot of the pre-backfill bucket-only ids: /tmp/claude-1000/sa/honours-snapshot.json (local, temporary).
- First publish: 109 honours, 92 players, 33 conferences; 14 rows still general (bucket only).
- Open: title says "US college football" (UK sport word). Proposed "US college soccer" for this title only; not decided. Mid-December dated roundup article (option A) from the same data. Possibly a weekly social post pointing to the page.

## 🏆 Award fast lane (2026-11-06) — LIVE

- `award-fast-lane.yml` runs after every discovery run (every 2 h). A check that makes no model calls
  (`pipeline/fix/award-fast-lane.ts`, `isSeasonAward()` in `award-section.ts`) finds fresh UK
  season-award stories; drafting, the Opus editor (`--stories`) and the publish (`--site-gap`: 17–23 min
  from the site's last publish) run only for those. At most 5 per run. Off switch: repo var `AWARD_FAST_LANE=off`.
- Why: drafting makes at most 10 drafts per run and GitHub starts the "07:30/19:30" runs ~8 h late
  (~15:35/00:30 UTC). 69 stories were ready to draft; six UK award stories were waiting on 6/11.
- Open: 2,060 stories without a fact sheet (~20 built per run) — that backlog slows all non-award stories.

## 🧩 UK profiles approved on the template level (2026-11-04) — LIVE

Mikkel: «I want the UK profiles to be approved on a template level.» (Audit of 2,908 texts: fixed.)
- `apply-template-profiles.ts` publishes the template where no person wrote the text; switch
  `profileTemplateApproved` (UK on, DK off). Holds: hometown not UK, school changed without a
  transfer. Runs in profile-drafts.yml (Sun) + quality-sweep.yml (Mon), before queue-stale.
- `athletes.profile_by_template` (migration 084 applied; backfill-084 marked 2,675): 1 = the
  template's text; admin approval sets 0; NULL = unknown, treated as a person's.
- First run 2026-11-04 (deploy 21db8ffd): 342 published (151 new, 191 corrected), 2 held
  (16229 Grimsby ON, 1470 Lake Wales Fla. — decide whether they belong on the UK site).
- **Still in /admin/profiler: ~80 UK drafts** whose live text is a person's or of unknown origin —
  incl. 6 school changes without a recorded transfer (Cody Read Fairfield→Winthrop, Georgia Bell
  Colorado→SMU, …), renames (Ben→Benjamin), and hand-edits. Approving one there sets 0.
- A change to `profile-baseline-en.ts` now publishes on the next Sunday/Monday run: dry-run
  `apply-template-profiles.ts` and read the output before pushing.
- Not fixed: athlete 1697 «Lake Wales» (no state) is probably Floridian; 2 athletes have sport key `polo`.

## 📈 Growth plan (Mikkel, 2026-11-03)

Baseline: ~20 real visitors/day per site (events after the bot filter); search clicks 90 d UK
785, DK 420, almost all athlete-name searches; ~1,670 automated social posts → ~100 followers
in total (IG DK 62, Bsky UK 17, IG UK 15, Threads 0). Audiences: fans of each sport's British/
Danish pipeline (athletics, field hockey, basketball …); for soccer the academy→college pathway.
**Decided, in order:**
1. **Share buttons** on articles and profiles (WhatsApp, Facebook, copy, native share), tagged
   `?source=share_*`, click kind `share` — **live 2026-11-03 (#101)**.
2. **Per-sport email digest** via Brevo: subscriber picks sports, gets only those sections,
   double opt-in. **Built, switched OFF** (`emailDigest` on the country profile; table
   `digest_subscribers`, migration 083; `/api/digest/*`; `pipeline/digest/send-digest.ts`;
   `email-digest.yml` Mondays 07:10 UTC = dry run unless repo variable `DIGEST_SEND=1`).
   **Launch checklist (Mikkel):** (a) .co.uk DNS for Brevo — 2 DKIM CNAMEs, brevo-code TXT,
   `include:spf.brevo.com` in SPF, replace the dead `_dmarc` CNAME (dmarc.simply.com) with
   Brevo's `p=none` TXT; domain registered in Brevo 2026-11-03, not yet authenticated.
   (b) own Brevo key → `wrangler secret put BREVO_API_KEY_WEB` (sign-up mails) and repo secret
   `BREVO_API_KEY` (weekly send). (c) ✅ privacy pages DK+UK published 2026-11-03 (Mikkel's call, ahead of
   launch): digest section, Brevo as processor, retention 7 d unconfirmed / 30 d after
   unsubscribe. Migration 083 applied live 2026-11-03. Then `emailDigest: true` per site +
   deploy. (d) `DIGEST_SEND=1` after a preview.
   Brevo free plan: 300 mails/day, shared with Fantasy Challenge/GFC; the script caps at 250.
3. **Local news after big honours** (All-Conference, titles, records, Team of the Year — not a
   single goal): link the athlete page or article. A map of local outlets only once enough
   athletes have answered. Photos: papers take them from the school, never from us.
4. **Athlete contact on an honour — either/or:** a background form for a better profile, OR a
   one-line DM («Congrats — if you'd like, a written or voice reaction for the article»).
5. **Experiments:** tag youth clubs and the US school on posts. Social posting is NOT paused
   (there is an audience). No mention bot (resources).
Every experiment: own `?source=` tag, ≥ 4 weeks, one metric fixed in advance.

## 📡 School feeds (2026-11-02)

- Extra per-school sport feeds: table `school_feeds` (migration 082), read by `check-sources.ts`
  (Illinois has 5). Open: no general detector for curated main feeds that hide whole sports.
- 33 schools moved from the college's news feed to the athletics `/rss` (`logs/feed-fix-2026-11-02.tsv`).
  Open: 42 feeds still dead (21 HTTP 403); repair-feeds' swaps for Marymount, Alice Lloyd, Brescia NOT applied.

## 📸 Article photos (2026-11-05) — LIVE, first one by hand (upload: RUNBOOK «Article photo upload»)

- Migration 085: `articles.photo_url/photo_photographer/photo_school/photo_source_url`. The article
  hero shows the photo + «Photo: {photographer} · {School} Athletics · Source» when the school's
  `photo_permission` allows it (read at render time, `src/lib/article-photo.ts`), else the card.
  Card stays og:image + list thumbnail. Photos live in R2 `studentathlete-media/photos/`.
- Set by hand (no pipeline yet), 2026-11-25 backfill: 21 of 29 permitted articles. Rule: caption/alt/graphic
  names the athlete, or roster jersey # visible, or team/group photo. Photographer: name it when the page or the original file's EXIF Artist/Copyright gives one (Mikkel 8/12), unless the school asked for school-only credit. Card kept (unverified): 190 226 294 342 354 801 1102 1150. AUM 1/12: 468 580 599 683 727; common_name → 'AUM' for «AUM Athletics». 8/12: SRU 1007 1142 1242, Lake Erie 1345 (Pace/GC/Seton Hill have no articles yet). Regis 1141 (team photo). UAA 9/12: Ben Peck 410 617 1153 1267. 9/12: MSSU 296; Mary 110 627 1040. 10/12 after deploy of 81b1307 (school's own credit line `schools.photo_headshot_credit` now credits article photos + social, and is never shortened): Millersville 406 838 1344 1397, NMU 274 447 531 655 1347. Card kept: Millersville 623 (photo is #9 Drew Jones), MSSU 600 (photo is Abbi Rosencutter), Mary 716 (senior-day photo with family members). LCU 492 kept card: source photo shows a different player. 16/12: Santa Clara 343 787, Iona 482 750 966 (team photo, Rich Schultz per EXIF) 1213, Radford 1013 (Matthew Maldonado, from Sidearm `creditText`). Card kept: SCU 717 (photo is Adam FaragCao), Iona 749 (photo is Alex Schulz), USF 1325 (photo is Hilman). Minnesota and BGSU have no articles yet.
- Open: discovery reaches a school only every ~1–2 days (200 of ~800 per run, runs 5–10 h apart
  despite the 2 h cron). FSC's All-SSC release (Ollie Stephens Freshman of the Year) waited until
  run by hand: `check-sources.ts --school 1435`; `build-factsheet.ts --story N` now exists too.

## 🤖 Bot traffic + desk source cut (2026-10-30)

- **Audit 2026-10-29** (`logs/ga4-bot-check.ts`): GA4 UK ~85% of sessions from data centres,
  mostly Meta's link checkers («Organic Social»); DK ~40%. **Social page views were mostly Meta.**
  Trustworthy: Search Console clicks ≈ our Google referrals; GA4 sees ~half (consent).
- **#95 live:** `/api/track` drops data-centre ASNs (`isDatacenterAsn`, `src/lib/analytics.ts`).
  Events before 30/10 are unfiltered — compare social numbers only from 31/10.

## What runs (live)

**Story flow.** `discover-daily` every 2 h at :17 reads school feeds; each NEW feed item is
opened once (`feed_items_seen`) and matched on the school's own tags + full names in the body
(#53). Collecting countries' stories are stored as links only, capped 60/run (#54).
→ **Assignment desk** (`assignment-desk.yml`, every 4 h at :05, DESK_MODE=live since 27/10 #68)
decides each story: article (type, priority, angle) / line (profile timeline) / fold / skip /
hold. Rules in `pipeline/editor/brief.md` (Mikkel's answers to 24 hypotheticals at its bottom;
`applyRules` enforces length + freshness in code). Off switches: DESK_MODE=shadow, DESK_GATE=off.
→ **Drafting** (`generate-manual.yml`, 07:30/13:30/19:30 UTC) drafts ONLY live-desk articles
(DESK_GATE=1), Claude Haiku on the subscription (`LLM_CLAUDE_CLI=1`), cap `CLAUDE_DAILY_CAP`=150.
→ **Review**: `review-drafts.yml` every 3 h at :40 gives verdicts (skips when the queue is
empty). The PC runs the agreed nightly correction (CLAUDE.md «standing exception»): Windows
task `StudentAthlete-kladderettelse` (`--fix`: rewrite against source / reject) + crontab
7,10,13,16,19 that catches up a missed night. Reviews are per content hash, so the PC and
the cloud never review the same text twice.
→ **Opus editor (UK)** (`auto-editor-uk.yml`, midnight + midday windows) publishes / rejects /
holds finished UK drafts, max 12 per run, spaced 17–23 min. Runs **Sonnet, effort medium**
since #73. DK drafts are published by Mikkel (or on his instruction).

**Claude accounts.** `.github/actions/claude-account`: main = mgj@groenagergaard.dk (also WSL `claude`),
`_FALLBACK` = mgj@grd.dk since 23/11 (before: same account twice). Verify: `claude-accounts-check.yml`. In
`pipeline/lib/claude-run.ts` (desk + editor) a Haiku probe reads utilisation before the first
call and every 6 calls; at 85 % (5 h) / 90 % (7 d) the run moves to the fallback, which always
runs Sonnet/medium. Usage per job: `claude_calls` + `llm_usage` (`claude_usage` MCP tool).
Drafting is ~60–70 % of all Claude calls (33–108/day). review-drafts is not logged.

**UK content floor** (`PLAN-content-floor-uk.md`, steps 1–6 done #39–#48). Profiles carry team
context, earlier seasons, standing, bio facts, honours prose. `profile-prose.ts` is shared by the
page and `index-words.ts` (daily in stats-daily); under 200 words (UK) → noindex,follow + out of
sitemap, back automatically when the page grows. 26/10: 1,064 indexable pages, 14 under 200
(/statistics ×7, /guides ×4, /athletes, /articles, /editorial-standards).

**Stats.** `stats-daily` fills `athlete_season_stats` (football + field hockey; tennis OFF —
wrong-season pages) for site AND collecting countries, plus history, milestones, leaderboard
(`stats_cache`), awards. Weekly leaderboard page Mondays from 3 Nov. `award-roundup.yml` posts
on the 1st (first: 1 Nov). Earlier seasons (`backfill-career.ts`) and bio facts
(`bio-facts.ts --write`) are NOT scheduled — rerun by hand for new stats profiles.

**Markets.** Sites: DK (.dk), UK (.co.uk). Collecting (no site, athletes + stats gathered):
the 13 countries in `src/lib/countries/collecting.ts`.

**Social.** `social-post.yml` hourly (Bluesky DK `bluesky`, UK `bluesky_uk`; Instagram; reels
gated by `REELS_ENABLED_UK`). UK Facebook (345 posts) and UK Threads (291) post since early Oct;
DK has neither. Human clicks 30 d to 5 Nov: ZERO. From 9 Nov FB UK posts the best half, Threads the best quarter, by the editor's `social_score` 1-10 (migration 086, `selectTopShare`; unscored = 5).

**Platform.** Workers Paid. D1 is far under its limits; **Worker CPU is the cost** (30M CPU-ms/month
included, overage $0.02/M). A Next render costs 300–600 ms CPU. #106 (live 5/11): `workers/entry.ts`
answers probes (`isProbe`) with a plain 404 and the beacon itself (`track-ingest.ts`); 404s cached
1 h; articles 1 h edge TTL (an article correction can take up to an hour to show).
**Result 6–8 Nov: 1.32–1.52M CPU-ms/day (was ~1.6M) — calls fell ~15 %, ms per call did not.
Still ~45M/month. The edge cache is per data centre, so most renders still miss.**

**Tooling.** Ops MCP server (`mcp/`, #74): `status` overview, CI runs/failures, Claude usage +
quota, guarded D1 reads, D1 top queries. Every workflow's failure alert goes through
`.github/actions/notify-failure` and names the failed step. CI runs every `_*-test.ts`. The Worker MCP (`/api/mcp`, `SETUP-mcp-desktop.md`) is Claude Desktop's
editing connector — a different thing.

---

## Waiting on Mikkel

**`/admin/sager`** (#117, migration 090) lists open queues, unanswered photo asks and a hand-kept list.
1. **Photo-permission outreach** — built (`pipeline/photos/`, ledger migration 068). **Tally 28/12: 53 yes (41 granted, 10 conditional, 1 athlete_list, 1 photographer_list) of 402 asked; 1 only on request (Westmont, also `athlete_list`); 0 declined; 124 of 526 with a contact still queued (run below).**
   **Run 16/12 for the last 207: the WSL timer stopped 17/12 after 83; the last 124 (all D1) wait for `photo-outreach.yml`, OFF until Mikkel sets `PHOTO_OUTREACH_SEND=1` and disables the WSL timer (RUNBOOK «Photo-permission outreach run»).** Sent: South Atlantic 7 (2/11), CAA 13 (4/11), GLVC 13 (9/11), Sunshine State 10 (18/11); 23–24/11 GMAC 11, MEC 10, CC 11, GSC 12 ; 7–8/12 NE-10 8, Peach Belt 9, PSAC 13 (all 30 sent) — batches 6 h apart (local script
   ~/studentathlete-private/outreach-<date>.sh, flock = one copy; logs beside it). Next by D2 ranking: Rocky Mountain AC, Lone Star; ledger in `photo_events`,
   `--status` shows it. Record each reply with `--respond`; no automatic follow-ups. Watch
   info@studentathlete.dk for bounces. Next conference needs Mikkel's contact approval; he wants
   LOWER divisions first (D2 and below before D1). Re-rank the next ones with the D2 query (asked schools drop
   out). Contact CSVs are LOCAL only (gitignored; public repo). Bad `common_name` → `EMAIL_SCHOOL_NAMES` in request-permission.ts.
   Run via `bash -ic` (BREVO_API_KEY lives in ~/.bashrc).
   **Credits live since 29/10 (#86, migration 080 + backfill: 2,905 photos got a source
   link):** «Foto/Photo: {School} Athletics · Kilde/Source» on profiles, «Fotos/Photos: …» under
   school rosters; schools with `declined`/`do_not_contact` show no photo anywhere (read-time
   gate, `src/lib/photo-permission.ts`); «Fjern foto» in admin removes at once. Grants so far:
   Newberry, Hofstra, Barry 18/11 (+ Fresno 2023). Pace 7/12 (only photos Pace OWNS), Georgia College 7/12, Seton Hill 8/12, Slippery Rock 8/12 (editorial, no selling photos/likeness; ads CONFIRMED OK by Jon Holtz 8/12: fine as long as we don't directly sell the images). Regis + Lubbock Christian 8/12 (no conditions). UTPB 8/12 (credit «UTPB Athletics» → common_name 'UTPB'; also offered their Flickr albums; no articles yet). Colorado School of Mines 8/12 (editorial, NON-COMMERCIAL: ads not yet cleared like SRU; no articles yet). Alaska Anchorage 9/12, Northwest Missouri State 9/12 (no conditions). 9/12: Missouri Southern State (no conditions); Millersville (credit «Millersville University Athletic Communications»); Northern Michigan (credit «Northern Michigan University Athletics»; offers photos on request); Minot State (credit photographer Sean Arbaut + «Minot State Athletics»; email said website only, Mikkel 9/12: social OK too); University of Mary (proper credit; may revoke if images are sold/profited from or used to denigrate). AUM 1/12 (any website photo + public SmugMug gallery; credit «AUM Athletics», galleries named Charles/Joseph → that photographer). Barry's condition: headshots credit «Michelle Murch · Barry Athletic Communications» (set by hand on the 2 live ones). Per-school headshot credit built (migration 089 `schools.photo_headshot_credit/_photographer`, read by suggest-photos.ts; set + backfill with `request-permission.ts --headshot-credit "School" --credit "Line" --photographer "Name" [--dry]`). 16/12: Santa Clara (credit «Santa Clara Athletics» = default); Minnesota (Brad Rempel, head of photography; no conditions); USF `conditional` (credit «{photographer} - USF Athletics», default photographer Christina Leung: all 11 headshots checked on usfdons.com, all hers; Keira Shaw moved to the track roster, id 6705); Bowling Green `conditional` (credit the photographer or «BGSU Athletics»: «{photographer} · BGSU Athletics»; Mads Christensen's headshot is © Glass City Photography LLC → credited «Glass City Photography · BGSU Athletics», Mikkel's call); Iona `conditional` («{photographer} - IonaGaels.com», their own caption style); Radford `conditional` («{photographer} · Radford University Athletics», not the short name). Harding `conditional` (Scott Goode: «{photographer} · Harding Sports Information»; Mikkel: overall yes; 2 headshots, no photographer named, no articles yet). Holy Family `granted` (Zach Durham, no conditions; 1 live-site athlete, Ned Lewis UK, no articles yet). Hawai'i Pacific `conditional` (Baylei Furman: «{photographer} · Hawaii Pacific University Athletics», her spelling; ONLY hpusharks.com + @HPUSharks Instagram, NOT other HPU university photos; Instagram also OK as a source; 3 live headshots credited, no articles yet). 17/12: Maine `granted` (Katie Peverada: «Maine Athletics» = default; 4 UK field-hockey headshots, no photographer named; article 109 Eloise Penty backfilled). Providence `granted` (Liam Tormey: «Providence Athletics» = default; 7 headshots (5 UK, 2 DK), no photographer named, no articles yet). St. John's `granted` (Maggie Pruitt: «{photographer} · St. John's Athletics»; Daisy Burt + Nia-Ruby Forbes-Agyepong by Vincent Dusovic; 5 Quinn Ellis articles backfilled, 1196 with the Colgate action shot). NJIT `granted` (Matt Kipp: «NJIT Athletics»; offers photos not on the website; 3 Lasse Bjørn Jensen articles backfilled with recap photos). Iowa State `granted` (website photos, «{photographer} · Iowa State Athletics»; page credit «LUKE LU @KL6PHOTO» → «Luke Lu» on 4 headshots; article 597 Millie Day). UMBC `granted` (David Gansell, no conditions; 1 headshot, no articles). Richmond `granted` (Jason Vida: «Richmond Athletics»; page credit «Spiders Athletics» = the school, kept plain; 2 Elen Nicholls articles backfilled). Roberts Wesleyan: NOT a yes, logged `note` (Kelly: photos on request only). CSU Bakersfield: NOT a yes, `note` (Isaac Comelli: in-house photographers OK, freelancers not; Mikkel asked for the in-house list → then `photographer-list`; 4 athletes, no headshot page names a photographer). Concordia University Irvine `conditional` (Ben Rosehart: website + IG; «CUI Athletics/{photographer}» (they write «Courtesy:», we show «Photo:»); branding: no hyphen, short «Concordia»/«CUI», never «Concordia Irvine», Golden Eagles; renamed 17/12 (Mikkel OK) to «Concordia University Irvine», common_name «CUI», slug unchanged; also fixed profile summaries, timeline events, stats lines, credits; 3 headshots, no articles). Wichita State `granted` (Steph Wright: «Wichita State Athletics» = default; 3 UK headshots, no articles). Northern Kentucky `conditional` (Joseph Yelenick: «{photographer} · Northern Kentucky University Athletics», full name; 1 headshot Luca Hughes UK, no articles). 28/12, both `conditional`, NON-COMMERCIAL, display ads not cleared yet (Mikkel to ask), default credit already right: UC Santa Barbara (Matt McClenathen: roster headshots ONLY, action photos cleared image by image, no ads/sponsorship/endorsement; 4 photos, CHECK Ekua Youri + Isabella Wong, may be action shots); Hawaiʻi (Derek Inouchi: editorial use; 9 headshots). **Credit rules since 16/12 (#121–#124, deployed):** `photo_headshot_credit` may hold `{photographer}` — filled with the photo's own photographer, else `photo_headshot_photographer`, else dropped with its separator. suggest-photos reads the photographer Sidearm's page gives for that exact image (`creditName`/`creditText` in `__NUXT_DATA__`; old non-Nuxt Sidearm pages are not read). A copyright notice there is credited to the holder it names (school's spelling, logged «tjek stavningen»); wire agencies (Getty, USA TODAY/Imagn, AP, Reuters) are held back. Mikkel's rule: a photographer the page names always wins over a school's default. Commit is LOCAL until migration 089 is live — suggest-photos runs in 3 workflows and would fail on the missing column, action shots the named photographer. From 5/11 the email asks for WEBSITE photos (articles + roster
   profiles; article first) incl. our social posts of what we publish (posts carry the credit, d5cf9b5).
   Newberry/Hofstra said yes to the old article-only, site-only wording: ARTICLE PHOTOS, SITE ONLY
   until Mikkel's follow-up (later) confirms profiles + social; then record it with `--respond`.
   **D1 contacts complete 16/12:** of 343 D1 schools with athletes, 164 asked + 170 have a contact ready (40 found 16/12 from staff directories, local `contacts/d1-missing-2026-12-16.csv`, head of athletic communications picked). Not yet sent: Mikkel decides when (his rule: lower divisions first). Duplicate rows MERGED 16/12 (#126, `pipeline/fix/merge-schools.ts <dup>:<keep>`): 10 pairs (Albany, St. Bonaventure, Indiana, Ohio State, UC Davis, Illinois, UNC, Vermont, Texas, Penn State #916→#4); old slugs in `school_aliases` (migration 092) → 301 on /skoler/ + /schools/. Athletes moved directly (a re-scrape would log a public «transfer»).
   **WVU emailed by hand 26/11** (Adam Grossmann: photo credits + contacting Toby Mawer) → `asked`; never re-email at Big 12.
   Conditional states (#107, migration 087, enforced at read time): McKendree `athlete_list` (27
   named; a NEW UK/DK athlete there has no photo until Mikkel emails McKendree's SID and runs `--clear`;
   `--status` lists them; since 10/12 photos-daily sends ONE Discord alert per new athlete with the `--clear` command — `athlete-list-alert.ts`, migration 091). Westmont `athlete_list` 28/12, NOBODY approved (Ron Smith: no general permission, asks per athlete considered; 1 UK athlete, Jonathan Snyman, tennis; no photos in use). Rockhurst `photographer_list` (Callie Knott + unnamed roster headshots).
2. **Influxer merch links** — 104 verified stores live on profiles (#70); ~17 probable
   (transfers) + ~80 namesakes need his choice. `merch-clicks.ts` for the pitch.
3. **Fanatics** — declined 28/10 (generic reasons). Appeal to partners@fanatics.com with traffic
   numbers, or drop. Impact's recommender returned no UK/DK programs.
4. **LIA section D** (`UDKAST-LIA-interesseafvejning.md`) — legal basis for the 13 collecting
   countries incl. a 12-month deletion limit. Collecting already runs.
5. **AdSense .co.uk** — REJECTED a 3rd time 26/11 (low value content). PARKED (Mikkel). Not word counts:
   .co.uk already has 13 guides + sport pages. Mikkel's read: .dk was approved while hand-curated, with
   his YouTube athlete interviews embedded — original material; .co.uk is ~690 retold press releases.
   Check with `scripts/adsense-report.ts`. Already done: ad script only on indexable pages
   (`AdsenseScript.tsx`, the crawler ignores noindex), 200-word floor, crawl 16/11 clean (2,026/2,027
   pages 200, median 333 words). Don't redo those; reapply only with new original material.
6. **DK Facebook/Threads** — not set up (UK runs). No human clicks from UK FB/Threads yet.

## Schedule decisions 28/10 (PR #76)

- Drafting twice a day, 07:30 + 19:30 UTC. Saves a probe and a runner, not Claude calls —
  the lever for those is `CLAUDE_DAILY_CAP` (150).
- Catalogue (`international_athletes`, /admin/katalog) weekly, Saturday 21:00 UTC.
- weekly-scrape keeps its nightly 22:00 run so the 13 collecting countries get a full
  rotation. Go weekly when `SELECT home_country, COUNT(*) FROM athletes GROUP BY 1` stops growing.

## Next (Claude)

- **Health:** `daily-js-scrape` hit its 30-min timeout in 7 of 8 runs; `llm-check` failed 4 of 8.
- **Blyth transfer** (CBU → Nova Southeastern): scrapers don't move a transfer whose slug exists.
- **Enrich the 56 old short articles** (`enrich.ts`) so they can return to the index (optional).
- **Leaderboard follow-ups (agreed):** season update from ~29 Oct, monthly award tally, honours
  roundup on IG with athletes tagged, end-of-season honours list, «weekly check-in» candidates.
- **DFM Mimir** naturalness test on Mikkel's 59 edited Danish articles — proposed, not started.

## Check soon

- Collecting countries arrive: `SELECT home_country, COUNT(*) FROM athletes GROUP BY 1`.
- Discovery every 2 h (was 6): story volume, DK draft queue, D1 reads.
- **Worker CPU still over (see Platform):** find what renders most — `wrangler tail --format json`
  carries `cpuTime` per request.
- **Social retention after #80 — check from ~5 Nov, ideally 12 Nov.** Live since
  **2026-10-29 07:42 UTC** (deploy 271865f0, commit 1770fe8): read next that never runs dry
  (athlete → sport → school → country), athlete card, clickable tags, band for `?source=`/`?kilde=`
  visitors. Before: «related» was empty under 47 % UK / 36 % DK of articles. Run
  `npx tsx pipeline/report/social-retention.ts` (GA4 Data API, read-only; equal windows around
  29 Oct). Baseline 15–28 Oct, social sessions: UK 1,156 (2× the fortnight before), 29 % engaged,
  1.01 views/session, 2 s engaged time; DK 14. ⚠️ That baseline is mostly META BOTS: our own
  events show ~620 "Facebook" views 22–30 Oct from US/SE/IE (Meta data centres), zero UK, zero
  clicks; they stopped when #95 dropped Meta's ASNs (30 Oct). Compare human traffic only.

## Standing decisions

- .dk promises a person reads every article; the no-auto-publish rule governs PROSE about named
  people. Machine publishers that are approved: the Opus editor (UK drafts), desk lines, sourced
  table facts (honours, stats, leaderboards), rule-based profile refreshes that only ADD facts.
- Publishing by hand is spaced 17–23 min per site.
- Collecting countries' stories are links only until a site exists.
