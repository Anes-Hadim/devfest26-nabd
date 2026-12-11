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
import { Tab, Tabs } from "@/components/Tabs";
import DetailRow from "@/components/DetailRow";
import DetailDialog from "@/components/DetailDialog";
import AppShell from "@/components/AppShell";
import HistoryDrawer from "@/components/HistoryDrawer";
import { IconBack, IconPlus } from "@/components/icons";
import { openAction, useAllowedSpecs } from "@/actions/open";
import { Empty, LoadState, OrderRow, Provenance, Tag } from "@/components/ui";
import { usePatients } from "@/api/usePatients";
import { fill, useI18n } from "@/i18n";
import { useFormat } from "@/i18n/format";
import { deptName } from "@/i18n/places";
import { useAge } from "@/screens/Worklist";
import { term } from "@/i18n/operations";

const TYPES = [
  "Encounter",
  "Observation",
  "Communication",
  "MedicationRequest",
  "MedicationAdministration",
  "MedicationDispense",
  "DiagnosticReport",
  "Specimen",
  "Coverage",
  "Consent",
  "Procedure",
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

function Entry({
  item,
  title,
  value,
  sub,
  status,
  onHistory,
}: {
  item: Item;
  title: string;
  value?: ReactNode;
  sub?: ReactNode;
  status?: ReactNode;
  onHistory: () => void;
}) {
  const { t } = useI18n();
  const fmt = useFormat();
  const up = updatedMs(item.resource);
  return (
    <DetailRow
      title={title}
      subtitle={up ? fmt.ago(up) : undefined}
      summary={
        <span className="flex flex-wrap items-center justify-end gap-2">
          {item.freshness.stale && <Tag tone="warn">{t.prov.staleShort}</Tag>}
          {status}
          {value && <b className="num">{value}</b>}
        </span>
      }
    >
      {(close) => (
        <div className="space-y-3 text-sm">
          {status}
          {value && <p className="num text-lg font-semibold">{value}</p>}
          {sub}
          <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
            {up && <span className="text-ink-soft">{fmt.dateTime(up)}</span>}
            <Provenance
              f={item.freshness}
              onHistory={() => {
                close();
                onHistory();
              }}
            />
          </div>
        </div>
      )}
    </DetailRow>
  );
}

function Content() {
  const { t, lang } = useI18n();
  const allowedSpecs = useAllowedSpecs();
  const [identityOpen, setIdentityOpen] = useState(false);
  const fmt = useFormat();
  const age = useAge();
  const { user } = useAuth();
  const catalog = useCatalog();
  const id = useSearchParams().get("id") ?? "";
  const can = readable(catalog, user?.role);
  const file = usePoll(catalog && id ? (tok) => loadFile(tok, id, can) : null, [id, catalog], 15000);
  const [open, setOpen] = useState<Open>(null);
  const { byId } = usePatients();
  const L = (r: Resource): string => term(label(r), lang);
  const hist = (r: Resource, title: string) => () => setOpen({ type: r.resourceType, id: r.id, title });

  if (!id) return <p className="text-sm text-ink-soft">{t.file.missingId}</p>;

  const back = (
    <Link
      href="/patients/"
      className="-ms-1.5 mb-4 inline-flex h-8 items-center gap-1 rounded-md px-1.5 text-sm font-medium text-ink-soft hover:bg-hover hover:text-ink"
    >
      <IconBack size={16} className="rtl:-scale-x-100" />
      {t.file.back}
    </Link>
  );

  if (!file.data) {
    const notFound = file.error instanceof ApiError && file.error.status === 404;
    return (
      <>
        {back}
        {notFound ? (
          <p className="rounded-lg border border-dashed border-rule/60 px-4 py-3 text-sm">{t.file.notFound}</p>
        ) : (
          <LoadState error={file.error} loading={file.loading || !catalog} onRetry={file.reload} />
        )}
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
    reports
      .filter((r) => r.resource.status === "final")
      .flatMap((r) => ((r.resource.result as { reference: string }[] | undefined) ?? []).map((x) => refId(x.reference))),
  );
  const notes = [...(lists.Communication ?? [])].sort(byTime);
  const meds = [...(lists.MedicationRequest ?? []), ...(lists.MedicationDispense ?? []), ...(lists.MedicationAdministration ?? [])].sort(byTime);
  const specimens = [...(lists.Specimen ?? [])].sort(byTime);
  const canAct = allowedSpecs.some((x) => x.needsPatient);
  const mergedInto = refId(
    (p.link as { other?: { reference?: string }; type?: string }[] | undefined)?.find((l) => l.type === "replaced-by")?.other?.reference,
  );
  const obsStatus = (s?: string) => (s === "final" ? t.file.final : s === "preliminary" ? t.file.preliminary : s === "amended" ? t.file.amended : (s ?? ""));

  return (
    <>
      {back}

      {p.active === false && mergedInto && (
        <p className="mb-5 rounded-md bg-amber-tint px-4 py-3 text-sm text-amber-ink">
          {t.file.merged}{" "}
          <Link href={`/patient/?id=${encodeURIComponent(mergedInto)}`} className="font-semibold underline underline-offset-4">
            {byId.has(mergedInto) ? displayName(byId.get(mergedInto)!.resource) : t.ui.openFile}
          </Link>
        </p>
      )}

      <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="eyebrow mb-1">{[sex, age(p.birthDate)].filter(Boolean).join(" · ")}</p>
          <h1 className="text-2xl font-semibold">{name}</h1>
          {encR && enc && (
            <p className="mt-1 text-sm text-ink-soft">
              {deptName(enc.freshness.owner, lang)}
              {bed && (
                <>
                  {" "}
                  · {t.file.bed} <bdi>{bed.unit}</bdi>
                </>
              )}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={() => setIdentityOpen(true)}
            className="min-h-10 rounded-md px-3 text-sm font-medium text-sign underline underline-offset-4 hover:bg-hover"
          >
            {t.file.identity}
          </button>
          {canAct && (
            <button
              type="button"
              onClick={() => openAction({ patient: p.id })}
              className="inline-flex min-h-10 items-center gap-2 rounded-md bg-sign px-3 text-sm font-medium text-white hover:bg-sign-deep"
            >
              <IconPlus size={16} /> {t.ui.newAction}
            </button>
          )}
        </div>
      </header>
      {identityOpen && (
        <DetailDialog title={name} wide onClose={() => setIdentityOpen(false)}>
          <div className="grid gap-5 sm:grid-cols-2">
            <div>
              <dl className="space-y-3 text-sm">
                {p.birthDate && (
                  <div>
                    <dt className="text-xs text-ink-soft">{t.patients.colBorn}</dt>
                    <dd className="num font-medium">{fmt.date(p.birthDate)}</dd>
                  </div>
                )}
                {nin && (
                  <div>
                    <dt className="text-xs text-ink-soft">{t.file.nin}</dt>
                    <dd dir="ltr" className="num text-start font-medium">
                      {maskNin(nin)}
                    </dd>
                  </div>
                )}
                {coverage && (
                  <div>
                    <dt className="text-xs text-ink-soft">{t.file.coverage}</dt>
                    <dd className="font-medium">{coverage.payor?.[0]?.display ?? coverage.status}</dd>
                  </div>
                )}
                {mother && (
                  <div>
                    <dt className="text-xs text-ink-soft">{t.file.mother}</dt>
                    <dd>
                      <Link
                        href={`/patient/?id=${encodeURIComponent(refId(mother))}`}
                        className="font-medium text-sign underline decoration-sign/30 underline-offset-4 hover:decoration-sign"
                      >
                        {byId.has(refId(mother)) ? displayName(byId.get(refId(mother))!.resource) : t.ui.openFile}
                      </Link>
                    </dd>
                  </div>
                )}
                <div className="col-span-2 min-w-0">
                  <dt className="text-xs text-ink-soft">{t.file.localId}</dt>
                  <dd className="num break-all text-ink-soft">
                    <bdi dir="ltr">{p.id}</bdi>
                  </dd>
                </div>
              </dl>
              <p className="mt-4">
                <Provenance
                  f={patient.freshness}
                  onHistory={() => {
                    setIdentityOpen(false);
                    hist(p, name)();
                  }}
                />
              </p>
            </div>

            <div className="rounded-lg bg-tile p-4">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-sm font-semibold">{t.file.stay}</h2>
                {encR && <Tag tone="ok">{encR.status ? (t.encounter[encR.status] ?? encR.status) : ""}</Tag>}
              </div>
              {encR ? (
                <dl className="mt-3 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1.5 text-sm">
                  {encR.class?.code && (
                    <>
                      <dt className="text-ink-soft">{t.file.status}</dt>
                      <dd className="font-medium">{t.encounter[encR.class.code] ?? encR.class.code}</dd>
                    </>
                  )}
                  {encR.reasonCode?.[0]?.text && (
                    <>
                      <dt className="text-ink-soft">{t.file.reason}</dt>
                      <dd>{encR.reasonCode[0].text}</dd>
                    </>
                  )}
                  <dt className="text-ink-soft">{t.file.responsible}</dt>
                  <dd className="font-medium">{deptName(enc!.freshness.owner, lang)}</dd>
                  {bed && (
                    <>
                      <dt className="text-ink-soft">{t.file.bed}</dt>
                      <dd>
                        <span className="num font-semibold">{bed.unit}</span> <span className="text-ink-soft">· {bed.pool.label ?? bed.pool.pool_id}</span>
                      </dd>
                    </>
                  )}
                  <dd className="col-span-2 mt-1.5">
                    <Provenance
                      f={enc!.freshness}
                      onHistory={() => {
                        setIdentityOpen(false);
                        hist(encR, t.file.stay)();
                      }}
                    />
                  </dd>
                </dl>
              ) : (
                <p className="mt-2 text-sm text-ink-soft">{t.file.noStay}</p>
              )}
            </div>
          </div>
        </DetailDialog>
      )}

      {stale.length > 0 && (
        <p role="status" className="mb-8 rounded-lg bg-amber-tint px-4 py-3 text-sm text-amber-ink">
          {fill(t.work.stale, { list: stale.map((d) => deptName(d, lang)).join(t.listSep) })}
        </p>
      )}

      <Tabs key={id} label={name}>
        <Tab id="orders" label={t.file.orders} count={orders.length} sheet={orders.length > 0}>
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
        </Tab>

        {(can.has("DiagnosticReport") || can.has("Observation")) && (
          <Tab id="results" label={t.file.results} count={reports.length + labObs.length} sheet={reports.length + labObs.length > 0}>
            {reports.length + labObs.length === 0 ? (
              <Empty>{t.file.resultsEmpty}</Empty>
            ) : (
              <ul className="divide-y divide-line">
                {reports.map((it) => {
                  const r = it.resource;
                  return (
                    <Entry
                      key={r.id}
                      item={it}
                      title={L(r)}
                      onHistory={hist(r, L(r))}
                      status={r.status && <Tag tone={r.status === "final" ? "ok" : "warn"}>{obsStatus(r.status)}</Tag>}
                      sub={typeof r.conclusion === "string" && <p>{r.conclusion}</p>}
                    />
                  );
                })}
                {labObs.map((it) => {
                  const r = it.resource;
                  const st = validated.has(r.id) ? "final" : r.status;
                  return (
                    <Entry
                      key={r.id}
                      item={it}
                      title={L(r)}
                      value={obsValue(r)}
                      onHistory={hist(r, L(r))}
                      status={st && <Tag tone={st === "final" ? "ok" : "warn"}>{obsStatus(st)}</Tag>}
                    />
                  );
                })}
              </ul>
            )}
          </Tab>
        )}

        {can.has("Communication") && (
          <Tab id="notes" label={t.file.notes} count={notes.length} sheet={notes.length > 0}>
            {notes.length === 0 ? (
              <Empty>{t.file.notesEmpty}</Empty>
            ) : (
              <ul className="divide-y divide-line">
                {notes.map((it) => {
                  const r = it.resource as Resource & {
                    payload?: { contentString?: string }[];
                    category?: { text?: string }[];
                    recipient?: { display?: string }[];
                  };
                  const handover = r.category?.some((c) => c.text === "handover");
                  const to = r.recipient?.[0]?.display;
                  const title = handover ? `${t.file.handover}${to ? ` : ${deptName(to, lang)}` : ""}` : t.file.notes;
                  return (
                    <Entry
                      key={r.id}
                      item={it}
                      title={title}
                      onHistory={hist(r, title)}
                      sub={<p className="max-w-[68ch] text-base leading-relaxed">{r.payload?.map((x) => x.contentString).join(" ")}</p>}
                    />
                  );
                })}
              </ul>
            )}
          </Tab>
        )}
        {can.has("Observation") && (
          <Tab id="vitals" label={t.file.vitals} count={vitals.length} sheet={vitals.length > 0}>
            {vitals.length === 0 ? (
              <Empty>{t.file.vitalsEmpty}</Empty>
            ) : (
              <ul className="divide-y divide-line">
                {vitals.map((it) => (
                  <Entry key={it.resource.id} item={it} title={L(it.resource)} value={obsValue(it.resource)} onHistory={hist(it.resource, L(it.resource))} />
                ))}
              </ul>
            )}
          </Tab>
        )}

        {(can.has("MedicationRequest") || can.has("MedicationDispense") || can.has("MedicationAdministration")) && (
          <Tab id="meds" label={t.file.meds} count={meds.length} sheet={meds.length > 0}>
            {meds.length === 0 ? (
              <Empty>{t.file.medsEmpty}</Empty>
            ) : (
              <ul className="divide-y divide-line">
                {meds.map((it) => {
                  const r = it.resource as Resource & { dosageInstruction?: { text?: string }[] };
                  const kind =
                    r.resourceType === "MedicationRequest" ? t.file.prescribed : r.resourceType === "MedicationDispense" ? t.file.dispensed : t.file.given;
                  return <Entry key={r.id} item={it} title={L(r)} onHistory={hist(r, L(r))} status={<Tag>{kind}</Tag>} sub={r.dosageInstruction?.[0]?.text} />;
                })}
              </ul>
            )}
          </Tab>
        )}

        {can.has("Specimen") && specimens.length > 0 && (
          <Tab id="specimens" label={t.file.specimens} count={specimens.length} sheet={specimens.length > 0}>
            <ul className="divide-y divide-line">
              {specimens.map((it) => (
                <Entry key={it.resource.id} item={it} title={L(it.resource)} onHistory={hist(it.resource, L(it.resource))} />
              ))}
            </ul>
          </Tab>
        )}
      </Tabs>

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
