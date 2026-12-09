# Plan: "Road to pro" guides + yearly draft-watch articles (PROPOSED, awaiting Mikkel's approval)

Mikkel, 2026-12-09: no current names in a primer; the explainer lives permanently, and a dated article
each year rounds up the players who could hear their names called on draft day.

Content is the frame: each guide answers a question readers already have ("how does the MLS draft
work?", "can a British college player be drafted into the NBA?") with sourced facts. Nothing on a
guide is written for a keyword the content doesn't support.

## 1. Four permanent guides, no current names

They are guide pages in the existing guide section (`src/lib/viden-content.ts` / `viden-content-en.ts`),
under a new category **"Vejen til pro" / "Road to pro"** (`GuideCategory` gets a fourth value).

| Site | URL | Covers |
|---|---|---|
| .dk | `/viden/vejen-til-pro-fodbold` | MLS SuperDraft, College Showcase, Generation adidas, undrafted signings, other routes (USL, Europe) |
| .co.uk | `/guides/road-to-pro-soccer` | The same, British framing |
| .co.uk | `/guides/road-to-pro-basketball` | NBA and WNBA drafts: lottery, eligibility, early entry, Europe |
| .co.uk | `/guides/road-to-pro-american-football` | NFL Draft, eligibility, undrafted free agency, International Player Pathway, kickers/punters |

- **Names:** only history (players already drafted, e.g. Umenyiora, Deng, Fagbenle), each verified and sourced. Current players never.
- **Title/H1:**
  - «Vejen til pro i fodbold: MLS-draften og de andre veje fra college»
  - «Road to pro in basketball: the NBA and WNBA drafts explained»
  - and so on for the other two guides
- **Meta:** factual, ≤155 characters.
- **No year** in the title or URL: the guides are evergreen.
- **Sources:** an official-source section (league rules pages) as in the other guides.
- **Ownership:** on .dk the existing guides are served from the `pages` table. The new Danish guide is published by a `pages` insert, which is public on save, so it's Mikkel's call when. The code version is the fallback. On .co.uk the guide goes live with a deploy.
- **Basketball on .dk:** none for now (one Danish NBA player ever). Revisit if a Dane appears on a draft board.

## 2. Yearly draft watch: one dated article per draft

- An ordinary article, e.g. «MLS SuperDraft 2027: de danskere, der kan blive valgt» / «NFL Draft 2027: the British players to watch».
- Published about three weeks before the draft. Names come from:
  - our own data: upperclassmen with honours
  - invite lists and big boards, each attributed
- After the draft: a results story ("X picked in round 2", or "no Dane picked; these signed as free agents").
- **Publishing:** .dk drafts follow the normal path (Claude corrects, Mikkel publishes). .co.uk ones go through Mikkel too: they're hand-built, not pipeline drafts.
- **Linking:** each guide links to the current year's watch article. That's one line in the guide's `related`, swapped each year in the same edit as the date check (point 5).

**2027 schedule**

| Draft | Draft date | Watch article published | Site |
|---|---|---|---|
| MLS SuperDraft | 21 Dec 2026 | by 14 Dec 2026 (College Showcase 15–18 Dec) | .dk + .co.uk |
| WNBA | 12 Apr 2027 | about 22 Mar | .co.uk |
| NFL | 29 Apr–1 May 2027 | about 8 Apr | .co.uk |
| NBA | late June (not announced) | about 3 weeks before | .co.uk |

## 3. Internal links

- **Sport pages:** each gets one line linking to its guide.
  - .dk fodbold is served from `pages` (id 23), so that line is a `pages` edit: Mikkel's call.
  - .co.uk sport pages are in `sport-content-en.ts`.
- **Guide index:** the new category shows on `/viden` and `/guides` automatically.
- **Season calendar:** the draft dates become events on the calendar (`src/lib/season-calendar.ts`), each linking to the guide.
- **Athlete profiles:** none. A profile line ("Invited to the MLS College Showcase") already links to its source.

## 4. What goes first

1. **Now (before 14 Dec):**
   - the .dk soccer guide and the .co.uk soccer guide
   - MLS draft watch 2027 for .dk (Oliver Møller-Jensen, Claes Nielsen, the Danish seniors)
   - MLS draft watch 2027 for .co.uk (Achermann-Stanfield, O'Connor, Mawer)
2. **January–February:** the .co.uk basketball and American football guides.
3. **March onwards:** the .co.uk watch articles as in the table.

## 5. Freshness

- Each guide shows «Opdateret» / «Updated» from its `updated` field.
- **Yearly check per draft, when the watch article is written:**
  - date and venue
  - rule changes (e.g. the NBA's new 2027–29 lottery; NFL early-entry deadline)
  - the guide's link to this year's watch article
- The season calendar's draft dates are refreshed in the July update it already has.

## 6. Follow-up in Search Console

6–8 weeks after each guide goes live, check its URL in Search Console (`./scripts/search-console.sh`):
impressions, clicks and position for queries like «mls draft», «hvordan fungerer mls draft»,
«british players nba draft» and «nfl draft eligibility». Report findings to Mikkel as proposals.
