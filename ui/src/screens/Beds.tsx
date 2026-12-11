"use client";

import Link from "next/link";
import { api } from "@/api/client";
import { displayName } from "@/api/fhir";
import type { Grant, Pool } from "@/api/types";
import { readable, useCatalog } from "@/api/useCatalog";
import { usePatients } from "@/api/usePatients";
import { usePoll } from "@/api/usePoll";
import { useAuth } from "@/auth/AuthContext";
import AppShell from "@/components/AppShell";
import { Empty, LoadState, PageHeader, Section } from "@/components/ui";
import { fill, useI18n } from "@/i18n";
import { useFormat } from "@/i18n/format";
import { deptName } from "@/i18n/places";

function UnitBoard({ pool, here, name }: { pool: Pool; here: string | undefined; name: (id: string) => string | null }) {
  const { t, lang } = useI18n();
  const units = Object.entries(pool.units);
  const free = units.filter(([, u]) => u.state === "free").length;
  return (
    <Section
      id={pool.pool_id}
      title={pool.label ?? pool.pool_id}
      sheet={false}
      action={<p className="text-base text-ink-soft">{fill(t.beds.unitsFree, { free, total: units.length })}</p>}
    >
      <p className="-mt-2 mb-3 text-sm text-ink-soft">{fill(t.beds.ownedBy, { dept: deptName(pool.owner, lang) })}</p>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6">
        {units.map(([unit, u]) => {
          const occupied = u.state === "occupied";
          const lent = u.holder && u.holder !== pool.owner;
          const pname = u.patient ? name(u.patient) : null;
          const mine = (u.holder ?? pool.owner) === here;
          return (
            <li
              key={unit}
              className={`flex min-h-[6.5rem] flex-col rounded-md border-2 px-3.5 py-3 ${
                occupied ? "border-sign/25 bg-[#e6f0eb]" : lent ? "border-dashed border-rule/60 bg-white" : "border-line bg-white"
              }`}
            >
              <span className="flex items-baseline justify-between gap-2">
                <span className="text-base font-bold">{unit}</span>
                {mine && <span aria-hidden className="inline-block size-2 rounded-full bg-sign" />}
              </span>
              <span className={`mt-auto text-sm ${occupied ? "font-bold text-ink" : "text-ink-soft"}`}>
                {occupied ? (
                  u.patient ? (
                    <Link href={`/patient/?id=${encodeURIComponent(u.patient)}`} className="underline decoration-sign/30 underline-offset-4 hover:decoration-sign">
                      {pname ?? t.beds.occupied}
                    </Link>
                  ) : t.beds.occupied
                ) : t.beds.free}
              </span>
              {lent && <span className="text-sm text-ink-soft">{fill(t.beds.reservedFor, { dept: deptName(u.holder!, lang) })}</span>}
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

function StockTable({ pools, grants }: { pools: Pool[]; grants: Grant[] }) {
  const { t, lang } = useI18n();
  const fmt = useFormat();
  return (
    <Section id="stock" title={t.beds.stock} count={pools.length}>
      <ul className="divide-y divide-line">
        {pools.map((p) => {
          const reserved = grants.filter((g) => g.pool_id === p.pool_id && g.status === "active").reduce((n, g) => n + g.remaining, 0);
          const total = p.quantity + reserved || 1;
          return (
            <li key={p.pool_id} className="grid gap-x-8 gap-y-2 px-5 py-4 md:grid-cols-[minmax(0,1fr)_minmax(16rem,24rem)]">
              <div>
                <p className="text-base font-bold">{p.label ?? p.pool_id}</p>
                <p className="text-sm text-ink-soft">{fill(t.beds.ownedBy, { dept: deptName(p.owner, lang) })}</p>
              </div>
              <div className="self-center">
                <div className="flex h-2.5 overflow-hidden rounded-full bg-line" aria-hidden>
                  <span className="bg-sign" style={{ width: `${(p.quantity / total) * 100}%` }} />
                  <span className="bg-lamp-warn" style={{ width: `${(reserved / total) * 100}%` }} />
                </div>
                <p className="mt-1.5 flex flex-wrap justify-between gap-x-4 text-sm">
                  <span><span className="me-1.5 inline-block size-2 rounded-full bg-sign" aria-hidden />{t.beds.inStore} <b className="tabular-nums">{fmt.num(p.quantity)}</b></span>
                  <span><span className="me-1.5 inline-block size-2 rounded-full bg-lamp-warn" aria-hidden />{t.beds.reserved} <b className="tabular-nums">{fmt.num(reserved)}</b></span>
                </p>
              </div>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

function Content() {
  const { t, lang } = useI18n();
  const { user } = useAuth();
  const catalog = useCatalog();
  const allowed = catalog ? readable(catalog, user?.role).has("nabd:Pool") : true;
  const esc = usePoll(allowed ? (tok) => api.escrow(tok) : null, [allowed], 5000);
  const { byId } = usePatients(30000);
  const here = useNodeDept();

  const name = (id: string) => (byId.has(id) ? displayName(byId.get(id)!.resource) : null);
  const pools = esc.data?.pools ?? [];
  const grants = esc.data?.grants ?? [];
  const units = pools.filter((p) => p.kind === "units");
  const counts = pools.filter((p) => p.kind === "count");
  const label = (id: string) => pools.find((p) => p.pool_id === id)?.label ?? id;

  return (
    <>
      <PageHeader title={t.beds.title} intro={t.beds.intro} />
      {!allowed && <p className="rounded-lg bg-white px-5 py-4 text-lg">{t.beds.forbidden}</p>}
      {allowed && !esc.data && <LoadState error={esc.error} loading={esc.loading} onRetry={esc.reload} />}
      {esc.data && pools.length === 0 && <p className="rounded-lg bg-white px-5 py-4 text-lg text-ink-soft">{t.beds.empty}</p>}

      {esc.data && pools.length > 0 && (
        <div className="flex flex-col gap-12">
          {units.map((p) => <UnitBoard key={p.pool_id} pool={p} here={here} name={name} />)}

          <div className="grid gap-10 xl:grid-cols-[minmax(0,1fr)_24rem]">
            {counts.length > 0 ? <StockTable pools={counts} grants={grants} /> : <div />}
            <Section id="grants" title={t.beds.grants} count={grants.length} help={t.beds.grantsHelp}>
              {grants.length === 0 ? (
                <Empty>{t.beds.noGrants}</Empty>
              ) : (
                <ul className="divide-y divide-line">
                  {grants.map((g) => (
                    <li key={g.grant_id} className="px-5 py-3.5 text-base">
                      <p>
                        {g.units?.length
                          ? fill(t.beds.grantUnits, { granter: deptName(g.granter, lang), holder: deptName(g.holder, lang), units: g.units.join(t.listSep) })
                          : fill(t.beds.grantQty, { granter: deptName(g.granter, lang), holder: deptName(g.holder, lang), n: g.remaining })}
                      </p>
                      <p className="text-sm text-ink-soft">
                        {label(g.pool_id)}, {fill(t.beds.remaining, { n: g.remaining })}
                      </p>
                    </li>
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
