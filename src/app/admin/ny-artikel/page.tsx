import Link from "next/link";
import { getAthleteOptions } from "@/lib/admin";
import { NewArticleForm } from "./NewArticleForm";
import { requireEditor } from "@/lib/admin-guard";

export default async function NewArticlePage() {
  await requireEditor();
  const athletes = await getAthleteOptions();

  return (
    <main className="min-h-screen bg-surface">
      <div className="max-w-2xl mx-auto px-4 py-8">
        <div className="flex items-center justify-between mb-6">
          <h1 className="text-2xl font-bold text-ink">Ny artikel</h1>
          <Link
            href={`/admin`}
            className="text-sm text-muted hover:text-ink transition-colors"
          >
            ← Tilbage
          </Link>
        </div>

        <NewArticleForm athletes={athletes} />
      </div>
    </main>
  );
}
