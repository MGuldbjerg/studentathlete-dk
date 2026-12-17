import { NextRequest, NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { addEditor, cleanCountry, cleanEmail, removeEditor } from "@/lib/admin-users";

/** Owner only: give someone editor access to /admin, or take it away. */
export async function POST(req: NextRequest) {
  try {
    if (!(await isAdmin(req.headers))) {
      return NextResponse.json({ error: "Ikke autoriseret" }, { status: 401 });
    }
    const body = (await req.json()) as { action?: unknown; email?: unknown; name?: unknown; country?: unknown };
    const email = cleanEmail(body.email);
    if (!email) return NextResponse.json({ error: "Ugyldig e-mail" }, { status: 400 });

    if (body.action === "remove") {
      await removeEditor(email);
      return NextResponse.json({ success: true });
    }
    const country = cleanCountry(body.country);
    if (body.action !== "add" || country === undefined) {
      return NextResponse.json({ error: "Vælg hvilket site personen skal arbejde på" }, { status: 400 });
    }
    const name = typeof body.name === "string" ? body.name.trim().slice(0, 100) : "";
    await addEditor(email, name || null, country);
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("admin/bruger failed:", err);
    return NextResponse.json({ error: "Serverfejl" }, { status: 500 });
  }
}
