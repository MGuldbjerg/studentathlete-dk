"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { EditorRow } from "@/lib/admin-users";

export function BrugereClient({ editors, sites }: {
  editors: EditorRow[];
  sites: { code: string; brand: string }[];
}) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [country, setCountry] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(body: Record<string, string>): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/bruger", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setError(data.error ?? "Noget gik galt");
        return false;
      }
      router.refresh();
      return true;
    } catch {
      setError("Netværksfejl — prøv igen");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (await send({ action: "add", email, name, country })) {
      setEmail("");
      setName("");
      setCountry("");
    }
  }

  function remove(u: EditorRow) {
    if (confirm(`Fjern adgangen for ${u.name ?? u.email}?`)) void send({ action: "remove", email: u.email });
  }

  const siteName = (code: string | null) =>
    code === null ? "Alle sites" : sites.find((s) => s.code === code)?.brand ?? code;
  const input =
    "w-full mt-1 px-3 py-2.5 border border-border rounded-lg bg-paper text-ink text-sm focus:outline-none focus:border-flag-blue";

  return (
    <>
      {editors.length > 0 && (
        <ul className="bg-paper border border-border rounded-lg divide-y divide-border mb-6">
          {editors.map((u) => (
            <li key={u.email} className="px-4 py-3 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-ink truncate">{u.name ?? u.email}</p>
                <p className="text-xs text-muted truncate">
                  {u.name ? `${u.email} · ` : ""}{siteName(u.country)}
                </p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => remove(u)}
                className="text-sm font-medium text-flag-red hover:underline disabled:opacity-50 shrink-0"
              >
                Fjern adgang
              </button>
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={add} className="flex flex-col gap-3">
        <h2 className="text-lg font-bold text-ink">Tilføj redaktør</h2>
        <label className="text-xs font-semibold text-muted">
          E-mail
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={input} />
        </label>
        <label className="text-xs font-semibold text-muted">
          Navn
          <input type="text" value={name} onChange={(e) => setName(e.target.value)} className={input} />
        </label>
        <label className="text-xs font-semibold text-muted">
          Site
          <select required value={country} onChange={(e) => setCountry(e.target.value)} className={input}>
            <option value="" disabled>Vælg…</option>
            {sites.map((s) => (
              <option key={s.code} value={s.code}>{s.brand}</option>
            ))}
            <option value="ALL">Alle sites</option>
          </select>
        </label>
        {error && <p className="text-sm text-flag-red">{error}</p>}
        <button
          type="submit"
          disabled={busy}
          className="py-3 rounded-lg font-semibold text-white disabled:opacity-50"
          style={{ backgroundColor: "#00205B" }}
        >
          {busy ? "Gemmer…" : "Giv adgang"}
        </button>
      </form>
    </>
  );
}
