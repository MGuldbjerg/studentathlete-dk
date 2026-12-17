import Link from "next/link";
import { requireOwner } from "@/lib/admin-guard";
import { getAdminLog, getEditors, type LogAction } from "@/lib/admin-users";
import { COUNTRIES } from "@/lib/countries";
import { BrugereClient } from "./BrugereClient";

const ACTIONS: Record<LogAction, string> = {
  publish: "godkendte",
  reject: "afviste",
  line: "lavede profillinje af",
  edit: "redigerede",
  create: "oprettede",
};

export default async function UsersPage() {
  await requireOwner();
  const [editors, log] = await Promise.all([getEditors(), getAdminLog()]);
  const sites = Object.values(COUNTRIES).map((c) => ({ code: c.code, brand: c.brand }));

  return (
    <main className="min-h-screen bg-surface">
      <div className="max-w-2xl mx-auto px-4 py-8">
        <div className="flex items-center justify-between mb-4">
          <h1 className="text-2xl font-bold text-ink">Brugere</h1>
          <Link href="/admin" className="text-sm text-muted hover:text-ink transition-colors">
            ← Tilbage
          </Link>
        </div>
        <p className="text-sm text-muted mb-2">
          En redaktør kan læse, rette, godkende og afvise kladder, skrive egne artikler og se statistikken.
          Rettelser i udgivne artikler og alt andet i admin er kun dit.
        </p>
        <p className="text-sm text-ink bg-paper border border-border rounded-lg px-3 py-2 mb-6">
          Personen skal også tilføjes i Cloudflare: Zero Trust → Access → Applications → admin-appen →
          Policies. Ellers kommer de ikke forbi login-siden.
        </p>

        <BrugereClient editors={editors} sites={sites} />

        <h2 className="text-lg font-bold text-ink mt-10 mb-3">Seneste handlinger</h2>
        {log.length === 0 ? (
          <p className="text-sm text-muted">Ingen endnu.</p>
        ) : (
          <ul className="bg-paper border border-border rounded-lg divide-y divide-border">
            {log.map((l) => (
              <li key={l.id} className="px-4 py-2.5 text-sm">
                <span className="font-semibold">{l.name ?? l.email}</span>{" "}
                {ACTIONS[l.action as LogAction] ?? l.action} «{l.title ?? `#${l.article_id}`}»
                <span className="text-muted"> · {l.created_at} UTC</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </main>
  );
}
