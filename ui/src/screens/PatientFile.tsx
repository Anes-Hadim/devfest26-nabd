"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { api, ApiError } from "@/api/client";
import { displayName, identifier, label, maskNin, obsValue, refId, updatedMs, type PatientRes } from "@/api/fhir";
import type { Item, Order, Pool, Resource } from "@/api/types";
import { readable, useCatalog } from "@/api/useCatalog";
import { usePoll } from "@/api/usePoll";
import { useAuth } from "@/auth/AuthContext";
import AppShell from "@/components/AppShell";
import HistoryDrawer from "@/components/HistoryDrawer";
import { Empty, LoadState, OrderRow, Provenance, Section } from "@/components/ui";
import { fill, useI18n } from "@/i18n";
import { useFormat } from "@/i18n/format";
import { deptName } from "@/i18n/places";
import { useAge } from "@/screens/Worklist";

const TYPES = [
  "Encounter", "Observation", "Communication", "MedicationRequest", "MedicationAdministration", "MedicationDispense",
  "DiagnosticReport", "Specimen", "Coverage", "Consent", "Procedure",
] as const;
type T = (typeof TYPES)[number];

interface FileData {
  patient: Item<PatientRes>;
  lists: Partial<Record<T, Item[]>>;
  orders: Order[];
  stale: string[];
  bed: { unit: string; pool: Pool } | null;
}

/** Read everything this role may see about one patient, in parallel. Types it may not read are not asked for. */
async function loadFile(tok: string, id: string, can: Set<string>): Promise<FileData> {
  const patient = await api.resource<PatientRes>(tok, "Patient", id);
  const wanted = TYPES.filter((t) => can.has(t));
  const [lists, orders, escrow] = await Promise.all([
    Promise.all(wanted.map((t) => api.resources(tok, t, id).then((r) => [t, r.items] as const))).then(Object.fromEntries),
    api.orders(tok, id).catch(() => ({ items: [], stale_departments: [] })),
    can.has("nabd:Pool") ? api.escrow(tok).catch(() => null) : Promise.resolve(null),
  ]);
  let bed: FileData["bed"] = null;
  for (const pool of escrow?.pools ?? []) {
    const unit = Object.entries(pool.units).find(([, u]) => u.patient === id && u.state === "occupied");
    if (unit) bed = { unit: unit[0], pool };
  }
  return { patient, lists, orders: orders.items, stale: orders.stale_departments, bed };
}

type Open = { type: string; id: string; title: string } | null;

function Entry({ item, title, value, sub, onHistory, emphasis }: {
  item: Item; title?: ReactNode; value?: ReactNode; sub?: ReactNode; onHistory: () => void; emphasis?: boolean;
}) {
  const fmt = useFormat();
  const up = updatedMs(item.resource);
  return (
    <li className={`px-5 py-3.5 ${emphasis ? "bg-[#f3f8f5]" : ""}`}>
      {(title || value) && (
        <div className="flex items-baseline justify-between gap-4">
          <p className="min-w-0 text-base font-bold">{title}</p>
          {value && <p className="shrink-0 text-lg font-bold tabular-nums">{value}</p>}
        </div>
      )}
      {sub && <div className="mt-0.5 text-base">{sub}</div>}
      <p className="mt-1 flex flex-wrap items-center gap-x-3 text-sm text-ink-soft">
        {up && <span>{fmt.ago(up)}</span>}
        <Provenance f={item.freshness} onHistory={onHistory} />
      </p>
    </li>
  );
}

