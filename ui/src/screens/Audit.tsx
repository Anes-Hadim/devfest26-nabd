"use client";

import { useMemo, useState } from "react";
import { api } from "@/api/client";
import type { AuditRow } from "@/api/types";
import { usePoll } from "@/api/usePoll";
import AppShell from "@/components/AppShell";
import { Empty, LoadState, PageHeader } from "@/components/ui";
import { fill, useI18n } from "@/i18n";
import { useFormat } from "@/i18n/format";
import { opLabel, typeLabel } from "@/i18n/operations";
import { DEPARTMENT_NAMES, deptName } from "@/i18n/places";

const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const short = (h: string) => `${h.slice(0, 4)}…${h.slice(-4)}`;
type Outcome = "ok" | "denied" | "rejected";
const outcomeOf = (o: string): Outcome => (o.startsWith("denied") ? "denied" : o.startsWith("rejected") ? "rejected" : "ok");

function Content() {
  const { t, lang } = useI18n();
  const fmt = useFormat();
  const [limit, setLimit] = useState(200);
  const [onlyDenied, setOnlyDenied] = useState(false);
  const [q, setQ] = useState("");
  const audit = usePoll((tok) => api.audit(tok, limit), [limit], 5000);

  const action = (a: string) => {
    const [kind, rest] = a.split(/:(.*)/s);
    const base = t.audit.actions[kind] ?? kind;
    return rest ? `${base} : ${opLabel(rest, lang)}` : base;
  };
  // "Patient/H-A-pat-1" -> "Identité H-A-pat-1"; "Observation?patient=None" -> "Observation"
  const target = (s: string) => {
    const search = /^([A-Za-z:]+)\?patient=(.*)$/.exec(s);
    if (search) return `${typeLabel(search[1], lang)}${search[2] && search[2] !== "None" ? ` ${search[2]}` : ""}`;
    const [type, rest] = s.split("/");
    if (rest !== undefined && /^[A-Z]/.test(type)) return `${typeLabel(type, lang)} ${rest}`;
    return s.split(":")[0] === s ? deptOr(s) : s;
  };
  const deptOr = (s: string) => (DEPARTMENT_NAMES[s] ? deptName(s, lang) : s);

  const rows = useMemo(() => {
    let items: AuditRow[] = audit.data?.items ?? [];
    if (onlyDenied) items = items.filter((r) => outcomeOf(r.outcome) !== "ok");
    const n = fold(q.trim());
    if (n) items = items.filter((r) => fold([r.user_id, r.role, r.action, action(r.action), r.target, t.roles[r.role] ?? ""].join(" ")).includes(n));
    return items;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audit.data, onlyDenied, q, lang]);

  const v = audit.data?.verify;
  const today = new Date().toDateString();

  return (
    <>
      <PageHeader title={t.audit.title} intro={t.audit.intro} />

      {v && (
        <p
          role={v.ok ? "status" : "alert"}
          className={`mb-8 flex items-center gap-3 rounded-lg px-5 py-4 text-lg font-bold ${v.ok ? "bg-[#e6f0eb] text-sign" : "bg-alert text-white"}`}
        >
          <svg aria-hidden width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            {v.ok ? <path d="M20 6 9 17l-5-5" /> : <path d="M12 8v5m0 3.5v.5M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />}
          </svg>
          {v.ok ? fill(t.audit.intact, { n: fmt.num(v.checked) }) : fill(t.audit.broken, { n: v.broken_at ?? "?" })}
        </p>
      )}

      <div className="mb-5 flex flex-wrap items-end gap-x-6 gap-y-4">
        <div className="w-full max-w-sm">
          <label htmlFor="aq" className="mb-1.5 block text-base font-bold">{t.audit.search}</label>
          <input id="aq" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.audit.searchHint}
            className="h-11 w-full rounded-md border-2 border-rule bg-white px-3.5 text-base placeholder:text-ink-soft/80 focus:border-sign" />
        </div>
        <fieldset className="flex rounded-md border-2 border-rule bg-white p-0.5">
          <legend className="sr-only">{t.audit.colOutcome}</legend>
          {[false, true].map((d) => (
            <label key={String(d)} className={`cursor-pointer rounded px-4 py-2 text-base has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-sign ${onlyDenied === d ? "bg-sign font-bold text-white" : "text-ink"}`}>
              <input type="radio" name="outcome" className="sr-only" checked={onlyDenied === d} onChange={() => setOnlyDenied(d)} />
              {d ? t.audit.filterDenied : t.audit.filterAll}
            </label>
          ))}
        </fieldset>
        <label className="flex items-center gap-2 text-base">
          {t.audit.show}
          <select value={limit} onChange={(e) => setLimit(Number(e.target.value))} className="h-11 rounded-md border-2 border-rule bg-white px-2 focus:border-sign">
            {[100, 200, 500, 1000].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
      </div>

      {!audit.data && <LoadState error={audit.error} loading={audit.loading} onRetry={audit.reload} />}

      {audit.data && (
        <div className="overflow-x-auto rounded-lg border border-line bg-white">
          {rows.length === 0 ? (
            <Empty>{t.audit.empty}</Empty>
          ) : (
            <table className="w-full min-w-[46rem] text-base">
              <thead className="border-b border-line text-sm text-ink-soft">
                <tr>
                  <th scope="col" className="px-5 py-3 text-start font-normal">{t.audit.colTime}</th>
                  <th scope="col" className="px-3 py-3 text-start font-normal">{t.audit.colWho}</th>
                  <th scope="col" className="px-3 py-3 text-start font-normal">{t.audit.colAction}</th>
                  <th scope="col" className="px-3 py-3 text-start font-normal">{t.audit.colTarget}</th>
                  <th scope="col" className="px-3 py-3 text-start font-normal">{t.audit.colOutcome}</th>
                  <th scope="col" className="hidden px-5 py-3 text-end font-normal xl:table-cell">#</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((r) => {
                  const o = outcomeOf(r.outcome);
                  const ms = r.ts * 1000;
                  return (
                    <tr key={r.seq} className={o === "denied" ? "bg-[#fbeceb]" : o === "rejected" ? "bg-[#fbf1dc]" : ""}>
                      <td className="whitespace-nowrap px-5 py-3 tabular-nums text-ink-soft">
                        {new Date(ms).toDateString() === today ? fmt.time(ms) : fmt.dateTime(ms)}
                      </td>
                      <td className="px-3 py-3">
                        <span className="block font-bold">{t.roles[r.role] ?? r.role}</span>
                        <span dir="ltr" className="block text-sm text-ink-soft">{r.user_id}</span>
                      </td>
                      <td className="px-3 py-3">{action(r.action)}</td>
                      <td className="max-w-[18rem] truncate px-3 py-3 text-sm text-ink-soft" title={r.target}>{target(r.target)}</td>
                      <td className="whitespace-nowrap px-3 py-3">
                        <span className={o === "ok" ? "text-ink-soft" : o === "denied" ? "font-bold text-alert" : "font-bold text-amber-ink"}>
                          {t.audit[o]}
                        </span>
                      </td>
                      <td className="hidden px-5 py-3 text-end text-sm tabular-nums text-ink-soft xl:table-cell" title={r.hash}>
                        {r.seq} <span dir="ltr">{short(r.hash)}</span>
                      </td>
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

export default function Audit() {
  return (
    <AppShell>
      <Content />
    </AppShell>
  );
}
