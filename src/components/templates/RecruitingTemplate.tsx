import type { Article, ArticleListItem, Athlete } from "@/lib/types";
import { formatDate, articleStructuredData, getAthleteUrl } from "@/lib/seo";
import { Breadcrumb } from "@/components/ui/Breadcrumb";
import { ArticleBody } from "@/components/ui/ArticleBody";
import { ArticleEnd } from "@/components/ui/ArticleEnd";
import { ArticleAthleteCard } from "@/components/ui/ArticleAthleteCard";
import type { SeasonStatsRow } from "@/lib/db";
import { AdSlot } from "@/components/ui/AdSlot";
import { SourceBox } from "@/components/ui/SourceBox";
import { AiDisclaimer } from "@/components/ui/AiDisclaimer";
import { CorrectionNotice } from "@/components/ui/CorrectionNotice";
import { PhotoCredit } from "@/components/ui/PhotoCredit";
import { creditedSchoolName } from "@/lib/photo-credit";

import { sportLabel, t, articleTypeLabel } from "@/lib/i18n";
import { localizeHometown } from "@/lib/hometown";
import { countryProfile } from "@/lib/countries";
import { currentLanguage, currentSite } from "@/lib/site-server";
import { jsonLdHtml } from "@/lib/json-ld";
interface Props {
  article: Article;
  athlete?: Athlete | null;
  /** Every athlete the article covers, primary first — one fact box each. */
  athletes?: Athlete[];
  /** «Read next», filled to four by getReadNext. */
  readNext?: ArticleListItem[];
  /** The primary athlete's season row, for the athlete card. */
  seasonStats?: SeasonStatsRow | null;
}

