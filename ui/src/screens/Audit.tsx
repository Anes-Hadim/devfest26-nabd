"use client";

import { useMemo, useState } from "react";
import { api } from "@/api/client";
import type { AuditRow } from "@/api/types";
import { usePoll } from "@/api/usePoll";
import DetailRow from "@/components/DetailRow";
import AppShell from "@/components/AppShell";
import { Empty, LoadState, PageHeader, Tag } from "@/components/ui";
import { fill, useI18n } from "@/i18n";
import { useFormat } from "@/i18n/format";
import { opLabel, typeLabel } from "@/i18n/operations";
import { DEPARTMENT_NAMES, deptName } from "@/i18n/places";

const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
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
      <PageHeader
        title={t.audit.title}
        aside={
          v && (
            <p
              role={v.ok ? "status" : "alert"}
              className={`flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium ${v.ok ? "bg-sign-tint text-sign" : "bg-alert text-white"}`}
            >
              <svg
                aria-hidden
                width="17"
                height="17"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                {v.ok ? (
                  <path d="M20 6 9 17l-5-5" />
                ) : (
                  <path d="M12 8v5m0 3.5v.5M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
                )}
              </svg>
              {v.ok ? fill(t.audit.intact, { n: fmt.num(v.checked) }) : fill(t.audit.broken, { n: v.broken_at ?? "?" })}
            </p>
          )
        }
      />

      <div className="mb-5 flex flex-wrap items-center gap-x-6 gap-y-4">
        <div className="w-full max-w-sm">
          <label htmlFor="aq" className="sr-only">
            {t.audit.search}
          </label>
          <input
            id="aq"
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t.audit.searchHint}
            className="h-10 w-full rounded-md border border-rule bg-white outline-none transition-[border-color,box-shadow] placeholder:text-ink-faint focus:border-sign focus:shadow-[0_0_0_3px_color-mix(in_oklch,var(--color-sign)_18%,transparent)] px-3 text-base"
          />
        </div>
        <fieldset className="flex rounded-md bg-line/70 p-0.5">
          <legend className="sr-only">{t.audit.colOutcome}</legend>
          {[false, true].map((d) => (
            <label
              key={String(d)}
              className={`cursor-pointer rounded px-3 py-1.5 text-sm has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-sign ${onlyDenied === d ? "bg-white font-semibold text-ink shadow-panel" : "text-ink"}`}
            >
              <input type="radio" name="outcome" className="sr-only" checked={onlyDenied === d} onChange={() => setOnlyDenied(d)} />
              {d ? t.audit.filterDenied : t.audit.filterAll}
            </label>
          ))}
        </fieldset>
        <label className="flex items-center gap-2 text-sm text-ink-soft">
          {t.audit.show}
          <select
            value={limit}
            onChange={(e) => setLimit(Number(e.target.value))}
            className="h-9 rounded-md border border-rule bg-white outline-none transition-[border-color,box-shadow] placeholder:text-ink-faint focus:border-sign focus:shadow-[0_0_0_3px_color-mix(in_oklch,var(--color-sign)_18%,transparent)] px-2 text-sm text-ink"
          >
            {[100, 200, 500, 1000].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
      </div>

      {!audit.data && <LoadState error={audit.error} loading={audit.loading} onRetry={audit.reload} />}

      {audit.data && (
        <div className="overflow-x-auto rounded-lg bg-white shadow-panel">
          {rows.length === 0 ? (
            <Empty>{t.audit.empty}</Empty>
          ) : (
            <ul className="divide-y divide-line">
              {rows.map((r) => {
                const o = outcomeOf(r.outcome);
                const ms = r.ts * 1000;
                const title = action(r.action);
                const role = t.roles[r.role] ?? r.role;
                return (
                  <DetailRow
                    key={r.seq}
                    title={title}
                    subtitle={
                      <>
                        {role} · <span className="num">{new Date(ms).toDateString() === today ? fmt.time(ms) : fmt.dateTime(ms)}</span>
                      </>
                    }
                    summary={o !== "ok" && <Tag tone={o === "denied" ? "alert" : "warn"}>{t.audit[o]}</Tag>}
                  >
                    <dl className="grid grid-cols-[minmax(5rem,max-content)_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
                      <dt className="text-ink-soft">{t.audit.colTime}</dt>
                      <dd className="num">{fmt.dateTime(ms)}</dd>
                      <dt className="text-ink-soft">{t.audit.colWho}</dt>
                      <dd>
                        {role} · <bdi dir="ltr">{r.user_id}</bdi>
                      </dd>
                      <dt className="text-ink-soft">{t.audit.colTarget}</dt>
                      <dd className="break-all">{target(r.target)}</dd>
                      <dt className="text-ink-soft">{t.audit.colOutcome}</dt>
                      <dd>
                        <Tag tone={o === "denied" ? "alert" : o === "rejected" ? "warn" : "ok"}>{t.audit[o]}</Tag>
                      </dd>
                    </dl>
                    <details className="mt-4 border-t border-line pt-2 text-sm">
                      <summary className="cursor-pointer py-1 font-medium text-sign">{t.audit.details}</summary>
                      <dl className="mt-2 space-y-2">
                        <div>
                          <dt className="text-xs text-ink-soft">#</dt>
                          <dd className="num">{r.seq}</dd>
                        </div>
                        {[
                          [t.audit.hash, r.hash],
                          [t.audit.prevHash, r.prev_hash],
                          [t.audit.colOutcome, r.outcome],
                        ].map(([label, value]) => (
                          <div key={label}>
                            <dt className="text-xs text-ink-soft">{label}</dt>
                            <dd className="num break-all">
                              <bdi dir="ltr">{value}</bdi>
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </details>
                  </DetailRow>
                );
              })}
            </ul>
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
