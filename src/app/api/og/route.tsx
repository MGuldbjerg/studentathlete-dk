import { ImageResponse } from "next/og";
import type { ReactElement } from "react";
import { NextRequest } from "next/server";
import { getDB, getEnv } from "@/lib/db";
import { cardBlobKey, igCardBlobKey, reelBlobKey } from "@/lib/seo";
import { cardMediaUrl } from "@/lib/og-static";
import { buildGenericElement } from "@/lib/og-generic";
import { siteFromHost } from "@/lib/site";
import {
  buildMatchCardElement,
  type CardData,
} from "@/lib/og-card";

// ─── Fonte + logo som assets ─────────────────────────────────────────────────
// Satori (ImageResponse) har INGEN default-font på Workers — uden eksplicit
// font-data renderes al tekst som ingenting (lærte vi 2026-06-10: routen har
// været blank i prod siden start). Fontene ligger i public/fonts/ og hentes
// via ASSETS-bindingen (HTTP-fallback i lokal dev). Logoet inlines som data-URI
// fordi en Worker ikke pålideligt kan fetche sin egen zone.

interface OgAssets {
  playfair: ArrayBuffer;
  noto: ArrayBuffer;
  notoBold: ArrayBuffer;
  logoDataUri: string;
}

let assetCache: OgAssets | null = null;

function toDataUri(buf: ArrayBuffer, mime: string): string {
  const bytes = new Uint8Array(buf);
  let binary = "";
  const chunk = 8192;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return `data:${mime};base64,${btoa(binary)}`;
}

async function loadOgAssets(origin: string): Promise<OgAssets> {
  if (assetCache) return assetCache;
  const env = await getEnv();
  const get = async (path: string): Promise<ArrayBuffer> => {
    if (env.ASSETS?.fetch) {
      try {
        const res = await env.ASSETS.fetch(`https://assets.local${path}`);
        if (res.ok) return res.arrayBuffer();
      } catch {
        /* dev-shim eller binding-fejl — fald til HTTP */
      }
    }
    const res = await fetch(`${origin}${path}`);
    if (!res.ok) throw new Error(`Kunne ikke hente ${path} (${res.status})`);
    return res.arrayBuffer();
  };
  const [playfair, noto, notoBold, logo] = await Promise.all([
    get("/fonts/playfair-700.ttf"),
    get("/fonts/notosans-400.ttf"),
    get("/fonts/notosans-700.ttf"),
    get("/logo-white.png"),
  ]);
  assetCache = { playfair, noto, notoBold, logoDataUri: toDataUri(logo, "image/png") };
  return assetCache;
}

function ogFonts(assets: OgAssets) {
  return [
    { name: "Playfair Display", data: assets.playfair, weight: 700 as const, style: "normal" as const },
    { name: "Noto Sans", data: assets.noto, weight: 400 as const, style: "normal" as const },
    { name: "Noto Sans", data: assets.notoBold, weight: 700 as const, style: "normal" as const },
  ];
}

// ─── Eksplicit edge-cache ────────────────────────────────────────────────────
// Worker-svar caches IKKE automatisk på edge (Cache-Control alene gør intet
// dér) — uden cache.put renderes hvert billede ved HVERT sidevisning, og satori
// er for CPU-tung til free-plan (fejl 1102). Med put renderes hvert kort én
// gang pr. PoP pr. uge.

function getEdgeCache(): Cache | null {
  try {
    if (typeof caches === "undefined") return null;
    return (caches as unknown as { default?: Cache }).default ?? null;
  } catch {
    return null;
  }
}

/** Edge-cache key: the request URL with the host the reader actually asked. */
function edgeCacheKey(req: NextRequest): string {
  const u = new URL(req.url);
  const host = req.headers.get("host");
  if (host) u.host = host;
  return u.toString();
}

async function withEdgeCache(url: string, res: Response): Promise<Response> {
  const cache = getEdgeCache();
  if (cache) {
    try {
      await cache.put(url, res.clone());
    } catch {
      /* cache-fejl må aldrig vælte selve svaret */
    }
  }
  return res;
}

