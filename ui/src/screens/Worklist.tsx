"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/api/client";
import { ageParts, displayName, hlcMs, refId } from "@/api/fhir";
import { usePatients } from "@/api/usePatients";
import { usePoll } from "@/api/usePoll";
import { useAuth } from "@/auth/AuthContext";
import AppShell from "@/components/AppShell";
import { Empty, LoadState, OrderRow, PageHeader, Section } from "@/components/ui";
import { IconClose, IconHelp } from "@/components/icons";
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
  const [tip, setTip] = useState(false);
  useEffect(() => setTip(!localStorage.getItem("nabd.guideSeen")), []);
  const hideTip = () => {
    localStorage.setItem("nabd.guideSeen", "1");
    setTip(false);
  };
  const wl = usePoll((tok) => api.worklist(tok, includeDone), [includeDone], 8000);
  const { byId } = usePatients();
  const name = (id: string | null) => (id ? (byId.has(refId(id)) ? displayName(byId.get(refId(id))!.resource) : t.common.unknownPatient) : undefined);

  const w = wl.data;
  const first = user?.name.replace(/\s*\(.*\)$/, "") ?? "";

  return (
    <>
      <PageHeader
        eyebrow={`${fill(t.work.hello, { name: first })} · ${fmt.longDate(Date.now())}`}
        title={t.work.title}
        intro={t.work.intro}
        aside={
          <div className="flex flex-col items-start gap-1.5 sm:items-end">
            <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-ink-soft hover:text-ink">
              <input type="checkbox" checked={includeDone} onChange={(e) => setIncludeDone(e.target.checked)} className="size-4 accent-[var(--color-sign)]" />
              {t.work.includeDone}
            </label>
            {wl.at && <p className="num text-xs text-ink-faint">{fill(t.common.updated, { t: fmt.hm(wl.at) })}</p>}
          </div>
        }
      />
      {tip && (
        <div className="arrive -mt-3 mb-6 flex items-center gap-3 rounded-md bg-sign-tint px-4 py-2.5 text-sm">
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

      {w && (
        <dl className="mb-8 grid grid-cols-2 gap-px overflow-hidden rounded-lg bg-line shadow-panel sm:grid-cols-4">
          {[
            { k: t.work.todo, v: w.to_do.filter((o) => !o.done).length, tone: "" },
            { k: t.work.lateLabel, v: w.to_do.filter((o) => o.overdue && !o.done).length, tone: "alert" },
            { k: t.work.here, v: w.patients_here.length, tone: "" },
            { k: t.work.mine, v: w.my_orders.filter((o) => !o.done).length, tone: "" },
          ].map((x) => (
            <div key={x.k} className="bg-white px-4 py-3">
              <dt className="truncate text-xs text-ink-soft">{x.k}</dt>
              <dd className={`num mt-0.5 text-2xl font-semibold ${x.tone === "alert" && x.v > 0 ? "text-alert" : x.v === 0 ? "text-ink-faint" : ""}`}>{x.v}</dd>
            </div>
          ))}
        </dl>
      )}

      {w && w.stale_departments.length > 0 && (
        <p role="status" className="mb-8 rounded-lg bg-amber-tint px-4 py-3 text-sm text-amber-ink">
          {fill(t.work.stale, { list: w.stale_departments.map((d) => deptName(d, lang)).join(t.listSep) })}
        </p>
      )}

      {!w && <LoadState error={wl.error} loading={wl.loading} onRetry={wl.reload} />}

      {w && (
        <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="flex min-w-0 flex-col gap-8">
            <Section id="todo" title={t.work.todo} count={w.to_do.length} tone={w.to_do.some((o) => o.overdue && !o.done) ? "alert" : undefined}>
              {w.to_do.length === 0 ? (
                <Empty>{t.work.todoEmpty}</Empty>
              ) : (
                <ul className="divide-y divide-line">
                  {w.to_do.map((o) => (
                    <li key={o.order.ref}>
                      <OrderRow o={o} perspective="performer" patientName={name(o.order.patient)} />
                    </li>
                  ))}
                </ul>
              )}
            </Section>

            <Section id="mine" title={t.work.mine} count={w.my_orders.length}>
              {w.my_orders.length === 0 ? (
                <Empty>{t.work.mineEmpty}</Empty>
              ) : (
                <ul className="divide-y divide-line">
                  {w.my_orders.map((o) => (
                    <li key={o.order.ref}>
                      <OrderRow o={o} perspective="requester" patientName={name(o.order.patient)} />
                    </li>
                  ))}
                </ul>
              )}
            </Section>
          </div>

          <div className="flex min-w-0 flex-col gap-8">
            <Section id="here" title={t.work.here} count={w.patients_here.length}>
              {w.patients_here.length === 0 ? (
                <Empty>{t.work.hereEmpty}</Empty>
              ) : (
                <ul className="divide-y divide-line">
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
            </Section>

            <Section id="held" title={t.work.held} count={w.held.length} help={t.work.heldHelp}>
              {w.held.length === 0 ? (
                <Empty>{t.work.heldEmpty}</Empty>
              ) : (
                <ul className="divide-y divide-line">
                  {w.held.map((h) => (
                    <li key={h.ref} className="px-4 py-3 text-sm">{h.what ?? h.ref}</li>
                  ))}
                </ul>
              )}
            </Section>
          </div>
        </div>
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
