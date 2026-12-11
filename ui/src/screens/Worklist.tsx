"use client";

import { useState } from "react";
import Link from "next/link";
import { api } from "@/api/client";
import { ageParts, displayName, hlcMs, refId } from "@/api/fhir";
import { usePatients } from "@/api/usePatients";
import { usePoll } from "@/api/usePoll";
import { useAuth } from "@/auth/AuthContext";
import { Tab, Tabs } from "@/components/Tabs";
import AppShell from "@/components/AppShell";
import { Empty, LoadState, OrderRow, PageHeader } from "@/components/ui";
import { fill, useI18n } from "@/i18n";
import { useFormat } from "@/i18n/format";
import { deptName } from "@/i18n/places";

export function useAge() {
  const { t } = useI18n();
  return (birthDate?: string) => {
    const a = ageParts(birthDate);
    return a ? fill(t.common[a.unit], { n: a.n }) : "";
  };
}

function Content() {
  const { t, lang } = useI18n();
  const fmt = useFormat();
  const { user } = useAuth();
  const age = useAge();
  const [includeDone, setIncludeDone] = useState(false);
  const wl = usePoll((tok) => api.worklist(tok, includeDone), [includeDone], 8000);
  const { byId } = usePatients();
  const name = (id: string | null) => (id ? (byId.has(refId(id)) ? displayName(byId.get(refId(id))!.resource) : t.common.unknownPatient) : undefined);

  const w = wl.data;
  const overdue = w?.to_do.filter((o) => o.overdue && !o.done).length ?? 0;
  const completedFilter = (
    <label className="ms-auto inline-flex min-h-9 cursor-pointer items-center gap-2 text-xs text-ink-soft hover:text-ink">
      <input type="checkbox" checked={includeDone} onChange={(e) => setIncludeDone(e.target.checked)} className="size-4 accent-[var(--color-sign)]" />
      {t.work.includeDone}
    </label>
  );
  const first = user?.name.replace(/\s*\(.*\)$/, "") ?? "";

  return (
    <>
      <PageHeader
        eyebrow={`${fill(t.work.hello, { name: first })} · ${fmt.longDate(Date.now())}`}
        title={t.work.title}
        aside={wl.at && <p className="num text-xs text-ink-faint">{fill(t.common.updated, { t: fmt.hm(wl.at) })}</p>}
      />
      {w && w.stale_departments.length > 0 && (
        <p role="status" className="mb-8 rounded-lg bg-amber-tint px-4 py-3 text-sm text-amber-ink">
          {fill(t.work.stale, { list: w.stale_departments.map((d) => deptName(d, lang)).join(t.listSep) })}
        </p>
      )}

      {!w && <LoadState error={wl.error} loading={wl.loading} onRetry={wl.reload} />}

      {w && (
        <Tabs label={t.work.title} initial={w.to_do.length ? "todo" : w.my_orders.length ? "mine" : w.patients_here.length ? "here" : w.held.length ? "held" : "todo"}>
          <Tab id="todo" label={t.work.todo} count={w.to_do.length} tone={overdue ? "alert" : undefined}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              {overdue > 0 && <span className="num text-sm font-semibold text-alert">{t.work.lateLabel} · {overdue}</span>}
              {completedFilter}
            </div>
            {w.to_do.length === 0 ? (
              <Empty>{t.work.todoEmpty}</Empty>
            ) : (
              <ul className="divide-y divide-line overflow-hidden rounded-lg bg-white shadow-panel">
                {[...w.to_do].sort((a, b) => Number(!!b.overdue) - Number(!!a.overdue)).map((o) => (
                  <li key={o.order.ref}>
                    <OrderRow o={o} perspective="performer" patientName={name(o.order.patient)} />
                  </li>
                ))}
              </ul>
            )}
          </Tab>
          <Tab id="mine" label={t.work.mine} count={w.my_orders.length}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              {completedFilter}
            </div>
            {w.my_orders.length === 0 ? (
              <Empty>{t.work.mineEmpty}</Empty>
            ) : (
              <ul className="divide-y divide-line overflow-hidden rounded-lg bg-white shadow-panel">
                {w.my_orders.map((o) => (
                  <li key={o.order.ref}>
                    <OrderRow o={o} perspective="requester" patientName={name(o.order.patient)} />
                  </li>
                ))}
              </ul>
            )}
          </Tab>
          <Tab id="here" label={t.work.here} count={w.patients_here.length}>
            {w.patients_here.length === 0 ? (
              <Empty>{t.work.hereEmpty}</Empty>
            ) : (
              <ul className="divide-y divide-line overflow-hidden rounded-lg bg-white shadow-panel">
                {w.patients_here.map((p) => {
                  const pid = refId(p.patient);
                  const pr = byId.get(pid)?.resource;
                  const since = hlcMs(p.since);
                  return (
                    <li key={p.encounter}>
                      <Link href={`/patient/?id=${encodeURIComponent(pid)}`} className="block px-4 py-3 transition-colors hover:bg-hover">
                        <span className="block text-sm font-semibold">{pr ? displayName(pr) : t.common.unknownPatient}</span>
                        <span className="block text-xs text-ink-soft">
                          {[age(pr?.birthDate), p.status ? t.encounter[p.status] ?? p.status : null, since ? fill(t.work.since, { t: fmt.ago(since) }) : null]
                            .filter(Boolean)
                            .join(t.listSep)}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </Tab>
          <Tab id="held" label={t.work.held} count={w.held.length} tone="warn">
            {w.held.length === 0 ? (
              <Empty>{t.work.heldEmpty}</Empty>
            ) : (
              <ul className="divide-y divide-line overflow-hidden rounded-lg bg-white shadow-panel">
                {w.held.map((h) => (
                  <li key={h.ref} className="px-4 py-3 text-sm">{h.what ?? h.ref}</li>
                ))}
              </ul>
            )}
          </Tab>
        </Tabs>
      )}
    </>
  );
}

export default function Worklist() {
  return (
    <AppShell>
      <Content />
    </AppShell>
  );
}