function Content() {
  const { t, lang } = useI18n();
  const fmt = useFormat();
  const age = useAge();
  const { user } = useAuth();
  const catalog = useCatalog();
  const id = useSearchParams().get("id") ?? "";
  const can = readable(catalog, user?.role);
  const file = usePoll(catalog && id ? (tok) => loadFile(tok, id, can) : null, [id, catalog], 15000);
  const [open, setOpen] = useState<Open>(null);
  const hist = (r: Resource, title: string) => () => setOpen({ type: r.resourceType, id: r.id, title });

  if (!id) return <p className="text-lg text-ink-soft">{t.file.missingId}</p>;

  const back = (
    <Link href="/patients/" className="mb-5 inline-flex items-center gap-1.5 text-base font-bold text-sign hover:underline">
      <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" className="rtl:rotate-180">
        <path d="m15 18-6-6 6-6" />
      </svg>
      {t.file.back}
    </Link>
  );

  if (!file.data) {
    const notFound = file.error instanceof ApiError && file.error.status === 404;
    return (
      <>
        {back}
        {notFound ? <p className="rounded-lg bg-white px-5 py-4 text-lg">{t.file.notFound}</p> : <LoadState error={file.error} loading={file.loading || !catalog} onRetry={file.reload} />}
      </>
    );
  }

  const { patient, lists, orders, stale, bed } = file.data;
  const p = patient.resource;
  const name = displayName(p);
  const sex = p.gender === "male" ? t.common.male : p.gender === "female" ? t.common.female : "";
  const nin = identifier(p, "urn:dz:nin");
  const mother = p.extension?.find((e) => e.url === "urn:nabd:mother")?.valueReference?.reference;
  const encounters = (lists.Encounter ?? []).filter((e) => !["finished", "cancelled"].includes(e.resource.status ?? ""));
  const enc = encounters.sort((a, b) => (updatedMs(b.resource) ?? 0) - (updatedMs(a.resource) ?? 0))[0];
  const encR = enc?.resource as (Resource & { class?: { code?: string }; reasonCode?: { text?: string }[] }) | undefined;
  const coverage = lists.Coverage?.[0]?.resource as (Resource & { payor?: { display?: string }[] }) | undefined;
  const byTime = (a: Item, b: Item) => (updatedMs(b.resource) ?? 0) - (updatedMs(a.resource) ?? 0);
  const observations = [...(lists.Observation ?? [])].sort(byTime);
  const vitals = observations.filter((o) => !o.resource.basedOn);
  const labObs = observations.filter((o) => o.resource.basedOn);
  const reports = [...(lists.DiagnosticReport ?? [])].sort(byTime);
  // A result entered by a technician stays "preliminary" on its Observation; the
  // biologist's validation is the final DiagnosticReport that cites it.
  const validated = new Set(
    reports.filter((r) => r.resource.status === "final")
      .flatMap((r) => ((r.resource.result as { reference: string }[] | undefined) ?? []).map((x) => refId(x.reference))),
  );
  const notes = [...(lists.Communication ?? [])].sort(byTime);
  const meds = [...(lists.MedicationRequest ?? []), ...(lists.MedicationDispense ?? []), ...(lists.MedicationAdministration ?? [])].sort(byTime);
  const specimens = [...(lists.Specimen ?? [])].sort(byTime);
  const obsStatus = (s?: string) => (s === "final" ? t.file.final : s === "preliminary" ? t.file.preliminary : s === "amended" ? t.file.amended : s ?? "");

  return (
    <>
      {back}

      {/* Identity band: modelled on the hospital wristband */}
      <section aria-label={name} className="mb-10 overflow-hidden rounded-lg border border-line bg-white">
        <div className="grid border-s-[6px] border-sign lg:grid-cols-[minmax(0,1fr)_minmax(18rem,26rem)]">
          <div className="px-6 py-6">
            <h1 className="text-2xl font-bold leading-tight tracking-[-0.015em] sm:text-[2.5rem]">{name}</h1>
            <p className="mt-1 text-lg text-ink-soft">{[sex, age(p.birthDate)].filter(Boolean).join(t.listSep)}</p>
            <dl className="mt-5 flex flex-wrap gap-x-10 gap-y-3 text-base">
              {p.birthDate && (
                <div>
                  <dt className="text-sm text-ink-soft">{t.patients.colBorn}</dt>
                  <dd className="font-bold tabular-nums">{fmt.date(p.birthDate)}</dd>
                </div>
              )}
              {nin && (
                <div>
                  <dt className="text-sm text-ink-soft">{t.file.nin}</dt>
                  <dd dir="ltr" className="text-start font-bold tabular-nums">{maskNin(nin)}</dd>
                </div>
              )}
              <div>
                <dt className="text-sm text-ink-soft">{t.file.localId}</dt>
                <dd dir="ltr" className="text-start font-bold">{p.id}</dd>
              </div>
              {coverage && (
                <div>
                  <dt className="text-sm text-ink-soft">{t.file.coverage}</dt>
                  <dd className="font-bold">{coverage.payor?.[0]?.display ?? coverage.status}</dd>
                </div>
              )}
              {mother && (
                <div>
                  <dt className="text-sm text-ink-soft">{t.file.mother}</dt>
                  <dd>
                    <Link href={`/patient/?id=${encodeURIComponent(refId(mother))}`} className="font-bold text-sign underline underline-offset-4">
                      {refId(mother)}
                    </Link>
                  </dd>
                </div>
              )}
            </dl>
            <p className="mt-5">
              <Provenance f={patient.freshness} onHistory={hist(p, name)} />
            </p>
          </div>

          <div className="border-t border-line bg-tile/50 px-6 py-6 lg:border-s lg:border-t-0">
            <h2 className="text-base font-bold">{t.file.stay}</h2>
            {encR ? (
              <dl className="mt-3 grid grid-cols-[max-content_1fr] gap-x-5 gap-y-2 text-base">
                <dt className="text-ink-soft">{t.file.status}</dt>
                <dd className="font-bold">
                  {[encR.class?.code ? t.encounter[encR.class.code] ?? encR.class.code : null, encR.status ? t.encounter[encR.status] ?? encR.status : null].filter(Boolean).join(t.listSep)}
                </dd>
                {encR.reasonCode?.[0]?.text && (
                  <>
                    <dt className="text-ink-soft">{t.file.reason}</dt>
                    <dd>{encR.reasonCode[0].text}</dd>
                  </>
                )}
                <dt className="text-ink-soft">{t.file.responsible}</dt>
                <dd className="font-bold">{deptName(enc!.freshness.owner, lang)}</dd>
                {bed && (
                  <>
                    <dt className="text-ink-soft">{t.file.bed}</dt>
                    <dd>
                      <span className="font-bold">{bed.unit}</span> <span className="text-ink-soft">({bed.pool.label ?? bed.pool.pool_id})</span>
                    </dd>
                  </>
                )}
                <dd className="col-span-2 mt-1">
                  <Provenance f={enc!.freshness} onHistory={hist(encR, t.file.stay)} />
                </dd>
              </dl>
            ) : (
              <p className="mt-2 text-base text-ink-soft">{t.file.noStay}</p>
            )}
          </div>
        </div>
      </section>

      {stale.length > 0 && (
        <p role="status" className="mb-8 rounded-lg border-s-4 border-lamp-warn bg-white px-5 py-4 text-base text-amber-ink">
          {fill(t.work.stale, { list: stale.map((d) => deptName(d, lang)).join(t.listSep) })}
        </p>
      )}

      <div className="grid gap-10 xl:grid-cols-[minmax(0,1fr)_23rem]">
        <div className="flex min-w-0 flex-col gap-10">
          <Section id="orders" title={t.file.orders} count={orders.length}>
            {orders.length === 0 ? (
              <Empty>{t.file.ordersEmpty}</Empty>
            ) : (
              <ul className="divide-y divide-line">
                {orders.map((o) => (
                  <li key={o.order.ref}>
                    <OrderRow o={o} perspective="patient" />
                  </li>
                ))}
              </ul>
            )}
          </Section>

          {(can.has("DiagnosticReport") || can.has("Observation")) && (
            <Section id="results" title={t.file.results} count={reports.length + labObs.length}>
              {reports.length + labObs.length === 0 ? (
                <Empty>{t.file.resultsEmpty}</Empty>
              ) : (
                <ul className="divide-y divide-line">
                  {reports.map((it) => {
                    const r = it.resource;
                    return (
                      <Entry key={r.id} item={it} title={label(r)} onHistory={hist(r, label(r))}
                        sub={<>
                          {typeof r.conclusion === "string" && <p>{r.conclusion}</p>}
                          <p className={`text-sm font-bold ${r.status === "final" ? "text-sign" : "text-amber-ink"}`}>{obsStatus(r.status)}</p>
                        </>}
                      />
                    );
                  })}
                  {labObs.map((it) => {
                    const r = it.resource;
                    const st = validated.has(r.id) ? "final" : r.status;
                    return (
                      <Entry key={r.id} item={it} title={label(r)} value={obsValue(r)} onHistory={hist(r, label(r))}
                        sub={<p className={`text-sm font-bold ${st === "final" ? "text-sign" : "text-amber-ink"}`}>{obsStatus(st)}</p>}
                      />
                    );
                  })}
                </ul>
              )}
            </Section>
          )}

          {can.has("Communication") && (
            <Section id="notes" title={t.file.notes} count={notes.length}>
              {notes.length === 0 ? (
                <Empty>{t.file.notesEmpty}</Empty>
              ) : (
                <ul className="divide-y divide-line">
                  {notes.map((it) => {
                    const r = it.resource as Resource & { payload?: { contentString?: string }[]; category?: { text?: string }[]; recipient?: { display?: string }[] };
                    const handover = r.category?.some((c) => c.text === "handover");
                    const to = r.recipient?.[0]?.display;
                    const title = handover ? `${t.file.handover}${to ? ` : ${deptName(to, lang)}` : ""}` : t.file.notes;
                    return (
                      <Entry key={r.id} item={it} emphasis={handover} onHistory={hist(r, title)}
                        title={handover ? <span className="text-sign">{title}</span> : undefined}
                        sub={<p className="max-w-[68ch] text-base leading-relaxed">{r.payload?.map((x) => x.contentString).join(" ")}</p>}
                      />
                    );
                  })}
                </ul>
              )}
            </Section>
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-10">
          {can.has("Observation") && (
            <Section id="vitals" title={t.file.vitals} count={vitals.length}>
              {vitals.length === 0 ? (
                <Empty>{t.file.vitalsEmpty}</Empty>
              ) : (
                <ul className="divide-y divide-line">
                  {vitals.map((it) => (
                    <Entry key={it.resource.id} item={it} title={label(it.resource)} value={obsValue(it.resource)} onHistory={hist(it.resource, label(it.resource))} />
                  ))}
                </ul>
              )}
            </Section>
          )}

          {(can.has("MedicationRequest") || can.has("MedicationAdministration")) && (
            <Section id="meds" title={t.file.meds} count={meds.length}>
              {meds.length === 0 ? (
                <Empty>{t.file.medsEmpty}</Empty>
              ) : (
                <ul className="divide-y divide-line">
                  {meds.map((it) => {
                    const r = it.resource as Resource & { dosageInstruction?: { text?: string }[] };
                    const kind = r.resourceType === "MedicationRequest" ? t.file.prescribed : r.resourceType === "MedicationDispense" ? t.file.dispensed : t.file.given;
                    return (
                      <Entry key={r.id} item={it} title={label(r)} onHistory={hist(r, label(r))}
                        sub={<p className="text-sm"><span className="font-bold">{kind}</span>{r.dosageInstruction?.[0]?.text ? `${t.listSep}${r.dosageInstruction[0].text}` : ""}</p>}
                      />
                    );
                  })}
                </ul>
              )}
            </Section>
          )}

          {can.has("Specimen") && specimens.length > 0 && (
            <Section id="specimens" title={t.file.specimens} count={specimens.length}>
              <ul className="divide-y divide-line">
                {specimens.map((it) => (
                  <Entry key={it.resource.id} item={it} title={label(it.resource)} onHistory={hist(it.resource, label(it.resource))} />
                ))}
              </ul>
            </Section>
          )}
        </div>
      </div>

      {open && <HistoryDrawer type={open.type} id={open.id} title={open.title} onClose={() => setOpen(null)} />}
    </>
  );
}

export default function PatientFile() {
  return (
    <AppShell>
      <Content />
    </AppShell>
  );
}
