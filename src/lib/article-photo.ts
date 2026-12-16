/**
 * The hero of an article page: the school's photo when the article has one and
 * the school still allows photos, else the generated match card.
 *
 * Pure, so the gate and the credit are testable without a DOM. The permission is
 * read at render time (migration 085), so a school that declines later loses the
 * photo on the next render — the same rule as athlete photos (photo-permission.ts).
 */
import type { Article } from "./types";
import { articlePhotoClearedSql, photoAllowed } from "./photo-permission";
import { creditedSchoolName, photoCreditParts, safeSourceUrl, type PhotoCreditInput } from "./photo-credit";
import { getArticleCoverUrl } from "./seo";

/** The article fields this needs; the photo_* columns come from ARTICLE_SELECT. */
export type ArticlePhotoFields = Pick<Article, "id" | "card_ready"> & {
  photo_url?: string | null;
  photo_photographer?: string | null;
  photo_school?: string | null;
  photo_source_url?: string | null;
  /** schools.photo_permission of photo_school, joined at read time. */
  photo_school_permission?: string | null;
  /** 1 when the article's athletes at photo_school are all cleared (articlePhotoClearedSql). */
  photo_athletes_cleared?: number | null;
  /** schools.photo_photographers / photo_unnamed_ok of photo_school (photographer_list). */
  photo_school_photographers?: string | null;
  photo_school_unnamed_ok?: number | null;
  /** schools.common_name of photo_school — the name the credit uses. */
  photo_school_common_name?: string | null;
  /** schools.photo_headshot_credit of photo_school — the school's own credit line, if any. */
  photo_school_credit?: string | null;
  /** schools.photo_headshot_photographer of photo_school — fills {photographer} when the photo names no one. */
  photo_school_photographer?: string | null;
};

export interface ArticleHero {
  src: string;
  /** Credit props for <PhotoCredit>, or null for the generated card (no credit). */
  credit: Omit<PhotoCreditInput, "lang"> | null;
}

export function articleHero(article: ArticlePhotoFields): ArticleHero {
  const src = safeSourceUrl(article.photo_url);
  const school = (article.photo_school ?? "").trim();
  // A photo without a known rights holder is never shown: there is no one to credit.
  if (src && school && photoAllowed(article.photo_school_permission, {
    cleared: article.photo_athletes_cleared,
    photographer: article.photo_photographer,
    photographers: article.photo_school_photographers,
    unnamedOk: article.photo_school_unnamed_ok,
  })) {
    const credited = creditedSchoolName(school, article.photo_school_common_name);
    return {
      src,
      credit: {
        photographer: article.photo_photographer ?? null,
        schoolName: credited,
        schoolNames: { official: school, credited, own: article.photo_school_credit ?? null, ownPhotographer: article.photo_school_photographer ?? null },
        sourceUrl: article.photo_source_url ?? null,
      },
    };
  }
  return { src: getArticleCoverUrl(article), credit: null };
}

/**
 * The photo columns as SQL, for queries outside ARTICLE_SELECT (the social queue).
 * The school lookups run only for an article that has a photo.
 */
export function articlePhotoSql(alias: string): string {
  return `${alias}.photo_url, ${alias}.photo_photographer, ${alias}.photo_school, ${alias}.photo_source_url,
  CASE WHEN ${alias}.photo_url IS NULL THEN NULL
       ELSE (SELECT ps.photo_permission FROM schools ps WHERE ps.name = ${alias}.photo_school LIMIT 1) END AS photo_school_permission,
  CASE WHEN ${alias}.photo_url IS NULL THEN NULL
       ELSE (SELECT ps.common_name FROM schools ps WHERE ps.name = ${alias}.photo_school LIMIT 1) END AS photo_school_common_name,
  CASE WHEN ${alias}.photo_url IS NULL THEN NULL
       ELSE (SELECT ps.photo_headshot_credit FROM schools ps WHERE ps.name = ${alias}.photo_school LIMIT 1) END AS photo_school_credit,
  CASE WHEN ${alias}.photo_url IS NULL THEN NULL
       ELSE (SELECT ps.photo_headshot_photographer FROM schools ps WHERE ps.name = ${alias}.photo_school LIMIT 1) END AS photo_school_photographer,
  CASE WHEN ${alias}.photo_url IS NULL THEN NULL
       ELSE (SELECT ps.photo_photographers FROM schools ps WHERE ps.name = ${alias}.photo_school LIMIT 1) END AS photo_school_photographers,
  CASE WHEN ${alias}.photo_url IS NULL THEN NULL
       ELSE (SELECT ps.photo_unnamed_ok FROM schools ps WHERE ps.name = ${alias}.photo_school LIMIT 1) END AS photo_school_unnamed_ok,
  ${articlePhotoClearedSql(alias)} AS photo_athletes_cleared`;
}

/**
 * The photo a social post carries, with its credit as plain text
 * ("Photo: Hofstra Athletics") — captions do not link, so no «Source» label.
 * Null → the post uses its generated card, as before.
 *
 * Instagram takes JPEG only, so a non-JPEG photo is skipped there (`jpegOnly`).
 */
export function articlePostPhoto(
  article: ArticlePhotoFields,
  lang: string,
  jpegOnly: boolean,
): { imageUrl: string; credit: string } | null {
  const hero = articleHero(article);
  if (!hero.credit) return null;
  if (jpegOnly && !/\.jpe?g(\?|$)/i.test(hero.src)) return null;
  const credit = photoCreditParts({ ...hero.credit, sourceUrl: null, lang }).text;
  return credit ? { imageUrl: hero.src, credit } : null;
}
