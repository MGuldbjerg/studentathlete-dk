/**
 * Admin-autentificering via Cloudflare Access.
 *
 * Adgang til /admin og /api/admin gates på edge af Cloudflare Access (login før
 * requesten når Workeren). Her verificerer vi Access-JWT'et som forsvar-i-dybden
 * og som kilde til identitet — så vi slipper for det gamle ?token= i URL'er.
 *
 * Fallbacks:
 *  - Lokal udvikling (host = localhost): tillad uden Access (intet edge-lag der).
 *  - Break-glass: header `x-admin-token` = ADMIN_TOKEN (til scripts/nødsituationer).
 *
 * ROLES (2026-12-17). `isAdmin` means the OWNER and is the default everywhere: a page or
 * route that says nothing else is closed to editors. An editor (table `admin_users`) gets
 * in only where the code asks for `getAdminUser` / `requireEditor` — reading and deciding
 * drafts, writing articles, statistics. `_admin-roles-test.ts` holds the list of places.
 */
import { createRemoteJWKSet, jwtVerify } from "jose";
import { getEnv } from "@/lib/db";

const TEAM_DOMAIN = "https://crimson-salad-7c64.cloudflareaccess.com";
const ACCESS_AUD = "aeab7c28ea5056faaa0bd977dcba5f64a6e9b3b070d7711559a29c3e87224c50";
/** The owner. Editors live in `admin_users`, never here: the repo is public. */
const OWNER_EMAILS = ["m.guldbjerg@gmail.com"];

const JWKS = createRemoteJWKSet(new URL(`${TEAM_DOMAIN}/cdn-cgi/access/certs`));

export interface AdminUser {
  email: string;
  role: "owner" | "editor";
  /** The one site an editor works on; null = every site (always null for the owner). */
  country: string | null;
}

/** Verify an Access JWT → the e-mail. Says WHO it is, not what they may do. */
async function verifyAccessJwt(token: string | null | undefined): Promise<string | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, JWKS, {
      issuer: TEAM_DOMAIN,
      audience: ACCESS_AUD,
    });
    const email = typeof payload.email === "string" ? payload.email.toLowerCase() : null;
    return email || null;
  } catch {
    return null;
  }
}

/** Hent Access-JWT fra header (injiceret af Access) eller CF_Authorization-cookie. */
function jwtFromHeaders(h: Headers): string | null {
  const hdr = h.get("cf-access-jwt-assertion");
  if (hdr) return hdr;
  const cookie = h.get("cookie") ?? "";
  const m = cookie.match(/(?:^|;\s*)CF_Authorization=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : null;
}

/** Lokal udvikling — intet Access-lag foran, så tillad. */
export function isLocalDev(h: Headers): boolean {
  const host = (h.get("host") ?? "").toLowerCase();
  return host.startsWith("localhost") || host.startsWith("127.0.0.1");
}

/** Break-glass: x-admin-token-header der matcher ADMIN_TOKEN-secret'en. */
async function hasBreakGlassToken(h: Headers): Promise<boolean> {
  const supplied = h.get("x-admin-token");
  if (!supplied) return false;
  try {
    const expected = (await getEnv()).ADMIN_TOKEN as string | undefined;
    return !!expected && supplied === expected;
  } catch {
    return false;
  }
}

/** An active editor's row, or null. Any doubt (no row, unknown role, D1 fault) is a no. */
async function findEditor(email: string): Promise<AdminUser | null> {
  try {
    const row = (await (await getEnv()).DB
      .prepare("SELECT email, role, country FROM admin_users WHERE email = ? AND active = 1")
      .bind(email)
      .first()) as { email: string; role: string; country: string | null } | null;
    if (!row || row.role !== "editor") return null;
    return { email: row.email, role: "editor", country: row.country };
  } catch {
    return null;
  }
}

/** Who is asking: the owner, an editor, or nobody (null). */
export async function getAdminUser(h: Headers): Promise<AdminUser | null> {
  if (isLocalDev(h)) {
    // `x-admin-as: editor` or `editor:UK` shows the editor's view locally. Localhost is
    // the owner already, so this can only take rights away.
    const as = /^editor(?::([A-Z]{2}))?$/.exec(h.get("x-admin-as") ?? "");
    if (as) return { email: "editor@localhost", role: "editor", country: as[1] ?? null };
    return { email: "localhost", role: "owner", country: null };
  }
  const email = await verifyAccessJwt(jwtFromHeaders(h));
  if (email) {
    if (OWNER_EMAILS.includes(email)) return { email, role: "owner", country: null };
    const editor = await findEditor(email);
    if (editor) return editor;
  }
  if (await hasBreakGlassToken(h)) return { email: "admin-token", role: "owner", country: null };
  return null;
}

/** True for the OWNER only. Pages use `requireOwner`; /api/admin handlers pass
 *  req.headers. Editors are let in with `getAdminUser`. */
export async function isAdmin(h: Headers): Promise<boolean> {
  return (await getAdminUser(h))?.role === "owner";
}