export async function RecruitingTemplate({ article, athlete, athletes = [], readNext = [], seasonStats = null }: Props) {
  const lang = await currentLanguage();
  const site = await currentSite();
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{
        __html: jsonLdHtml(articleStructuredData(article, athlete, site))
      }} />

      <article>
        {/* ── Annonceringsbanner ─────────────────────────────────── */}
        <header className="w-full relative overflow-hidden"
          style={{ backgroundColor: "#00205B" }}>

          {/* Subtil tekstur-overlay */}
          <div className="absolute inset-0 opacity-[0.03]"
            style={{
              backgroundImage: "repeating-linear-gradient(45deg, #fff 0, #fff 1px, transparent 0, transparent 50%)",
              backgroundSize: "8px 8px"
            }} />

          <div className="h-[3px] w-full" style={{ backgroundColor: "#BF0A30" }} />

          <div className="relative max-w-5xl mx-auto px-6 md:px-8 py-12 md:py-16">
            {/* OFFICIELT badge */}
            <div className="flex items-center gap-3 mb-8">
              <div className="flex items-center gap-2 text-white border border-white/20 px-3 py-1.5">
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: "#BF0A30" }} />
                <span className="text-[10px] font-black tracking-[0.25em] uppercase">{t("tpl.official", lang)}</span>
              </div>
              <span className="text-white/30 text-[10px] tracking-[0.2em] uppercase">
                {t("tpl.recruiting", lang)} · {article.sport ? sportLabel(article.sport, lang) : t("tpl.student_athlete_tag", lang)}
              </span>
            </div>

            {/* Split-layout: atlet til venstre, tekst til højre */}
            <div className="flex flex-col md:flex-row gap-10 items-start md:items-center">
              {/* Atletfoto */}
              {athlete?.photo_url && (
                <div className="flex-shrink-0">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={athlete.photo_url} alt={athlete.name}
                    className="w-40 h-40 md:w-52 md:h-52 object-cover"
                    style={{ border: "3px solid #BF0A30" }} />
                  {/* Same credit line as the profile (the photo was shown uncredited here before). */}
                  <PhotoCredit
                    className="text-[10px] text-white/30 mt-1 max-w-40 md:max-w-52"
                    photographer={athlete.photo_photographer}
                    schoolName={athlete.photo_source_url || athlete.photo_photographer ? creditedSchoolName(athlete.university, athlete.school_common_name) : null}
                    schoolNames={{ official: athlete.university, credited: creditedSchoolName(athlete.university, athlete.school_common_name), own: athlete.school_photo_credit, ownPhotographer: athlete.school_photo_photographer }}
                    creditLine={athlete.photo_credit}
                    sourceUrl={athlete.photo_source_url}
                    lang={lang}
                  />
                </div>
              )}

              {/* Tekst */}
              <div className="flex-1">
                {athlete && (
                  <p className="text-white/50 text-xs tracking-[0.2em] uppercase mb-2 font-medium">
                    {localizeHometown(athlete.hometown, countryProfile(athlete.home_country ?? undefined)) || t("fact.home_country", lang)} · {sportLabel(athlete.sport, lang)}
                  </p>
                )}
                <h1 style={{ fontFamily: "var(--font-serif)" }}
                  className="text-4xl md:text-6xl font-black text-white leading-[1.05] tracking-tight mb-4">
                  {article.title}
                </h1>
                {article.summary && (
                  <p className="text-white/65 text-base md:text-lg leading-relaxed max-w-xl"
                    style={{ fontFamily: "var(--font-serif)", fontStyle: "italic" }}>
                    {article.summary}
                  </p>
                )}
              </div>
            </div>

            {/* Dato */}
            {article.published_at && (
              <p className="text-white/30 text-xs tracking-widest mt-10">
                <time dateTime={article.published_at}>{formatDate(article.published_at, lang)}</time>
                {article.author && <> · {t("tpl.byline", lang, { author: article.author })}</>}
              </p>
            )}
          </div>

          <div className="h-[3px] w-full" style={{ backgroundColor: "#BF0A30" }} />
        </header>

        {/* ── Indhold ────────────────────────────────────────────── */}
        <div className="max-w-2xl mx-auto px-5 md:px-0 pt-10">
          <Breadcrumb crumbs={[
            { label: t("crumb.home", lang), href: "/" },
            { label: t("tpl.recruiting", lang), href: "/?article_type=recruiting" },
            { label: article.title },
          ]} />

          <div className="h-px mb-10 mt-8" style={{ backgroundColor: "#E2E0DC" }} />
          <ArticleBody content={article.content} />
          <CorrectionNotice article={article} lang={lang} />
          <SourceBox sourceUrl={article.source_url} lang={lang} />
          {article.author_role !== "human" && <AiDisclaimer />}
          {athlete && <ArticleAthleteCard athlete={athlete} seasonStats={seasonStats} lang={lang} />}

          {/* Atletfaktaboks — one per athlete the article covers, primary included:
              the card above is navigation, this box holds hometown and division. */}
          {athletes.map((athlete) => (
            <aside key={athlete.id} className="mt-10 mb-10">
              {/* Rød venstre-linje */}
              <div className="flex">
                <div className="w-[3px] flex-shrink-0 mr-5"
                  style={{ backgroundColor: "#BF0A30" }} />
                <div className="flex-1">
                  <p className="text-[10px] font-black tracking-[0.2em] uppercase text-muted mb-4">
                    {t("tpl.about_athlete", lang)}
                  </p>
                  <dl className="grid grid-cols-2 gap-x-6 gap-y-4">
                    {[
                      { label: t("fact.name", lang), value: athlete.name },
                      { label: t("fact.sport", lang), value: sportLabel(athlete.sport, lang) },
                      { label: t("fact.position", lang), value: athlete.position },
                      { label: t("fact.hometown", lang), value: localizeHometown(athlete.hometown, countryProfile(athlete.home_country ?? undefined)) },
                      { label: t("fact.university", lang), value: athlete.university },
                      { label: t("fact.division", lang), value: athlete.division },
                    ].filter((r) => r.value).map((row) => (
                      <div key={row.label}>
                        <dt className="text-[10px] text-muted uppercase tracking-[0.12em]">{row.label}</dt>
                        <dd className="text-sm font-semibold text-ink mt-0.5">{row.value}</dd>
                      </div>
                    ))}
                  </dl>
                  <a href={getAthleteUrl(athlete.slug, lang)}
                    className="inline-block mt-5 text-xs font-bold tracking-[0.12em] uppercase hover:underline"
                    style={{ color: "#BF0A30" }}>
                    {t("tpl.full_profile", lang)}
                  </a>
                </div>
              </div>
            </aside>
          ))}

          <AdSlot slot="article-footer" className="my-6" />
          <ArticleEnd article={article} readNext={readNext} lang={lang} />
        </div>
      </article>
    </>
  );
}
