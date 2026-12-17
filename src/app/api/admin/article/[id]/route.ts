import { NextRequest, NextResponse } from "next/server";
import { setArticleAthletes, updateArticle } from "@/lib/admin";
import { getAdminUser } from "@/lib/admin-auth";
import { mayChangeArticle } from "@/lib/admin-roles";
import { getArticleGate, logAdminAction } from "@/lib/admin-users";
import { parseIdList } from "@/lib/athlete-search";

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id: idStr } = await params;
    const id = parseInt(idStr, 10);
    if (isNaN(id)) {
      return NextResponse.json({ error: "Ugyldigt ID" }, { status: 400 });
    }

    const user = await getAdminUser(req.headers);
    if (!user) {
      return NextResponse.json({ error: "Ikke autoriseret" }, { status: 401 });
    }
    if (!mayChangeArticle(user, await getArticleGate(id))) {
      return NextResponse.json({ error: "Det har du ikke adgang til (kun kladder på dit eget site)" }, { status: 403 });
    }
    const owner = user.role === "owner";
    const body = (await req.json()) as {
      title?: string;
      summary?: string;
      content?: string;
      article_type?: string;
      author?: string;
      author_role?: string | null;
      correction_note?: string | null;
      athlete_id?: number | null;
      other_athlete_ids?: unknown;
      featured?: number;
    };

    // Whitelist felter eksplicit — updateArticle bygger SQL af nøglerne,
    // så ukendte nøgler fra klienten må aldrig slippe igennem.
    await updateArticle(id, {
      title: body.title,
      summary: body.summary,
      content: body.content,
      article_type: body.article_type,
      author: body.author,
      author_role:
        body.author_role === undefined ? undefined : body.author_role === "human" ? "human" : null,
      correction_note:
        body.correction_note === undefined ? undefined : body.correction_note?.trim() || null,
      athlete_id: body.athlete_id,
      // The front page is the owner's call; an editor's form does not show the box.
      featured: owner ? body.featured : undefined,
    });

    // The form sends the subject and the full list of other athletes together;
    // only then are the article_athletes rows replaced. A client that sends
    // neither (or only one) leaves the links as they are.
    const others = parseIdList(body.other_athlete_ids);
    if (others !== undefined && body.athlete_id !== undefined) {
      await setArticleAthletes(id, body.athlete_id || null, others);
    }
    await logAdminAction(user.email, "edit", id, body.title ?? null);
    return NextResponse.json({ success: true });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Serverfejl";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
