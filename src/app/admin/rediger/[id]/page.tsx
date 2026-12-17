import { notFound } from "next/navigation";
import Link from "next/link";
import {
  getArticleAthleteLinks,
  getArticleById,
  getAthleteOption,
  getAthleteOptions,
  getFactSheetForArticle,
} from "@/lib/admin";
import { EditArticleForm } from "./EditArticleForm";
import { FactSheetPanel } from "./FactSheetPanel";
import { AdminArticleImage } from "@/components/admin/AdminArticleImage";
import { requireEditor } from "@/lib/admin-guard";
import { mayChangeArticle } from "@/lib/admin-roles";
import { getArticleGate } from "@/lib/admin-users";

export default async function EditArticlePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requireEditor();
  const { id: idStr } = await params;

  const id = parseInt(idStr, 10);
  if (isNaN(id)) notFound();

  const [article, gate] = await Promise.all([getArticleById(id), getArticleGate(id)]);
  if (!article || !mayChangeArticle(user, gate)) notFound();

  const [athletes, links, subject, factSheet] = await Promise.all([
    getAthleteOptions(),
    getArticleAthleteLinks(id),
    article.athlete_id ? getAthleteOption(article.athlete_id) : Promise.resolve(null),
    article.story_id ? getFactSheetForArticle(id) : Promise.resolve(null),
  ]);
  // Everyone already linked, other than the subject. Loaded with names from any
  // country, so saving the form never drops a link the option list lacks.
  const others = links
    .filter((l) => l.id !== article.athlete_id)
    .map(({ id: athleteId, name, sport, university }) => ({ id: athleteId, name, sport, university }));
  const formProps = { article, athletes, subject, others, owner: user.role === "owner" };

  return (
    <main className="min-h-screen bg-surface">
      <div className={`${factSheet ? "max-w-5xl" : "max-w-2xl"} mx-auto px-4 py-8`}>
        <div className="flex items-center justify-between mb-6">
          <h1 className="text-2xl font-bold text-ink">Rediger artikel</h1>
          <div className="flex gap-3">
            <Link
              href={`/admin/${article.id}`}
              className="text-sm text-muted hover:text-ink transition-colors"
            >
              Forhåndsvisning →
            </Link>
            <Link
              href={`/admin`}
              className="text-sm text-muted hover:text-ink transition-colors"
            >
              ← Tilbage
            </Link>
          </div>
        </div>

        <div className="flex items-center gap-2 mb-6">
          <span
            className={`text-[11px] font-semibold px-2 py-0.5 rounded ${
              article.published ? "bg-green-100 text-green-800" : "bg-gray-100 text-gray-500"
            }`}
          >
            {article.published ? "Publiceret" : "Kladde"}
          </span>
        </div>

        <AdminArticleImage article={article} className="mb-6" />

        {factSheet ? (
          <div className="grid gap-6 lg:grid-cols-[1fr_340px] items-start">
            <EditArticleForm {...formProps} />
            <FactSheetPanel
              factSheetJson={factSheet.fact_sheet}
              factStatus={factSheet.fact_status}
              sourceUrl={factSheet.source_url}
              headline={factSheet.headline}
            />
          </div>
        ) : (
          <EditArticleForm {...formProps} />
        )}
      </div>
    </main>
  );
}
