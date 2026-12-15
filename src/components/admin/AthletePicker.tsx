"use client";

import { useId, useMemo, useState } from "react";
import { athleteLabel, searchAthletes, type AthleteOption } from "@/lib/athlete-search";

const inputClass =
  "w-full px-3 py-2.5 border border-border rounded-lg bg-paper text-ink text-sm placeholder:text-muted focus:outline-none focus:border-flag-blue";

/**
 * Type-to-search over the site's athletes (replaces a <select> of ~3,000 rows).
 * The list is filtered in the browser; see athlete-search.ts.
 */
function SearchBox({
  options,
  exclude,
  onPick,
  placeholder,
}: {
  options: AthleteOption[];
  exclude: number[];
  onPick: (o: AthleteOption) => void;
  placeholder: string;
}) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const listId = useId();
  const hits = useMemo(() => searchAthletes(options, query, { exclude }), [options, query, exclude]);
  const open = query.trim().length > 0;

  function pick(o: AthleteOption) {
    onPick(o);
    setQuery("");
    setActive(0);
  }

  return (
    <div className="relative">
      <input
        type="search"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        value={query}
        onChange={(e) => { setQuery(e.target.value); setActive(0); }}
        onKeyDown={(e) => {
          if (!open) return;
          if (e.key === "ArrowDown") { e.preventDefault(); setActive((i) => Math.min(i + 1, hits.length - 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
          else if (e.key === "Enter") { e.preventDefault(); if (hits[active]) pick(hits[active]); }
          else if (e.key === "Escape") { setQuery(""); }
        }}
        placeholder={placeholder}
        className={inputClass}
      />
      {open && (
        <ul
          id={listId}
          role="listbox"
          className="absolute z-20 mt-1 w-full max-h-72 overflow-auto rounded-lg border border-border bg-paper shadow-lg"
        >
          {hits.length === 0 ? (
            <li className="px-3 py-2 text-sm text-muted">Ingen atleter matcher «{query.trim()}»</li>
          ) : (
            hits.map((o, i) => (
              <li
                key={o.id}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => { e.preventDefault(); pick(o); }}
                onMouseEnter={() => setActive(i)}
                className={`px-3 py-2 text-sm cursor-pointer ${i === active ? "bg-surface text-ink" : "text-ink"}`}
              >
                <span className="font-semibold">{o.name}</span>
                <span className="text-muted"> — {o.sport}, {o.university}</span>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}

function Chip({ option, onRemove }: { option: AthleteOption; onRemove: () => void }) {
  return (
    <span className="inline-flex items-center gap-2 rounded-full border border-border bg-surface px-3 py-1 text-sm text-ink">
      {athleteLabel(option)}
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Fjern ${option.name}`}
        className="text-muted hover:text-flag-red"
      >
        ×
      </button>
    </span>
  );
}

/** One athlete (the article's subject), or none. */
export function AthletePicker({
  options,
  value,
  onChange,
  exclude = [],
}: {
  options: AthleteOption[];
  value: AthleteOption | null;
  onChange: (o: AthleteOption | null) => void;
  exclude?: number[];
}) {
  if (value) {
    return (
      <div>
        <Chip option={value} onRemove={() => onChange(null)} />
      </div>
    );
  }
  return (
    <SearchBox
      options={options}
      exclude={exclude}
      onPick={onChange}
      placeholder="Søg på navn, skole eller sport … (tom = ingen atlet)"
    />
  );
}

/** Any number of athletes (everyone else the article names). */
export function AthleteMultiPicker({
  options,
  value,
  onChange,
  exclude = [],
}: {
  options: AthleteOption[];
  value: AthleteOption[];
  onChange: (v: AthleteOption[]) => void;
  exclude?: number[];
}) {
  const taken = useMemo(() => [...exclude, ...value.map((v) => v.id)], [exclude, value]);
  return (
    <div className="flex flex-col gap-2">
      {value.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {value.map((o) => (
            <Chip key={o.id} option={o} onRemove={() => onChange(value.filter((v) => v.id !== o.id))} />
          ))}
        </div>
      )}
      <SearchBox
        options={options}
        exclude={taken}
        onPick={(o) => onChange([...value, o])}
        placeholder="Tilføj en atlet mere …"
      />
    </div>
  );
}
