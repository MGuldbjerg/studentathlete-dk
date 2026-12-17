import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { getAdminUser, type AdminUser } from "./admin-auth";
import { mayUseCountry } from "./admin-roles";
import { contentCountry } from "./site-server";

/**
 * Every page under /admin calls one of these FIRST. The layout's own check is not
 * enough: Next does not render a layout again when the reader clicks from one page to
 * the next, so an owner-only page guarded by the layout alone would open for an editor.
 * `_admin-roles-test.ts` fails if a page calls neither.
 */
export async function requireOwner(): Promise<AdminUser> {
  const user = await getAdminUser(await headers());
  if (user?.role !== "owner") notFound();
  return user;
}

/** Owner or editor. An editor tied to one site is moved to it before anything is read. */
export async function requireEditor(): Promise<AdminUser> {
  const user = await getAdminUser(await headers());
  if (!user) notFound();
  if (user.country && !mayUseCountry(user, await contentCountry())) {
    redirect(`/api/admin/land?code=${user.country}&next=/admin`);
  }
  return user;
}
