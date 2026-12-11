"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api, ApiError, Unreachable, type CommandResult } from "@/api/client";
import { ageParts, displayName, identifier, refId, updatedMs } from "@/api/fhir";
import type { Grant, Order, Pool } from "@/api/types";
import { readable, useCatalog } from "@/api/useCatalog";
import { useNodeStatus } from "@/api/useNodeStatus";
import { usePatients } from "@/api/usePatients";
import { useAuth } from "@/auth/AuthContext";
import { GROUPS, SPECS, type Field, type Group, type Spec } from "@/actions/specs";
import { useAllowedSpecs, type ActInit } from "@/actions/open";
import { IconBack, IconCheck, IconChevron, IconClose, IconSearch } from "@/components/icons";
import { Button } from "@/components/ui";
import { fill, useI18n } from "@/i18n";
import { term } from "@/i18n/operations";
import { deptName, hospitalName, poolName } from "@/i18n/places";
import { explainRefusal } from "@/i18n/refusals";

export type { ActInit } from "@/actions/open";

const input =
  "h-10 w-full rounded-md border border-rule bg-white px-3 text-base outline-none transition-[border-color,box-shadow] placeholder:text-ink-faint focus:border-sign focus:shadow-[0_0_0_3px_color-mix(in_oklch,var(--color-sign)_18%,transparent)]";
