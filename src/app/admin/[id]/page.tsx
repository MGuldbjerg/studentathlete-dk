import { notFound } from "next/navigation";
import Link from "next/link";
import { getArticleById } from "@/lib/admin";
import { ARTICLE_TYPE_LABELS, getSportColor } from "@/lib/types";
import { ArticleBody } from "@/components/ui/ArticleBody";
import { AdminActions } from "./AdminActions";
import { AdminArticleImage } from "@/components/admin/AdminArticleImage";
import { timelineLine } from "@/lib/timeline-entry";

import { ADMIN_LANG, sportLabel } from "@/lib/i18n";
import { requireEditor } from "@/lib/admin-guard";
import { mayChangeArticle, mayUseCountry } from "@/lib/admin-roles";
import { getArticleGate } from "@/lib/admin-users";
export default async function AdminArticlePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requireEditor();
  const { id: idStr } = await params;

  const id = parseInt(idStr, 10);
  if (isNaN(id)) notFound();

  const [article, gate] = await Promise.all([getArticleById(id), getArticleGate(id)]);
  if (!article || !gate || !mayUseCountry(user, gate.country)) notFound();
  const mayChange = mayChangeArticle(user, gate);

  return (
    <main className="min-h-screen bg-surface pb-28">
      <div className="max-w-2xl mx-auto px-4 py-8">
        {/* Metadata */}
        <div className="flex flex-wrap items-center gap-2 mb-4">
          {article.sport && (
            <span
              className="text-[11px] font-semibold uppercase tracking-wider text-white px-2 py-0.5 rounded"
              style={{ backgroundColor: getSportColor(article.sport) }}
            >
              {sportLabel(article.sport, ADMIN_LANG)}
            </span>
          )}
          <span className="text-xs text-muted">
            {ARTICLE_TYPE_LABELS[article.article_type] ?? article.article_type}
          </span>
          {article.athlete_name && (
            <>
              <span className="text-muted">·</span>
              <span className="text-xs text-muted">{article.athlete_name}</span>
            </>
          )}
        </div>

        <h1
          className="text-3xl font-bold text-ink leading-tight mb-2"
          style={{ fontFamily: "var(--font-serif)" }}
        >
          {article.title}
        </h1>

        {article.summary && (
          <p className="text-muted text-base mb-6">{article.summary}</p>
        )}

        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted mb-4 border-b border-border pb-4">
          <span>Oprettet: {new Date(article.created_at).toLocaleDateString("da-DK")}</span>
          {article.author && <span>Forfatter: {article.author}</span>}
          {article.llm_provider && (
            <span>LLM: {article.llm_provider}/{article.model_used}</span>
          )}
          {mayChange && (
            <Link
              href={`/admin/rediger/${article.id}`}
              className="font-medium hover:underline"
              style={{ color: "#00205B" }}
            >
              Rediger →
            </Link>
          )}
        </div>

        {article.source_url && (
          <a
            href={article.source_url}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-2 text-sm mb-8 px-4 py-3 rounded-lg border border-border bg-surface hover:bg-gray-50 transition-colors"
            style={{ color: "#00205B" }}
          >
            <span className="font-semibold">Kilde:</span>
            <span className="truncate underline">{article.source_url}</span>
            <span className="shrink-0">↗</span>
          </a>
        )}

        <AdminArticleImage article={article} className="mb-6" />

        {/* Artikelindhold */}
        <ArticleBody content={article.content} />
      </div>

      {/* Sticky knapper i bunden */}
      {mayChange && <AdminActions articleId={article.id} defaultLine={article.published || !article.athlete_id ? null : timelineLine(article.title, article.athlete_name ?? "")} />}
    </main>
  );
}
