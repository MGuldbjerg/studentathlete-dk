import { DEFAULT_COUNTRY } from "./countries";
import type { AdminUser } from "./admin-auth";

/** May this user work on this country's content? */
export function mayUseCountry(user: AdminUser, country: string | null): boolean {
  return user.role === "owner" || user.country === null || user.country === (country ?? DEFAULT_COUNTRY);
}

/**
 * May this user change, publish or reject this article? The owner: always. An editor:
 * only a DRAFT on their own site — a published article is live text about a named
 * person, and «reject» on one would delete it.
 */
export function mayChangeArticle(
  user: AdminUser,
  article: { published: number; country: string | null } | null,
): boolean {
  if (user.role === "owner") return true;
  return article !== null && article.published === 0 && mayUseCountry(user, article.country);
}