/** Hent kampkort-data for én artikel (én query, fail-soft → null). */
async function getCardData(articleId: number): Promise<CardData | null> {
  try {
    const db = await getDB();
    if (!db) return null;
    const r = await db
      .prepare(
        `SELECT a.title, a.created_at, a.country, at.name as athlete_name, at.sport, at.university,
                sc.primary_color, s.fact_sheet
         FROM articles a
         LEFT JOIN athletes at ON a.athlete_id = at.id
         LEFT JOIN stories s ON a.story_id = s.id
         LEFT JOIN schools sc ON sc.name = at.university
         WHERE a.id = ?`
      )
      .bind(articleId)
      .first();
    return (r as CardData) ?? null;
  } catch {
    return null;
  }
}

/**
 * Dynamisk OG-billede (1200×630 PNG) til artikler, atleter og sport-sider.
 *
 * Query params:
 *   title    – overskrift eller atletens navn
 *   subtitle – universitet, sport-kategori eller summary
 *   sport    – sport-nøgle for farve
 *   type     – "article" | "athlete" | "sport"
 */
export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl;

  // The cache key carries the real site host: inside OpenNext `req.url` does
  // not, so both sites shared one entry per path + query — wrong as soon as a
  // card depends on the site (the untitled fallback shows the site's brand).
  const key = edgeCacheKey(req);
  const cached = await getEdgeCache()?.match(key);
  if (cached) return cached;

  const type = searchParams.get("type") || "article";

  // Cards in R2: pages and new posts link the media domain directly once the
  // card exists, so what gets here is OLD links (posts and caches holding
  // `/og/cards/…?type=card…` or `/api/og?type=ig…`) and pages rendered before
  // the card was (getArticleCoverUrl's fallback). Send them to the bucket — but
  // only when the card_blobs row says the object is there (one primary-key
  // read, no decode; the marker rows outlive emptying the bytes). A card not
  // rendered yet falls through: drawn on the fly below, 404 for Instagram.
  if (type === "card" || type === "ig") {
    const articleId = parseInt(searchParams.get("article") ?? "", 10);
    const key = Number.isFinite(articleId) ? (type === "ig" ? igCardBlobKey(articleId) : cardBlobKey(articleId)) : null;
    const target = key ? cardMediaUrl(key) : null;
    // `null` = D1 could not say: redirect as before rather than draw blind.
    if (target && key && (await cardRowExists(key)) !== false) {
      return withEdgeCache(key, new Response(null, {
        status: 302,
        headers: { Location: target, "Cache-Control": "public, max-age=86400, s-maxage=604800" },
      }));
    }
  }

  // Kampkort: synligt cover genereret fra artiklens egne data (IDEA-billeder.md niveau 1)
  if (type === "card") {
    const articleId = parseInt(searchParams.get("article") ?? "", 10);
    if (Number.isFinite(articleId)) {
      // 1) Pre-rendret 1200×630 fra pipelinen (card_blobs, migration-029) —
      //    skarpt kort UDEN satori-CPU på free-plan. Fail-soft til fallback.
      const blob = await getCardBlob(cardBlobKey(articleId));
      if (blob) return withEdgeCache(key, blob);
      // 2) Fallback: on-the-fly 600×315 (free-plan-budgettet) — som hidtil.
      // Cached for minutes, not a week: this is the gap between publish and
      // render (seconds to a few minutes since the card is rendered at
      // publish), and the same URL must turn into the real card — or the
      // redirect to it — as soon as that exists. A week-old 600×315 under the
      // URL a share preview scrapes is exactly the broken card this avoids.
      const data = await getCardData(articleId);
      if (data) {
        const assets = await loadOgAssets(req.nextUrl.origin);
        return withEdgeCache(key, matchCard(data, assets, DRAWN_CARD_CACHE));
      }
    }
    // Fald igennem til generisk design med de params der måtte være sat
  }

  // A reel's MP4 (pipeline/reels/make-reel.ts): there only while Instagram
  // fetches it, so no edge cache — a cached 404 or a stale video would stick.
  if (type === "reel") {
    const articleId = parseInt(searchParams.get("article") ?? "", 10);
    if (Number.isFinite(articleId)) {
      const blob = await getCardBlob(reelBlobKey(articleId));
      if (blob) return blob;
    }
    return new Response("No reel", { status: 404 });
  }

  // The monthly honours roundup's card (pipeline/social/post-award-roundup.ts),
  // parked for Instagram to fetch. Only keys of that exact shape.
  if (type === "roundup") {
    const key = searchParams.get("key") ?? "";
    if (/^roundup-[a-z]{2}-\d{4}-\d{2}$/.test(key)) {
      const blob = await getCardBlob(key);
      if (blob) return blob;
    }
    return new Response("No roundup", { status: 404 });
  }

  // Instagram-kortet: 1080×1350 JPEG, pre-rendret i pipelinen.
  //
  // INGEN fallback her, med vilje. Det liggende fallback ville være forkert
  // format OG forkert formfaktor, og Instagram cacher sin egen hentning — ét
  // dårligt billede bliver hængende. Findes kortet ikke, er svaret 404, og
  // Instagram-kanalen venter på samme måde som social-køen venter på delekortet.
  if (type === "ig") {
    const articleId = parseInt(searchParams.get("article") ?? "", 10);
    if (Number.isFinite(articleId)) {
      const blob = await getCardBlob(igCardBlobKey(articleId));
      if (blob) return withEdgeCache(key, blob);
    }
    return new Response("Instagram-kort ikke renderet endnu", { status: 404 });
  }

  const assets = await loadOgAssets(req.nextUrl.origin);

  // No title → the brand of the site that asked for the card, never the Danish one.
  const title = searchParams.get("title") || siteFromHost(req.headers.get("host")).brand;
  const subtitle = searchParams.get("subtitle") || "";
  const sport = searchParams.get("sport") || null;

  return withEdgeCache(key, new ImageResponse(
    buildGenericElement({ title, subtitle, sport, type }, assets.logoDataUri, 0.5),
    {
      width: 600,
      height: 315,
      fonts: ogFonts(assets),
      headers: {
        "Cache-Control": "public, max-age=86400, s-maxage=604800",
      },
    },
  ));
}

