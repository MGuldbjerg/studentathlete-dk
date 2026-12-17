import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { getAdminUser } from "@/lib/admin-auth";
import { contentCountry } from "@/lib/site-server";
import { mayUseCountry } from "@/lib/admin-roles";
import { COUNTRIES } from "@/lib/countries";
import { CountryPicker } from "@/components/admin/CountryPicker";

// Central admin-gate: Cloudflare Access-identitet (eller localhost i dev).
// Gælder alle sider under /admin, men er ikke nok alene: hver side kalder selv
// requireOwner/requireEditor (se admin-guard.ts). /api/admin gates i hver route-handler.
export const dynamic = "force-dynamic";

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getAdminUser(await headers());
  if (!user) notFound();

  // Admin bor kun på standardsitet, så landet kan ikke aflæses af værten. Det
  // vælges her og følger med hver eneste query via `contentCountry()`.
  const active = await contentCountry();
  const countries = Object.values(COUNTRIES)
    .filter((c) => mayUseCountry(user, c.code))
    .map((c) => ({ code: c.code, brand: c.brand }));

  return (
    <>
      {countries.length > 1 && <CountryPicker countries={countries} active={active} />}
      {children}
    </>
  );
}
