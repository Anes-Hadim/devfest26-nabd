"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ageParts, displayName, identifier, maskNin, names, updatedMs } from "@/api/fhir";
import { usePatients } from "@/api/usePatients";
import PatientDirectory from "@/components/Duplicates";
import AppShell from "@/components/AppShell";
import { Empty, LoadState, PageHeader } from "@/components/ui";
import { fill, useI18n } from "@/i18n";
import { useFormat } from "@/i18n/format";
import { deptName } from "@/i18n/places";

/** Accents and case do not matter when searching: "benali" finds "Benali", "medjber" finds "Medjbèr". */
const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

function Content() {
  const { t, lang } = useI18n();
  const fmt = useFormat();
  const { data, error, loading, reload, byId } = usePatients(20000);
  const [q, setQ] = useState("");

  const rows = useMemo(() => {
    // a record merged into another one is reached through that one
    const items = [...(data?.items ?? [])].filter((it) => it.resource.active !== false).sort((a, b) => (updatedMs(b.resource) ?? 0) - (updatedMs(a.resource) ?? 0));
    const needle = fold(q.trim());
    if (!needle) return items;
    return items.filter(({ resource: p }) => {
      const { family, given } = names(p);
      const hay = fold([family, given, `${given} ${family}`, p.id, ...(p.identifier ?? []).map((i) => i.value)].join(" "));
      return needle.split(/\s+/).every((w) => hay.includes(w));
    });
  }, [data, q]);

  const sex = (g?: string) => (g === "male" ? t.common.male : g === "female" ? t.common.female : g ? t.common.other : "");
  const total = data?.items.filter((it) => it.resource.active !== false).length ?? 0;

  return (
    <>
      <PageHeader title={t.patients.title} />
      <PatientDirectory byId={byId}>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
          <div className="w-full max-w-md">
            <label htmlFor="q" className="sr-only">
              {t.patients.search}
            </label>
            <div className="relative">
              <svg
                aria-hidden
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                className="pointer-events-none absolute inset-y-0 start-3 my-auto text-ink-faint"
              >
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
                className="h-10 w-full rounded-md border border-rule bg-white outline-none transition-[border-color,box-shadow] placeholder:text-ink-faint focus:border-sign focus:shadow-[0_0_0_3px_color-mix(in_oklch,var(--color-sign)_18%,transparent)] pe-3 ps-10 text-base"
              />
            </div>
          </div>
          {data && (
            <p className="num text-sm text-ink-soft" aria-live="polite">
              {rows.length === 1 ? t.patients.countOne : fill(t.patients.count, { n: rows.length })}
            </p>
          )}
        </div>

        {!data && <LoadState error={error} loading={loading} onRetry={reload} />}

        {data && (
          <div className="overflow-hidden rounded-lg bg-white shadow-panel">
            {rows.length === 0 ? (
              <Empty>{total === 0 ? t.patients.empty : fill(t.patients.none, { q })}</Empty>
            ) : (
              <table className="w-full text-start text-sm">
                <thead className="border-b border-line text-xs text-ink-soft">
                  <tr>
                    <th scope="col" className="px-5 py-3 text-start font-normal">
                      {t.patients.colName}
                    </th>
                    <th scope="col" className="px-3 py-3 text-start font-normal">
                      {t.patients.colAge}
                    </th>
                    <th scope="col" className="px-3 py-3 text-start font-normal">
                      {t.patients.colSex}
                    </th>
                    <th scope="col" className="hidden px-3 py-3 text-start font-normal md:table-cell">
                      {t.patients.colBorn}
                    </th>
                    <th scope="col" className="hidden px-3 py-3 text-start font-normal lg:table-cell">
                      {t.patients.colNin}
                    </th>
                    <th scope="col" className="hidden px-3 py-3 text-start font-normal lg:table-cell">
                      {t.patients.colOwner}
                    </th>
                    <th scope="col" className="hidden px-5 py-3 text-end font-normal sm:table-cell">
                      {t.patients.colUpdated}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {rows.map(({ resource: p, freshness: f }) => {
                    const up = updatedMs(p);
                    const age = ageParts(p.birthDate);
                    return (
                      <tr key={p.id} className="group relative transition-colors hover:bg-hover">
                        <td className="px-5 py-3.5">
                          <Link href={`/patient/?id=${encodeURIComponent(p.id)}`} className="font-semibold after:absolute after:inset-0 group-hover:text-sign">
                            {displayName(p)}
                          </Link>
                        </td>
                        <td className="num whitespace-nowrap px-3 py-3.5 text-ink-soft">
                          {age ? age.unit === "years" ? age.n : fill(t.common[age.unit], { n: age.n }) : "—"}
                        </td>
                        <td className="px-3 py-3.5 text-ink-soft">{sex(p.gender) || "—"}</td>
                        <td className="hidden px-3 py-3.5 tabular-nums text-ink-soft md:table-cell">{p.birthDate ? fmt.date(p.birthDate) : ""}</td>
                        <td dir="ltr" className="hidden px-3 py-3.5 text-start tabular-nums text-ink-soft lg:table-cell">
                          {maskNin(identifier(p, "urn:dz:nin"))}
                        </td>
                        <td className={`hidden px-3 py-3.5 lg:table-cell ${f.stale ? "font-semibold text-amber-ink" : "text-ink-soft"}`}>
                          {deptName(f.owner, lang)}
                        </td>
                        <td className="num hidden whitespace-nowrap px-5 py-3.5 text-end text-xs text-ink-soft sm:table-cell">{up ? fmt.ago(up) : ""}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}
      </PatientDirectory>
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
