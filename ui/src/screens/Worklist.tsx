"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/api/client";
import { ageParts, displayName, hlcMs, refId } from "@/api/fhir";
import { usePatients } from "@/api/usePatients";
import { usePoll } from "@/api/usePoll";
import { useAuth } from "@/auth/AuthContext";
import { Tab, Tabs } from "@/components/Tabs";
import { IconClose, IconHelp } from "@/components/icons";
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
  const wl = usePoll((tok) => api.worklist(tok, true), [], 8000);
  const { byId } = usePatients();
  const name = (id: string | null) => (id ? (byId.has(refId(id)) ? displayName(byId.get(refId(id))!.resource) : t.common.unknownPatient) : undefined);

  const w = wl.data;
  const todo = (w?.to_do ?? []).filter((o) => !o.done).sort((a, b) => Number(!!b.overdue) - Number(!!a.overdue));
  const mine = (w?.my_orders ?? []).filter((o) => !o.done);
  // A request created and fulfilled here belongs to both lists. Show it once in history.
  const completed = Array.from(new Map([...(w?.to_do ?? []), ...(w?.my_orders ?? [])].filter((o) => o.done).map((o) => [o.order.ref, o])).values()).sort(
    (a, b) => (hlcMs(b.order.ordered_at) ?? 0) - (hlcMs(a.order.ordered_at) ?? 0),
  );
  // shown once per PC, until the guide is opened or the tip closed
  const [tip, setTip] = useState(false);
  useEffect(() => setTip(!localStorage.getItem("nabd.guideSeen")), []);
  const hideTip = () => {
    localStorage.setItem("nabd.guideSeen", "1");
    setTip(false);
  };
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

      {tip && (
        <div className="mb-6 flex items-center gap-3 rounded-md bg-sign-tint px-4 py-2.5 text-sm">
          <IconHelp size={18} className="shrink-0 text-sign" />
          <p className="flex-1">
            {t.work.tip}{" "}
            <Link href="/guide/" onClick={hideTip} className="font-semibold text-sign underline underline-offset-4">{t.work.tipLink}</Link>
          </p>
          <button type="button" onClick={hideTip} aria-label={t.common.close} className="grid size-7 place-items-center rounded text-ink-soft hover:bg-white/70">
            <IconClose size={16} />
          </button>
        </div>
      )}

      {!w && <LoadState error={wl.error} loading={wl.loading} onRetry={wl.reload} />}

      {w && (
        <Tabs label={t.work.title} initial={todo.length ? "todo" : mine.length ? "mine" : w.patients_here.length ? "here" : w.held.length ? "held" : "todo"}>
          {[
            { id: "todo", label: t.work.todo, rows: todo, empty: t.work.todoEmpty },
            { id: "mine", label: t.work.mine, rows: mine, empty: t.work.mineEmpty },
            { id: "completed", label: t.work.completed, rows: completed, empty: t.work.completedEmpty },
          ].map(({ id, label, rows, empty }) => (
            <Tab
              key={id}
              id={id}
              label={label}
              count={rows.length}
              sheet={rows.length > 0}
              tone={id === "todo" && rows.some((o) => o.overdue) ? "alert" : undefined}
            >
              {rows.length === 0 ? (
                <Empty>{empty}</Empty>
              ) : (
                <ul className="divide-y divide-line">
                  {rows.map((o) => (
                    <li key={o.order.ref} className="hover:bg-hover/50">
                      <OrderRow
                        o={o}
                        perspective={id === "mine" || o.performed_by !== w.department ? "requester" : "performer"}
                        patientName={name(o.order.patient)}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </Tab>
          ))}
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
                          {[age(pr?.birthDate), p.status ? (t.encounter[p.status] ?? p.status) : null, since ? fill(t.work.since, { t: fmt.ago(since) }) : null]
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
                  <li key={h.ref} className="px-4 py-3 text-sm">
                    {h.what || t.work.held}
                  </li>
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