/** Cache-Control for a card drawn because its rendered one is not there yet. */
const DRAWN_CARD_CACHE = "public, max-age=300, s-maxage=300";

/**
 * Does card_blobs hold this key (a full row, or the r2 mode's empty marker)?
 * `null` when D1 is unavailable or the read failed — the caller decides.
 */
async function cardRowExists(key: string): Promise<boolean | null> {
  try {
    const db = await getDB();
    if (!db) return null;
    const r = await db.prepare("SELECT 1 AS x FROM card_blobs WHERE key = ?").bind(key).first();
    return r != null;
  } catch {
    return null;
  }
}

/** Kampkort-fallback: on-the-fly 600×315 via det DELTE element-træ (og-card.ts). */
function matchCard(data: CardData, assets: OgAssets, cacheControl: string) {
  return new ImageResponse(
    // Plain-object-element-træet er satori-kompatibelt; next/og sender det uændret videre.
    buildMatchCardElement(data, assets.logoDataUri, 0.5) as unknown as ReactElement,
    {
      width: 600,
      height: 315,
      emoji: "twemoji",
      fonts: ogFonts(assets),
      headers: {
        "Cache-Control": cacheControl,
      },
    },
  );
}

/** Pre-rendret kort fra card_blobs (base64-TEXT). Fail-soft: null = fallback. */
async function getCardBlob(key: string): Promise<Response | null> {
  try {
    const db = await getDB();
    if (!db) return null;
    const r = await db
      .prepare("SELECT png_base64 FROM card_blobs WHERE key = ?")
      .bind(key)
      .first() as { png_base64: string } | null;
    if (!r?.png_base64) return null;
    const binary = atob(r.png_base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    // Formatet LÆSES af de første bytes i stedet for at blive antaget:
    // kolonnen hedder stadig png_base64, men bærer WebP for alt der er
    // renderet efter 30-08-2026, og de gamle PNG'er skal blive ved at virke.
    // Et forkert Content-Type ville få browseren til at afvise billedet.
    const isWebp =
      bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
      bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;
    // JPEG kom til med Instagram-kortet (kun JPEG accepteres dér).
    const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    // MP4 came with the reels: «ftyp» at byte 4.
    const isMp4 = bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70;
    if (isMp4) {
      return new Response(bytes, {
        headers: { "Content-Type": "video/mp4", "Content-Length": String(bytes.length), "Cache-Control": "no-store" },
      });
    }
    return new Response(bytes, {
      headers: {
        "Content-Type": isWebp ? "image/webp" : isJpeg ? "image/jpeg" : "image/png",
        "Cache-Control": "public, max-age=86400, s-maxage=604800",
      },
    });
  } catch {
    return null;
  }
}
