import { NextRequest, NextResponse } from "next/server";
import { createArticle, setArticleAthletes } from "@/lib/admin";
import { isAdmin } from "@/lib/admin-auth";
import { parseIdList } from "@/lib/athlete-search";

export async function POST(req: NextRequest) {
  try {
    if (!(await isAdmin(req.headers))) {
      return NextResponse.json({ error: "Ikke autoriseret" }, { status: 401 });
    }
    const body = await req.json();
    const { title, summary, content, article_type, author, athlete_id, other_athlete_ids } = body as {
      title: string;
      summary: string;
      content: string;
      article_type: string;
      author: string;
      athlete_id: number | null;
      other_athlete_ids?: unknown;
    };

    if (!title?.trim() || !content?.trim()) {
      return NextResponse.json({ error: "Titel og indhold er påkrævet" }, { status: 400 });
    }

    const id = await createArticle({
      title: title.trim(),
      summary: summary?.trim() ?? "",
      content: content.trim(),
      article_type: article_type || "news",
      author: author?.trim() || "StudentAthlete.dk",
      athlete_id: athlete_id || null,
    });

    // The subject and everyone else named in the article → article_athletes,
    // which puts the article on each athlete's profile.
    const others = parseIdList(other_athlete_ids) ?? [];
    if (id && (athlete_id || others.length > 0)) {
      await setArticleAthletes(id, athlete_id || null, others);
    }

    return NextResponse.json({ success: true, id });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Serverfejl";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
