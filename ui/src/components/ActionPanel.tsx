"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api, ApiError, Unreachable, type CommandResult } from "@/api/client";
import { ageParts, displayName, identifier, refId, updatedMs } from "@/api/fhir";
import type { Order, Pool } from "@/api/types";
import { useCatalog } from "@/api/useCatalog";
import { useNodeStatus } from "@/api/useNodeStatus";
import { usePatients } from "@/api/usePatients";
import { useAuth } from "@/auth/AuthContext";
import { GROUPS, SPECS, type Field, type Spec } from "@/actions/specs";
import { IconBack, IconCheck, IconChevron, IconClose, IconSearch } from "@/components/icons";
import { Button } from "@/components/ui";
import { fill, useI18n } from "@/i18n";

const input =
  "h-10 w-full rounded-md border border-rule bg-white px-3 text-base outline-none transition-[border-color,box-shadow] placeholder:text-ink-faint focus:border-sign focus:shadow-[0_0_0_3px_color-mix(in_oklch,var(--color-sign)_18%,transparent)]";

/**
 * "Nouvelle saisie": everything this role may record on this PC, from one
 * place. Pick the patient (already chosen when opened from a file), pick what
 * happened, fill two or three fields. The server checks every rule; its refusal
 * is shown as it is, because it says exactly why (bed held elsewhere, consent
 * refused, stock exhausted).
 */
