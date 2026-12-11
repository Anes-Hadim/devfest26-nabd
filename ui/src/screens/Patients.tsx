"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { displayName, identifier, maskNin, names, updatedMs } from "@/api/fhir";
import { usePatients } from "@/api/usePatients";
import AppShell from "@/components/AppShell";
import { Empty, LoadState, PageHeader } from "@/components/ui";
import { fill, useI18n } from "@/i18n";
import { useFormat } from "@/i18n/format";
import { deptName } from "@/i18n/places";
import { useAge } from "@/screens/Worklist";

/** Accents and case do not matter when searching: "benali" finds "Benali", "medjber" finds "Medjbèr". */
const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

function Content() {
  const { t, lang } = useI18n();
  const fmt = useFormat();
  const age = useAge();
  const { data, error, loading, reload } = usePatients(20000);
  const [q, setQ] = useState("");

  const rows = useMemo(() => {
    const items = [...(data?.items ?? [])].sort((a, b) => (updatedMs(b.resource) ?? 0) - (updatedMs(a.resource) ?? 0));
    const needle = fold(q.trim());
    if (!needle) return items;
    return items.filter(({ resource: p }) => {
      const { family, given } = names(p);
      const hay = fold([family, given, `${given} ${family}`, p.id, ...(p.identifier ?? []).map((i) => i.value)].join(" "));
      return needle.split(/\s+/).every((w) => hay.includes(w));
    });
  }, [data, q]);

  const sex = (g?: string) => (g === "male" ? t.common.male : g === "female" ? t.common.female : g ? t.common.other : "");
  const total = data?.items.length ?? 0;

  return (
    <>
      <PageHeader title={t.patients.title} intro={t.patients.intro} />

      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="w-full max-w-md">
          <label htmlFor="q" className="mb-1.5 block text-base font-bold">{t.patients.search}</label>
          <div className="relative">
            <svg aria-hidden width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="pointer-events-none absolute inset-y-0 start-3.5 my-auto text-ink-soft">
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
            <input
              id="q"
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t.patients.searchHint}
              autoComplete="off"
              className="h-12 w-full rounded-md border-2 border-rule bg-white pe-3.5 ps-11 text-lg placeholder:text-base placeholder:text-ink-soft/80 focus:border-sign"
            />
          </div>
        </div>
        {data && (
          <p className="text-base text-ink-soft" aria-live="polite">
            {rows.length === 1 ? t.patients.countOne : fill(t.patients.count, { n: rows.length })}
          </p>
        )}
      </div>

      {!data && <LoadState error={error} loading={loading} onRetry={reload} />}

      {data && (
        <div className="overflow-hidden rounded-lg border border-line bg-white">
          {rows.length === 0 ? (
            <Empty>{total === 0 ? t.patients.empty : fill(t.patients.none, { q })}</Empty>
          ) : (
            <table className="w-full text-start text-base">
              <thead className="border-b border-line text-sm text-ink-soft">
                <tr>
                  <th scope="col" className="px-5 py-3 text-start font-normal">{t.patients.colName}</th>
                  <th scope="col" className="px-3 py-3 text-start font-normal">{t.patients.colAge}</th>
                  <th scope="col" className="hidden px-3 py-3 text-start font-normal md:table-cell">{t.patients.colBorn}</th>
                  <th scope="col" className="hidden px-3 py-3 text-start font-normal lg:table-cell">{t.patients.colNin}</th>
                  <th scope="col" className="hidden px-3 py-3 text-start font-normal lg:table-cell">{t.patients.colOwner}</th>
                  <th scope="col" className="px-5 py-3 text-end font-normal">{t.patients.colUpdated}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map(({ resource: p, freshness: f }) => {
                  const up = updatedMs(p);
                  return (
                    <tr key={p.id} className="group relative hover:bg-tile/60">
                      <td className="px-5 py-3.5">
                        <Link href={`/patient/?id=${encodeURIComponent(p.id)}`} className="font-bold after:absolute after:inset-0 group-hover:text-sign">
                          {displayName(p)}
                        </Link>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3.5 text-ink-soft">{[age(p.birthDate), sex(p.gender)].filter(Boolean).join(t.listSep)}</td>
                      <td className="hidden px-3 py-3.5 tabular-nums text-ink-soft md:table-cell">{p.birthDate ? fmt.date(p.birthDate) : ""}</td>
                      <td dir="ltr" className="hidden px-3 py-3.5 text-start tabular-nums text-ink-soft lg:table-cell">{maskNin(identifier(p, "urn:dz:nin"))}</td>
                      <td className={`hidden px-3 py-3.5 lg:table-cell ${f.stale ? "font-bold text-amber-ink" : "text-ink-soft"}`}>{deptName(f.owner, lang)}</td>
                      <td className="whitespace-nowrap px-5 py-3.5 text-end text-sm text-ink-soft">{up ? fmt.ago(up) : ""}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}
    </>
  );
}

export default function Patients() {
  return (
    <AppShell>
      <Content />
    </AppShell>
  );
}
