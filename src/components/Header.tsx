import { Suspense } from "react";
import { SearchBar } from "./SearchBar";
import { AdminBarLink } from "./AdminBarLink";
import { SocialLinks } from "./SocialLinks";
import { currentLanguage, currentSite } from "@/lib/site-server";
import { t, routePath } from "@/lib/i18n";

export async function Header() {
  const lang = await currentLanguage();
  const site = await currentSite();
  return (
    <header>
      {/* Tynd rød top-streg */}
      <div className="h-1 w-full" style={{ backgroundColor: "#BF0A30" }} />

      {/* Hoved-nav — mørk blå */}
      <div
        className="w-full px-4 md:px-8 py-4 flex items-center justify-between gap-3 md:gap-6"
        style={{ backgroundColor: "#00205B" }}
      >
        {/* Logo */}
        <a href="/" className="flex items-center gap-3 min-w-0 md:shrink-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/logo-white.svg"
            alt={site.brand}
            width={180}
            height={40}
            className="h-8 md:h-10 w-auto max-w-full object-contain"
          />
        </a>

        {/* Højre side: admin-knap (når logget ind) + desktop-nav + sociale kanaler (alle skærme) */}
        <div className="flex items-center gap-4 md:gap-6 md:flex-1 md:min-w-0 md:justify-end">
          <AdminBarLink />

          {/* Desktop navigation + søgefelt */}
          <div className="hidden md:flex items-center gap-6 flex-1 min-w-0 justify-end">
            <a
              href={routePath("athletes", lang)}
              className="text-sm font-medium text-white/70 hover:text-white transition-colors whitespace-nowrap"
            >
              {t("nav.athletes", lang)}
            </a>
            <div className="w-full min-w-0 max-w-sm">
              <Suspense fallback={null}>
                <SearchBar
                  placeholder={t("nav.search_placeholder", lang)}
                  submitLabel={t("nav.search_submit", lang)}
                />
              </Suspense>
            </div>
          </div>

          <SocialLinks site={site} />
        </div>
      </div>
    </header>
  );
}