export default function ActionPanel({ onClose }: { onClose: () => void }) {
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
  const [patient, setPatient] = useState<string | null>(fromFile);
  const [spec, setSpec] = useState<Spec | null>(null);
  const [query, setQuery] = useState("");
  const [values, setValues] = useState<Record<string, string>>({});
  const [ctx, setCtx] = useState<{ encounter: string | null; orders: Order[]; pools: Pool[] }>({ encounter: null, orders: [], pools: [] });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<CommandResult | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const commandId = useRef<string>("");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    panel.current?.querySelector<HTMLElement>("input,select,textarea,button[data-first]")?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, spec, patient, done]);

  const allowed = useMemo(() => {
    const mine = new Set(catalog?.operations.filter((o) => user && o.roles.includes(user.role)).map((o) => o.type));
    return SPECS.filter((s) => mine.has(s.type));
  }, [catalog, user]);

  // what the form needs about this patient: open encounter, open orders, beds
  useEffect(() => {
    if (!token || !spec) return;
    let alive = true;
    (async () => {
      const needsOrders = spec.fields.some((f) => f.kind === "order");
      const needsBeds = spec.fields.some((f) => f.kind === "bed") || spec.type === "encounter.discharged";
      const [enc, wl, esc] = await Promise.all([
        patient && (spec.needsEncounter || spec.needsPatient)
          ? api.resources(token, "Encounter", patient).catch(() => ({ items: [] }))
          : Promise.resolve({ items: [] }),
        needsOrders ? api.worklist(token).catch(() => null) : Promise.resolve(null),
        needsBeds ? api.escrow(token).catch(() => null) : Promise.resolve(null),
      ]);
      if (!alive) return;
      const open = enc.items
        .filter((e) => !["finished", "cancelled"].includes(e.resource.status ?? "") && e.freshness.authoritative)
        .sort((a, b) => (updatedMs(b.resource) ?? 0) - (updatedMs(a.resource) ?? 0))[0];
      setCtx({
        encounter: open?.resource.id ?? null,
        orders: (wl?.to_do ?? []).filter((o) => !patient || refId(o.order.patient) === patient),
        pools: esc?.pools ?? [],
      });
    })();
    return () => {
      alive = false;
    };
  }, [token, spec, patient]);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    const items = [...(patients?.items ?? [])].sort((a, b) => (updatedMs(b.resource) ?? 0) - (updatedMs(a.resource) ?? 0));
    if (!q) return items.slice(0, 8);
    return items.filter((it) => `${displayName(it.resource)} ${identifier(it.resource, "urn:dz:nin") ?? ""} ${it.resource.id}`.toLowerCase().includes(q)).slice(0, 12);
  }, [patients, query]);

  const p = patient ? patients?.items.find((it) => it.resource.id === patient)?.resource : undefined;
  const dept = status?.department ?? "";
  const freeBeds = ctx.pools.flatMap((pool) =>
    pool.kind === "units"
      ? Object.entries(pool.units)
          .filter(([, u]) => u.state === "free" && (u.holder ?? pool.owner) === dept)
          .map(([unit]) => ({ value: `${pool.pool_id}|${unit}`, label: `${unit} · ${pool.label ?? pool.pool_id}` }))
      : [],
  );

  const choose = (s: Spec) => {
    setSpec(s);
    setValues({});
    setError(null);
    commandId.current = `ui-${crypto.randomUUID()}`;
  };

  const blockers: string[] = [];
  if (spec?.needsEncounter && !ctx.encounter) blockers.push(t.ui.noEncounter);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !spec || busy) return;
    const missing = spec.fields.filter((f) => "required" in f && f.required && !values[f.key]?.trim());
    if (missing.length) {
      setError(fill(t.ui.missing, { list: missing.map((f) => f.label[lang]).join(t.listSep) }));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { resource, body } = spec.build(values, { patient, encounter: ctx.encounter, orders: ctx.orders, pools: ctx.pools, department: dept });
      const r = await api.command(token, spec.type, resource, body ?? {}, commandId.current);
      setDone(r);
      window.dispatchEvent(new Event("nabd:changed"));
    } catch (err) {
      setError(
        err instanceof ApiError
          ? fill(t.ui.refused, { detail: err.detail })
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
    const label = (
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium">
        {f.label[lang]}
        {"required" in f && f.required ? null : f.kind !== "check" && <span className="ms-1.5 font-normal text-ink-faint">{t.ui.optional}</span>}
      </label>
    );
    if (f.kind === "check")
      return (
        <label key={f.key} className="flex h-10 cursor-pointer items-center gap-2.5 text-sm font-medium">
          <input id={id} type="checkbox" checked={!!values[f.key]} onChange={(e) => set(e.target.checked ? "1" : "")} className="size-4 accent-[var(--color-sign)]" />
          {f.label[lang]}
        </label>
      );
    if (f.kind === "select" || f.kind === "order" || f.kind === "bed") {
      const opts =
        f.kind === "select"
          ? f.options.map((o) => ({ value: o.value, label: o.label[lang] }))
          : f.kind === "order"
            ? ctx.orders.filter((o) => o.order.type === f.orderType).map((o) => ({ value: o.order.ref, label: o.order.what ?? o.order.ref }))
            : freeBeds;
      return (
        <div key={f.key}>
          {label}
          <select id={id} value={values[f.key] ?? ""} onChange={(e) => set(e.target.value)} className={`${input} appearance-none bg-[length:16px] bg-[position:right_0.75rem_center] bg-no-repeat pe-9 rtl:bg-[position:left_0.75rem_center]`}
            style={{ backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20' fill='none' stroke='%23667' stroke-width='1.6'%3E%3Cpath d='m6 8 4 4 4-4'/%3E%3C/svg%3E\")" }}>
            <option value="">{opts.length ? t.ui.choose : f.kind === "bed" ? t.ui.noBed : f.kind === "order" ? t.ui.noOrder : t.ui.choose}</option>
            {opts.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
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
          <textarea {...common} rows={4} className={`${input} h-auto py-2 leading-relaxed`} />
        ) : (
          <>
            <input {...common} type={f.kind === "number" ? "text" : f.kind} inputMode={f.kind === "number" ? "decimal" : undefined}
              list={f.suggest ? `${id}-list` : undefined} className={`${input} ${f.kind === "number" ? "num" : ""}`} autoComplete="off" />
            {f.suggest && (
              <datalist id={`${id}-list`}>
                {f.suggest.map((s) => <option key={s} value={s} />)}
              </datalist>
            )}
          </>
        )}
        {f.hint && <p className="mt-1 text-xs text-ink-soft">{f.hint[lang]}</p>}
      </div>
    );
  };

  // -------- steps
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
        <p className="mt-1 text-sm text-ink-soft">{t.ui.savedHelp}</p>
        <p dir="ltr" className="num mt-3 text-xs text-ink-faint">{done.event_id}</p>
        <div className="mt-6 flex flex-wrap gap-2">
          {(newPatient || patient) && (
            <Button onClick={() => { router.push(`/patient/?id=${encodeURIComponent(newPatient ?? patient!)}`); onClose(); }}>{t.ui.openFile}</Button>
          )}
          <Button variant="secondary" onClick={() => { setDone(null); setSpec(null); if (newPatient) setPatient(newPatient); }}>{t.ui.another}</Button>
        </div>
      </div>
    );
  } else if (!spec) {
    const groups = (Object.keys(GROUPS) as Spec["group"][]).map((g) => [g, allowed.filter((s) => s.group === g)] as const).filter(([, s]) => s.length);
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
        {!catalog && <p className="px-2 py-4 text-sm text-ink-soft">{t.common.loading}</p>}
        {catalog && groups.length === 0 && <p className="px-2 py-4 text-sm text-ink-soft">{t.ui.nothing}</p>}
        {groups.map(([g, specs]) => (
          <div key={g} className="mb-2">
            <p className="eyebrow px-2 pb-1 pt-3">{GROUPS[g][lang]}</p>
            <ul>
              {specs.map((s, i) => (
                <li key={s.type}>
                  <button type="button" data-first={i === 0 && g === groups[0][0] ? "" : undefined} onClick={() => choose(s)}
                    className="group flex w-full items-center justify-between gap-3 rounded-md px-2 py-2 text-start text-sm hover:bg-hover">
                    <span className="font-medium">{s.label[lang]}</span>
                    <IconChevron size={16} className="text-ink-faint transition-transform group-hover:translate-x-0.5 rtl:-scale-x-100 rtl:group-hover:-translate-x-0.5" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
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
          {spec.needsPatient && (
            <div className="flex items-center justify-between gap-3 rounded-md bg-hover px-3 py-2.5">
              <div className="min-w-0">
                <p className="eyebrow">{t.ui.forPatient}</p>
                <p className="truncate text-sm font-semibold">{p ? `${displayName(p)} · ${age(p.birthDate)}` : patient}</p>
              </div>
              <button type="button" onClick={() => setPatient(null)} className="shrink-0 rounded px-2 py-1 text-xs font-medium text-sign hover:bg-white">{t.ui.change}</button>
            </div>
          )}
          {spec.fields.map(field)}
          {spec.type === "encounter.discharged" && <p className="text-sm text-ink-soft">{t.ui.dischargeHelp}</p>}
          {blockers.map((b) => (
            <p key={b} className="rounded-md bg-amber-tint px-3 py-2.5 text-sm text-amber-ink">{b}</p>
          ))}
          {error && <p role="alert" className="rounded-md bg-alert-tint px-3 py-2.5 text-sm text-alert">{error}</p>}
        </div>
        <div className="sticky bottom-0 flex items-center justify-end gap-2 border-t border-line bg-white px-5 py-3">
          <Button variant="quiet" onClick={() => setSpec(null)}>{t.ui.cancel}</Button>
          <Button type="submit" disabled={busy || blockers.length > 0}>{busy ? t.ui.saving : t.ui.save}</Button>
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
          {back ? (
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