const chevron = {
  backgroundImage:
    "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20' fill='none' stroke='%23667' stroke-width='1.6'%3E%3Cpath d='m6 8 4 4 4-4'/%3E%3C/svg%3E\")",
};
const newId = () => `ui-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;

/**
 * "Nouvelle saisie": everything this role may record on this PC, from one
 * place. Pick the patient (already chosen when opened from a file or a
 * worklist row), pick what happened, fill two or three fields. The server
 * checks every rule; its refusal is shown as it is, because it says exactly
 * why (bed held elsewhere, consent refused, stock exhausted, four eyes).
 */
export default function ActionPanel({ onClose, init = {} }: { onClose: () => void; init?: ActInit }) {
  const { t, lang } = useI18n();
  const { token, user } = useAuth();
  const router = useRouter();
  const catalog = useCatalog();
  const { status } = useNodeStatus(10000);
  const { data: patients } = usePatients(0);

  // opened from a patient file: that patient is already chosen
  const fromFile =
    typeof window !== "undefined" && window.location.pathname.startsWith("/patient/")
      ? new URLSearchParams(window.location.search).get("id")
      : null;
  const [patient, setPatient] = useState<string | null>(init.patient ?? fromFile);
  const [spec, setSpec] = useState<Spec | null>(init.type ? SPECS.find((s) => s.type === init.type) ?? null : null);
  const [query, setQuery] = useState("");
  const [find, setFind] = useState("");
  const [values, setValues] = useState<Record<string, string>>({});
  const [ctx, setCtx] = useState<{ encounter: string | null; orders: Order[]; pools: Pool[]; grants: Grant[]; reports: string[]; loaded: boolean }>({
    encounter: null, orders: [], pools: [], grants: [], reports: [], loaded: false,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [raw, setRaw] = useState<string | null>(null);
  const [done, setDone] = useState<CommandResult | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const commandId = useRef<string>(newId());

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  useEffect(() => {
    panel.current?.querySelector<HTMLElement>("[data-autofocus],input:not([type=checkbox]),select,textarea")?.focus();
  }, [spec, patient, done]);

  // default values, and the order when opened from a worklist row
  useEffect(() => {
    if (!spec) return;
    const v: Record<string, string> = {};
    for (const f of spec.fields) if ("initial" in f && f.initial) v[f.key] = f.initial();
    if (init.order && spec.fields.some((f) => f.kind === "order")) v.order = init.order;
    setValues(v);
    prefilled.current = null;
    setError(null);
    commandId.current = newId();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spec]);

  const allowed = useAllowedSpecs();

  // corrections start from what the record says now
  const prefilled = useRef<string | null>(null);
  const current = patient ? patients?.items.find((it) => it.resource.id === patient)?.resource : undefined;
  useEffect(() => {
    if (!spec?.prefill || !current || prefilled.current === `${spec.type}:${current.id}`) return;
    prefilled.current = `${spec.type}:${current.id}`;
    setValues((v) => ({ ...spec.prefill!(current as Record<string, unknown>), ...v }));
  }, [spec, current]);

  // what the form needs about this patient: open stay, open orders, beds, stock, quotas, reports
  const scopes = readable(catalog, user?.role);
  useEffect(() => {
    if (!token || !spec || !catalog) return;
    let alive = true;
    setCtx((c) => ({ ...c, loaded: false }));
    (async () => {
      const kinds = new Set(spec.fields.map((f) => f.kind));
      const needsEscrow = ["unit", "stock", "grant", "pool", "units", "occupied"].some((k) => kinds.has(k as Field["kind"])) || spec.type === "encounter.discharged";
      const needsOrders = kinds.has("order") || spec.type === "medication.administered";
      const [enc, wl, esc, reps] = await Promise.all([
        patient && spec.needsPatient && scopes.has("Encounter") ? api.resources(token, "Encounter", patient).catch(() => ({ items: [] })) : Promise.resolve({ items: [] }),
        needsOrders ? api.worklist(token).catch(() => null) : Promise.resolve(null),
        needsEscrow ? api.escrow(token).catch(() => null) : Promise.resolve(null),
        patient && spec.type === "referral.requested" && scopes.has("DiagnosticReport") ? api.resources(token, "DiagnosticReport", patient).catch(() => ({ items: [] })) : Promise.resolve({ items: [] }),
      ]);
      if (!alive) return;
      const open = enc.items
        .filter((e) => !["finished", "cancelled"].includes(e.resource.status ?? "") && e.freshness.authoritative)
        .sort((a, b) => (updatedMs(b.resource) ?? 0) - (updatedMs(a.resource) ?? 0))[0];
      const all = [...(wl?.to_do ?? []), ...(wl?.my_orders ?? [])];
      setCtx({
        encounter: open?.resource.id ?? null,
        orders: all.filter((o, i) => !o.done && all.findIndex((x) => x.order.ref === o.order.ref) === i && (!patient || refId(o.order.patient) === patient)),
        pools: esc?.pools ?? [],
        grants: esc?.grants ?? [],
        reports: reps.items.filter((r) => r.resource.status === "final").map((r) => r.resource.id),
        loaded: true,
      });
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, spec, patient, catalog]);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    const items = [...(patients?.items ?? [])].sort((a, b) => (updatedMs(b.resource) ?? 0) - (updatedMs(a.resource) ?? 0));
    if (!q) return items.slice(0, 8);
    return items.filter((it) => `${displayName(it.resource)} ${identifier(it.resource, "urn:dz:nin") ?? ""} ${it.resource.id}`.toLowerCase().includes(q)).slice(0, 12);
  }, [patients, query]);

  const p = patient ? patients?.items.find((it) => it.resource.id === patient)?.resource : undefined;
  const dept = status?.department ?? "";
  const hosp = status?.hospital ?? "";

  const optionsFor = (f: Field): { value: string; label: string }[] => {
    switch (f.kind) {
      case "select":
        return f.options.map((o) => ({ value: o.value, label: o.label[lang] }));
      case "order":
        return ctx.orders.filter((o) => f.orderTypes.includes(o.order.type)).map((o) => ({ value: o.order.ref, label: term(o.order.what, lang) || o.order.ref }));
      case "unit":
        return ctx.pools
          .filter((pool) => pool.kind === "units" && (f.pools === "beds" ? pool.pool_id.startsWith("beds") : !pool.pool_id.startsWith("beds")))
          .flatMap((pool) =>
            Object.entries(pool.units)
              .filter(([, u]) => u.state === "free" && (u.holder ?? pool.owner) === dept)
              .map(([unit]) => ({ value: `${pool.pool_id}|${unit}`, label: `${unit} · ${poolName(pool.pool_id, pool.label, lang)}` })),
          );
      case "stock":
        return ctx.pools.filter((pool) => pool.kind === "count" && pool.owner === dept).map((pool) => ({
          value: pool.pool_id, label: `${poolName(pool.pool_id, pool.label, lang)} · ${fill(t.ui.left, { n: pool.quantity })}`,
        }));
      case "grant":
        return ctx.grants.filter((g) => g.holder === dept && g.status === "active" && (f.any || g.remaining > 0)).map((g) => ({
          value: g.grant_id,
          label: `${poolName(g.pool_id, ctx.pools.find((x) => x.pool_id === g.pool_id)?.label, lang)}${
            g.units?.length ? ` · ${g.units.join(", ")}` : ` · ${fill(t.ui.left, { n: g.remaining })}`}`,
        }));
      case "pool":
        return ctx.pools.filter((pool) => pool.owner === dept).map((pool) => ({ value: pool.pool_id, label: poolName(pool.pool_id, pool.label, lang) }));
      case "units": {
        const pool = ctx.pools.find((x) => x.pool_id === values[f.pool]);
        return Object.entries(pool?.units ?? {}).filter(([, u]) => u.state === "free" && !u.holder).map(([u]) => ({ value: u, label: u }));
      }
      case "occupied":
        return ctx.pools.filter((pool) => pool.kind === "units").flatMap((pool) =>
          Object.entries(pool.units)
            .filter(([, u]) => u.state === "occupied" && (u.holder ?? pool.owner) === dept)
            .map(([unit, u]) => ({
              value: `${pool.pool_id}|${unit}`,
              label: `${unit} · ${poolName(pool.pool_id, pool.label, lang)}${u.patient ? ` · ${displayName(patients?.items.find((x) => x.resource.id === u.patient)?.resource) || u.patient}` : ""}`,
            })),
        );
      case "hospital":
        return ["H-A", "H-B", "H-C"].filter((h) => h !== hosp).map((h) => ({ value: h, label: hospitalName(h, lang) }));
      default:
        return [];
    }
  };

  const ctxFull = {
    patient, patientName: p ? displayName(p) : "", patientRes: p as Record<string, unknown> | undefined, encounter: ctx.encounter, orders: ctx.orders,
    pools: ctx.pools, grants: ctx.grants, department: dept, hospital: hosp, reports: ctx.reports,
  };
  const shown = spec ? spec.fields.filter((f) => !f.when || f.when(values, ctxFull)) : [];

  const blockers: string[] = [];
  if (spec && ctx.loaded) {
    if (spec.needsEncounter && !ctx.encounter) blockers.push(t.ui.noEncounter);
    for (const f of shown) {
      if (f.kind === "units" || f.kind === "pool" || f.kind === "occupied") {
        if (optionsFor(f).length === 0 && (f.kind !== "units" || values[f.pool])) blockers.push(f.kind === "pool" ? t.ui.noPool : f.kind === "occupied" ? t.ui.noOccupied : t.ui.noBed);
        continue;
      }
      const preset = f.kind === "order" && init.order && values.order === init.order;
      if (!preset && ["order", "unit", "stock", "grant"].includes(f.kind) && "required" in f && f.required && optionsFor(f).length === 0) {
        blockers.push(f.kind === "order" ? t.ui.noOrder : f.kind === "unit" ? t.ui.noBed : f.kind === "grant" ? t.ui.noGrant : t.ui.noStock);
      }
    }
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !spec || busy) return;
    const missing = shown.filter((f) => "required" in f && f.required && !values[f.key]?.trim());
    if (missing.length) {
      setError(fill(t.ui.missing, { list: missing.map((f) => f.label[lang]).join(t.listSep) }));
      return;
    }
    setBusy(true);
    setError(null);
    setRaw(null);
    try {
      const { resource, body } = spec.build(values, ctxFull);
      const r = await api.command(token, spec.type, resource, body ?? {}, commandId.current);
      setDone(r);
      window.dispatchEvent(new Event("nabd:changed"));
    } catch (err) {
      const plain = err instanceof ApiError ? explainRefusal(err.detail, lang) : null;
      setRaw(plain && err instanceof ApiError ? err.detail : null);
      setError(
        err instanceof ApiError
          ? plain ?? fill(t.ui.refused, { detail: err.detail })
          : err instanceof Unreachable
            ? t.common.loadError
            : String(err),
      );
    } finally {
      setBusy(false);
    }
  };

  const age = (b?: string) => {
    const a = ageParts(b);
    return a ? fill(t.common[a.unit], { n: a.n }) : "";
  };

  const field = (f: Field) => {
    const id = `f-${f.key}`;
    const set = (v: string) => setValues((s) => ({ ...s, [f.key]: v }));
    const optional = !("required" in f && f.required) && f.kind !== "check";
    const label = (
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium">
        {f.label[lang]}
        {optional && <span className="ms-1.5 font-normal text-ink-faint">{t.ui.optional}</span>}
      </label>
    );
    const hint = "hint" in f && f.hint ? <p className="mt-1 text-xs text-ink-soft">{f.hint[lang]}</p> : null;
    if (f.kind === "check")
      return (
        <div key={f.key}>
          <label className="flex min-h-10 cursor-pointer items-center gap-2.5 text-sm font-medium">
            <input id={id} type="checkbox" checked={!!values[f.key]} onChange={(e) => set(e.target.checked ? "1" : "")} className="size-4 shrink-0 accent-[var(--color-sign)]" />
            {f.label[lang]}
          </label>
          {hint}
        </div>
      );
    // an order chosen from a worklist row is shown, not asked again
    if (f.kind === "order" && init.order && values.order === init.order) {
      const o = ctx.orders.find((x) => x.order.ref === init.order);
      return (
        <div key={f.key}>
          <p className="mb-1.5 text-sm font-medium">{f.label[lang]}</p>
          <p className="rounded-md bg-hover px-3 py-2.5 text-sm font-medium">{o ? term(o.order.what, lang) : "…"}</p>
        </div>
      );
    }
    if (f.kind === "units") {
      const opts = optionsFor(f);
      const chosen = new Set((values[f.key] ?? "").split(",").filter(Boolean));
      const toggle = (u: string) => {
        chosen.has(u) ? chosen.delete(u) : chosen.add(u);
        set([...chosen].join(","));
      };
      if (!values[f.pool]) return null;
      return (
        <fieldset key={f.key}>
          <legend className="mb-1.5 text-sm font-medium">{f.label[lang]}</legend>
          <div className="flex flex-wrap gap-1.5">
            {opts.map((o) => (
              <label key={o.value} className={`num inline-flex h-9 cursor-pointer items-center gap-2 rounded-md border px-3 text-sm ${chosen.has(o.value) ? "border-sign bg-sign-tint font-semibold text-sign" : "border-rule bg-white hover:border-ink-faint"}`}>
                <input type="checkbox" className="sr-only" checked={chosen.has(o.value)} onChange={() => toggle(o.value)} />
                {o.label}
              </label>
            ))}
          </div>
        </fieldset>
      );
    }
    if (f.kind === "pool" || f.kind === "occupied" || f.kind === "select" || f.kind === "order" || f.kind === "unit" || f.kind === "stock" || f.kind === "grant" || f.kind === "hospital") {
      const opts = optionsFor(f);
      return (
        <div key={f.key}>
          {label}
          <select id={id} value={values[f.key] ?? ""} onChange={(e) => set(e.target.value)} disabled={!opts.length}
            className={`${input} appearance-none bg-[length:16px] bg-[position:right_0.75rem_center] bg-no-repeat pe-9 disabled:bg-hover disabled:text-ink-faint rtl:bg-[position:left_0.75rem_center]`} style={chevron}>
            <option value="">{opts.length ? t.ui.choose : "—"}</option>
            {opts.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
          {hint}
        </div>
      );
    }
    const common = {
      id,
      value: values[f.key] ?? "",
      dir: f.dir,
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => set(e.target.value),
    };
    return (
      <div key={f.key}>
        {label}
        {f.kind === "textarea" ? (
          <textarea {...common} rows={3} className={`${input} h-auto py-2 leading-relaxed`} />
        ) : (
          <>
            <input {...common} type={f.kind === "number" ? "text" : f.kind === "datetime" ? "datetime-local" : f.kind} inputMode={f.kind === "number" ? "decimal" : undefined}
              list={f.suggest ? `${id}-list` : undefined} className={`${input} ${f.kind === "number" ? "num" : ""}`} autoComplete="off" />
            {f.suggest && (
              <datalist id={`${id}-list`}>
                {f.suggest.map((s) => <option key={s} value={s}>{term(s, lang)}</option>)}
              </datalist>
            )}
          </>
        )}
        {hint}
      </div>
    );
  };

  // -------- steps: choose an action → (choose a patient) → fill the form → done
  const needPatient = spec ? spec.needsPatient && !patient : false;
  let body: React.ReactNode;
  let title = t.ui.newAction;
  let back: (() => void) | null = null;

  if (done && spec) {
    const newPatient = spec.type === "patient.registered" ? done.resource.id : null;
    title = spec.label[lang];
    body = (
      <div className="px-5 py-8">
        <span className="grid size-10 place-items-center rounded-full bg-sign-tint text-sign"><IconCheck size={22} /></span>
        <p className="mt-4 text-lg font-semibold">{done.status === "held" ? t.ui.held : t.ui.saved}</p>
        <p className="mt-1 max-w-[42ch] text-sm text-ink-soft">{done.status === "held" ? t.ui.heldHelp : t.ui.savedHelp}</p>
        <div className="mt-6 flex flex-wrap gap-2">
          {(newPatient || patient) && (
            <Button onClick={() => { router.push(`/patient/?id=${encodeURIComponent(newPatient ?? patient!)}`); onClose(); }}>{t.ui.openFile}</Button>
          )}
          <Button variant="secondary" onClick={() => { setDone(null); setSpec(null); if (newPatient) setPatient(newPatient); }}>{t.ui.another}</Button>
          <Button variant="quiet" onClick={onClose}>{t.common.close}</Button>
        </div>
      </div>
    );
  } else if (!spec) {
    const q = find.trim().toLowerCase();
    const shown = allowed.filter((s) => !q || s.label[lang].toLowerCase().includes(q) || s.label.fr.toLowerCase().includes(q));
    const groups = (Object.keys(GROUPS) as Group[]).map((g) => [g, shown.filter((s) => s.group === g)] as const).filter(([, s]) => s.length);
    body = (
      <div className="px-3 py-3">
        {patient && (
          <div className="mx-2 mb-3 flex items-center justify-between gap-3 rounded-md bg-sign-tint px-3 py-2.5">
            <div className="min-w-0">
              <p className="eyebrow !text-sign">{t.ui.forPatient}</p>
              <p className="truncate text-sm font-semibold">{p ? displayName(p) : patient}</p>
            </div>
            <button type="button" onClick={() => setPatient(null)} className="shrink-0 rounded px-2 py-1 text-xs font-medium text-sign hover:bg-white/60">{t.ui.change}</button>
          </div>
        )}
        {allowed.length > 7 && (
          <div className="relative mx-2 mb-1">
            <IconSearch size={16} className="pointer-events-none absolute start-2.5 top-1/2 -translate-y-1/2 text-ink-faint" />
            <input data-autofocus value={find} onChange={(e) => setFind(e.target.value)} placeholder={t.ui.findAction} className={`${input} h-9 ps-8 text-sm`} />
          </div>
        )}
        {!catalog && <p className="px-2 py-4 text-sm text-ink-soft">{t.common.loading}</p>}
        {catalog && allowed.length === 0 && <p className="px-2 py-4 text-sm text-ink-soft">{t.ui.nothing}</p>}
        {groups.map(([g, specs]) => (
          <details key={g} open={!!q || groups.length === 1 || allowed.length <= 7} className="group/category border-b border-line last:border-0">
            <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 rounded-md px-2 text-sm font-semibold hover:bg-hover">
              {GROUPS[g][lang]}
              <span className="num ms-auto text-xs font-normal text-ink-soft">{specs.length}</span>
              <IconChevron size={16} className="text-ink-soft group-open/category:rotate-90 rtl:-scale-x-100" />
            </summary>
            <ul>
              {specs.map((s) => (
                <li key={s.type}>
                  <button type="button" onClick={() => setSpec(s)}
                    className="group flex w-full items-center justify-between gap-3 rounded-md py-2 pe-2 ps-5 text-start text-sm hover:bg-hover focus-visible:bg-hover">
                    <span className="font-medium">{s.label[lang]}</span>
                    <IconChevron size={16} className="text-ink-faint transition-transform group-hover:translate-x-0.5 rtl:-scale-x-100 rtl:group-hover:-translate-x-0.5" />
                  </button>
                </li>
              ))}
            </ul>
          </details>
        ))}
      </div>
    );
  } else if (needPatient) {
    title = spec.label[lang];
    back = () => setSpec(null);
    body = (
      <div className="px-5 py-4">
        <p className="mb-2 text-sm font-medium">{t.ui.whichPatient}</p>
        <div className="relative">
          <IconSearch size={18} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-ink-faint" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t.patients.search} className={`${input} ps-9`} />
        </div>
        <ul className="mt-3 divide-y divide-line">
          {list.map((it) => (
            <li key={it.resource.id}>
              <button type="button" onClick={() => setPatient(it.resource.id)} className="flex w-full items-baseline justify-between gap-3 rounded px-1 py-2.5 text-start hover:bg-hover">
                <span className="text-sm font-semibold">{displayName(it.resource)}</span>
                <span className="text-xs text-ink-soft">{age(it.resource.birthDate)}</span>
              </button>
            </li>
          ))}
          {list.length === 0 && <li className="py-3 text-sm text-ink-soft">{fill(t.patients.none, { q: query })}</li>}
        </ul>
      </div>
    );
  } else {
    title = spec.label[lang];
    back = () => setSpec(null);
    body = (
      <form onSubmit={submit} className="flex min-h-full flex-col" noValidate>
        <div className="flex-1 space-y-4 px-5 py-4">
          {spec.help && (spec.showWarning
            ? <p className="rounded-md bg-amber-tint px-3 py-2 text-sm text-amber-ink">{spec.help[lang]}</p>
            : <p className="text-sm leading-relaxed text-ink-soft">{spec.help[lang]}</p>)}
          {spec.needsPatient && (
            <div className="flex items-center justify-between gap-3 rounded-md bg-hover px-3 py-2.5">
              <div className="min-w-0">
                <p className="eyebrow">{t.ui.forPatient}</p>
                <p className="truncate text-sm font-semibold">{p ? `${displayName(p)} · ${age(p.birthDate)}` : patient}</p>
              </div>
              {!init.order && (
                <button type="button" onClick={() => setPatient(null)} className="shrink-0 rounded px-2 py-1 text-xs font-medium text-sign hover:bg-white">{t.ui.change}</button>
              )}
            </div>
          )}
          {shown.map(field)}
          {spec.needsEncounter && ctx.encounter && <p className="text-xs text-ink-soft">{fill(t.ui.stayOf, { dept: deptName(dept, lang) })}</p>}
          {blockers.map((b) => (
            <p key={b} className="rounded-md bg-amber-tint px-3 py-2.5 text-sm text-amber-ink">{b}</p>
          ))}
          {error && (
            <div role="alert" className="rounded-md bg-alert-tint px-3 py-2.5 text-sm text-alert">
              <p className="font-medium">{error}</p>
              {raw && <p className="num mt-1 text-xs opacity-75" dir="ltr">{raw}</p>}
            </div>
          )}
        </div>
        <div className="sticky bottom-0 flex items-center justify-end gap-2 border-t border-line bg-white px-5 py-3">
          <Button variant="quiet" onClick={() => (init.type ? onClose() : setSpec(null))}>{t.ui.cancel}</Button>
          <Button type="submit" disabled={busy || !ctx.loaded || blockers.length > 0}>{busy ? t.ui.saving : t.ui.save}</Button>
        </div>
      </form>
    );
  }

  return (
    <div className="fixed inset-0 z-40">
      <div className="scrim absolute inset-0 bg-ink/25" onClick={onClose} aria-hidden />
      <div ref={panel} role="dialog" aria-modal="true" aria-labelledby="action-title"
        className="drawer absolute inset-y-0 end-0 flex w-full max-w-[28rem] flex-col bg-white shadow-float">
        <div className="flex h-14 shrink-0 items-center gap-2 border-b border-line px-3">
          {back && !init.type ? (
            <button type="button" onClick={back} aria-label={t.ui.back} className="grid size-8 place-items-center rounded-md text-ink-soft hover:bg-hover">
              <IconBack size={18} className="rtl:-scale-x-100" />
            </button>
          ) : <span className="w-2" />}
          <h2 id="action-title" className="flex-1 truncate text-base font-semibold">{title}</h2>
          <button type="button" onClick={onClose} aria-label={t.common.close} className="grid size-8 place-items-center rounded-md text-ink-soft hover:bg-hover">
            <IconClose size={18} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">{body}</div>
      </div>
    </div>
  );
}
