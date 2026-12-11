"use client";

import { Tab, Tabs } from "@/components/Tabs";

import { useState } from "react";
import { IconChevron } from "@/components/icons";
import Link from "next/link";
import { api } from "@/api/client";
import { displayName } from "@/api/fhir";
import type { Grant, Pool } from "@/api/types";
import { readable, useCatalog } from "@/api/useCatalog";
import { usePatients } from "@/api/usePatients";
import { usePoll } from "@/api/usePoll";
import { useAuth } from "@/auth/AuthContext";
import AppShell from "@/components/AppShell";
import { Empty, LoadState, PageHeader } from "@/components/ui";
import { fill, useI18n } from "@/i18n";
import { useFormat } from "@/i18n/format";
import { deptName, poolName } from "@/i18n/places";

function UnitBoard({ pool, here, name }: { pool: Pool; here: string | undefined; name: (id: string) => string | null }) {
  const { t, lang } = useI18n();
  const units = Object.entries(pool.units);
  const free = units.filter(([, u]) => u.state === "free").length;
  const pct = units.length ? Math.round(((units.length - free) / units.length) * 100) : 0;
  return (
    <section aria-labelledby={`${pool.pool_id}-t`} className="min-w-0">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div>
          <h2 id={`${pool.pool_id}-t`} className="text-base font-semibold">{poolName(pool.pool_id, pool.label, lang)}</h2>
          <p className="text-xs text-ink-soft">{fill(t.beds.ownedBy, { dept: deptName(pool.owner, lang) })}</p>
        </div>
        <div className="flex items-center gap-3">
          <span className="h-1.5 w-28 overflow-hidden rounded-full bg-line" aria-hidden>
            <span className={`block h-full rounded-full ${pct >= 90 ? "bg-alert" : pct >= 70 ? "bg-lamp-warn" : "bg-sign"}`} style={{ width: `${pct}%` }} />
          </span>
          <p className="num text-sm text-ink-soft">{fill(t.beds.unitsFree, { free, total: units.length })}</p>
        </div>
      </div>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6 2xl:grid-cols-8">
        {units.map(([unit, u]) => {
          const occupied = u.state === "occupied";
          const lent = u.holder && u.holder !== pool.owner;
          const pname = u.patient ? name(u.patient) : null;
          const mine = (u.holder ?? pool.owner) === here;
          return (
            <li
              key={unit}
              className={`relative flex min-h-[5.25rem] flex-col rounded-md px-3 py-2.5 transition-colors ${
                occupied ? "bg-sign text-white" : lent ? "border border-dashed border-rule bg-white/60" : "bg-white shadow-panel"
              }`}
            >
              <span className="flex items-center justify-between gap-2">
                <span className="num text-sm font-semibold">{unit}</span>
                {mine && (
                  <span title={t.beds.controlledHere} className={`text-[0.625rem] font-semibold uppercase tracking-wide ${occupied ? "text-white/75" : "text-sign"}`}>
                    {t.beds.here}
                  </span>
                )}
              </span>
              <span className={`mt-auto truncate text-xs ${occupied ? "font-medium" : "text-ink-soft"}`}>
                {occupied ? (
                  u.patient ? (
                    <Link href={`/patient/?id=${encodeURIComponent(u.patient)}`} className="underline decoration-white/40 underline-offset-2 hover:decoration-white">
                      {pname ?? t.beds.occupied}
                    </Link>
                  ) : t.beds.occupied
                ) : t.beds.free}
              </span>
              {lent && <span className={`truncate text-[0.6875rem] ${occupied ? "text-white/80" : "text-ink-soft"}`}>{fill(t.beds.reservedFor, { dept: deptName(u.holder!, lang) })}</span>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function StockTable({ pools, grants }: { pools: Pool[]; grants: Grant[] }) {
  const { t, lang } = useI18n();
  const fmt = useFormat();
  return (
    <ul className="divide-y divide-line">
      {pools.map((p) => {
        const reserved = grants.filter((g) => g.pool_id === p.pool_id).reduce((n, g) => n + g.remaining, 0);
        const total = p.quantity + reserved || 1;
        return (
          <li key={p.pool_id} className="grid gap-x-8 gap-y-2 px-4 py-3.5 md:grid-cols-[minmax(0,1fr)_minmax(16rem,24rem)]">
            <div>
              <p className="text-sm font-semibold">{poolName(p.pool_id, p.label, lang)}</p>
              <p className="text-xs text-ink-soft">{fill(t.beds.ownedBy, { dept: deptName(p.owner, lang) })}</p>
            </div>
            <div className="self-center">
              <div className="flex h-1.5 overflow-hidden rounded-full bg-line" aria-hidden>
                <span className="bg-sign" style={{ width: `${(p.quantity / total) * 100}%` }} />
                <span className="bg-lamp-warn" style={{ width: `${(reserved / total) * 100}%` }} />
              </div>
              <p className="num mt-1.5 flex flex-wrap justify-between gap-x-4 text-xs text-ink-soft">
                <span>
                  <span className="me-1.5 inline-block size-2 rounded-full bg-sign" aria-hidden />
                  {t.beds.inStore} <b className="tabular-nums">{fmt.num(p.quantity)}</b>
                </span>
                <span>
                  <span className="me-1.5 inline-block size-2 rounded-full bg-lamp-warn" aria-hidden />
                  {t.beds.reserved} <b className="tabular-nums">{fmt.num(reserved)}</b>
                </span>
              </p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function Content() {
  const { t, lang } = useI18n();
  const { user } = useAuth();
  const catalog = useCatalog();
  const allowed = readable(catalog, user?.role).has("nabd:Pool");
  const esc = usePoll(allowed ? (tok) => api.escrow(tok) : null, [allowed], 5000);
  const { byId } = usePatients(30000);
  const here = useNodeDept();

  const name = (id: string) => (byId.has(id) ? displayName(byId.get(id)!.resource) : null);
  const pools = esc.data?.pools ?? [];
  const grants = (esc.data?.grants ?? []).filter((g) => g.status === "active");
  const units = pools.filter((p) => p.kind === "units");
  const counts = pools.filter((p) => p.kind === "count");
  const [view, setView] = useState("overview");
  const departments = [...new Set(units.map((p) => p.owner))].map((owner) => {
    const boards = units.filter((p) => p.owner === owner);
    const all = boards.flatMap((p) => Object.values(p.units));
    const free = all.filter((u) => u.state === "free").length;
    return { id: "dept-" + owner, title: deptName(owner, lang), boards, free, total: all.length };
  });
  const summary = [
    ...departments.map(({ id, title, free, total }) => ({
      id,
      title,
      detail: fill(t.beds.unitsFree, { free, total }),
      occupied: total ? Math.round(((total - free) * 100) / total) : 0,
    })),
    ...(counts.length ? [{ id: "stock", title: t.beds.stock, detail: counts.length, occupied: null }] : []),
    { id: "grants", title: t.beds.grants, detail: grants.length, occupied: null },
  ];
  const label = (id: string) => poolName(id, pools.find((p) => p.pool_id === id)?.label, lang);

  return (
    <>
      <PageHeader title={t.beds.title} />
      {!catalog && <LoadState error={null} loading />}
      {catalog && !allowed && <p className="rounded-lg border border-dashed border-rule/60 px-4 py-3 text-sm">{t.beds.forbidden}</p>}
      {allowed && !esc.data && <LoadState error={esc.error} loading={esc.loading} onRetry={esc.reload} />}
      {allowed && esc.data && pools.length === 0 && <p className="rounded-lg border border-dashed border-rule/60 px-4 py-3 text-sm text-ink-soft">{t.beds.empty}</p>}

      {allowed && esc.data && pools.length > 0 && (
        <Tabs label={t.beds.title} value={view} onChange={setView}>
          <Tab id="overview" label={lang === "ar" ? "نظرة عامة" : "Vue d’ensemble"} sheet>
            <ul className="divide-y divide-line">
              {summary.map(({ id, title, detail, occupied }) => (
                <li key={id}>
                  <button
                    type="button"
                    onClick={() => setView(id)}
                    className="flex w-full items-center gap-3 px-4 py-4 text-start text-sm hover:bg-hover focus-visible:-outline-offset-2 sm:gap-5 sm:px-5"
                  >
                    <span className="me-auto font-semibold">{title}</span>
                    {occupied !== null && (
                      <span aria-hidden className="hidden h-1.5 w-1/4 overflow-hidden rounded-full bg-line sm:block">
                        <span
                          className={`block h-full rounded-full ${occupied >= 90 ? "bg-alert" : occupied >= 70 ? "bg-lamp-warn" : "bg-sign"}`}
                          style={{ width: occupied + "%" }}
                        />
                      </span>
                    )}
                    <span className="num text-end text-ink-soft sm:w-32">{detail}</span>
                    <IconChevron size={16} className="shrink-0 text-ink-faint rtl:-scale-x-100" />
                  </button>
                </li>
              ))}
            </ul>
          </Tab>
          {departments.map(({ id, title, boards }) => (
            <Tab key={id} id={id} label={title}>
              <div className="space-y-6">
                {boards.map((p) => (
                  <UnitBoard key={p.pool_id} pool={p} here={here} name={name} />
                ))}
              </div>
            </Tab>
          ))}
          {counts.length > 0 && (
            <Tab id="stock" label={t.beds.stock} sheet>
              <StockTable pools={counts} grants={grants} />
            </Tab>
          )}
          <Tab id="grants" label={t.beds.grants} sheet={grants.length > 0}>
            {grants.length === 0 ? (
              <Empty>{t.beds.noGrants}</Empty>
            ) : (
              <ul className="divide-y divide-line">
                {grants.map((g) => (
                  <li key={g.grant_id} className="px-4 py-3 text-sm">
                    <p>
                      {g.units?.length
                        ? fill(t.beds.grantUnits, { granter: deptName(g.granter, lang), holder: deptName(g.holder, lang), units: g.units.join(t.listSep) })
                        : fill(t.beds.grantQty, { granter: deptName(g.granter, lang), holder: deptName(g.holder, lang), n: g.remaining })}
                    </p>
                    <p className="text-xs text-ink-soft">
                      {label(g.pool_id)}
                      {!g.units?.length && <> · {fill(t.beds.remaining, { n: g.remaining })}</>}
                    </p>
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

/** This PC's department, from /status (cached by the status hook in the shell). */
function useNodeDept() {
  const st = usePoll(() => api.status(), [], 0);
  return st.data?.department;
}

export default function Beds() {
  return (
    <AppShell>
      <Content />
    </AppShell>
  );
}
