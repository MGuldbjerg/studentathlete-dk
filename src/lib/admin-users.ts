import { getDB } from "./db";
import { COUNTRIES } from "./countries";

export interface EditorRow {
  email: string;
  name: string | null;
  country: string | null;
  created_at: string;
}

export interface LogRow {
  id: number;
  email: string;
  name: string | null;
  action: string;
  article_id: number | null;
  title: string | null;
  created_at: string;
}

export type LogAction = "publish" | "reject" | "line" | "edit" | "create";

/** What the role check and the log need to know about an article. */
export async function getArticleGate(
  id: number,
): Promise<{ published: number; country: string | null; title: string } | null> {
  const db = await getDB();
  if (!db) return null;
  return (await db.prepare("SELECT published, country, title FROM articles WHERE id = ?").bind(id).first()) ?? null;
}

/** Must never fail the action it records. */
export async function logAdminAction(
  email: string,
  action: LogAction,
  articleId: number | null,
  title: string | null,
): Promise<void> {
  try {
    const db = await getDB();
    await db
      ?.prepare("INSERT INTO admin_log (email, action, article_id, title) VALUES (?, ?, ?, ?)")
      .bind(email, action, articleId, title)
      .run();
  } catch (err) {
    console.error("admin_log failed:", err);
  }
}

export async function getEditors(): Promise<EditorRow[]> {
  const db = await getDB();
  if (!db) return [];
  const r = await db
    .prepare("SELECT email, name, country, created_at FROM admin_users WHERE active = 1 ORDER BY created_at")
    .all();
  return (r.results ?? []) as EditorRow[];
}

export async function getAdminLog(): Promise<LogRow[]> {
  const db = await getDB();
  if (!db) return [];
  const r = await db
    .prepare(
      `SELECT l.id, l.email, u.name, l.action, l.article_id, l.title, l.created_at
         FROM admin_log l LEFT JOIN admin_users u ON u.email = l.email
        ORDER BY l.id DESC LIMIT 50`,
    )
    .all();
  return (r.results ?? []) as LogRow[];
}

export function cleanEmail(v: unknown): string | null {
  const e = typeof v === "string" ? v.trim().toLowerCase() : "";
  return e.length <= 200 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : null;
}

/** undefined = not a valid choice; null = every site. */
export function cleanCountry(v: unknown): string | null | undefined {
  if (v === "ALL") return null;
  return typeof v === "string" && Object.hasOwn(COUNTRIES, v) ? v : undefined;
}

/** Adds an editor, or gives a former one access again. */
export async function addEditor(email: string, name: string | null, country: string | null): Promise<void> {
  const db = await getDB();
  if (!db) throw new Error("Ingen database");
  await db
    .prepare(
      `INSERT INTO admin_users (email, name, role, country, active) VALUES (?, ?, 'editor', ?, 1)
       ON CONFLICT(email) DO UPDATE
         SET name = excluded.name, role = 'editor', country = excluded.country, active = 1`,
    )
    .bind(email, name, country)
    .run();
}

/** Takes effect on their next request: the row is read every time. */
export async function removeEditor(email: string): Promise<void> {
  const db = await getDB();
  if (!db) throw new Error("Ingen database");
  await db.prepare("UPDATE admin_users SET active = 0 WHERE email = ?").bind(email).run();
}
