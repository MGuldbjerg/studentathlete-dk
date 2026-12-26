import { NextRequest, NextResponse } from "next/server";
import { createArticle, setArticleAthletes } from "@/lib/admin";
import { getAdminUser } from "@/lib/admin-auth";
import { mayUseCountry } from "@/lib/admin-roles";
import { logAdminAction } from "@/lib/admin-users";
import { contentCountry } from "@/lib/site-server";
import { countryProfile } from "@/lib/countries";
import { parseIdList } from "@/lib/athlete-search";

export async function POST(req: NextRequest) {
  try {
    const user = await getAdminUser(req.headers);
    if (!user) {
      return NextResponse.json({ error: "Ikke autoriseret" }, { status: 401 });
    }
    // createArticle stamps the article with the country picked in the admin.
    const country = await contentCountry();
    if (!mayUseCountry(user, country)) {
      return NextResponse.json({ error: "Du har ikke adgang til det site" }, { status: 403 });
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
      // An emptied byline falls back to this site's own brand, never the Danish one (#1441).
      author: author?.trim() || countryProfile(country).brand,
      athlete_id: athlete_id || null,
    });

    // The subject and everyone else named in the article → article_athletes,
    // which puts the article on each athlete's profile.
    const others = parseIdList(other_athlete_ids) ?? [];
    if (id && (athlete_id || others.length > 0)) {
      await setArticleAthletes(id, athlete_id || null, others);
    }

    await logAdminAction(user.email, "create", id || null, title.trim());
    return NextResponse.json({ success: true, id });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Serverfejl";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
