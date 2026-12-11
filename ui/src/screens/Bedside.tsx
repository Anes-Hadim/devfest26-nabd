"use client";

import { Tab, Tabs } from "@/components/Tabs";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError, Unreachable } from "@/api/client";
import { displayName, refId, type PatientRes } from "@/api/fhir";
import type { Grant, Order, Pool } from "@/api/types";
import { usePatients } from "@/api/usePatients";
import { usePoll } from "@/api/usePoll";
import { useNodeStatus } from "@/api/useNodeStatus";
import { useAllowedSpecs } from "@/actions/open";
import { useAuth } from "@/auth/AuthContext";
import AppShell from "@/components/AppShell";
import { IconAlert, IconCheck, IconClock, IconSearch } from "@/components/icons";
import { Button, Empty, Lamp, PageHeader, Tag } from "@/components/ui";
import { fill, useI18n } from "@/i18n";
import { useFormat } from "@/i18n/format";
import { term } from "@/i18n/operations";
import { explainRefusal } from "@/i18n/refusals";
import { deptName } from "@/i18n/places";
import { useAge } from "@/screens/Worklist";

type L = { fr: string; ar: string };
const S = {
  title: { fr: "Au lit du patient", ar: "بجانب سرير المريض" },
  scan: { fr: "Scanner le bracelet, ou taper un nom", ar: "امسح السوار أو اكتب اسما" },
  patients: { fr: "Patients du service", ar: "مرضى المصلحة" },
  noPatients: { fr: "Aucun patient pris en charge par ce service.", ar: "لا مريض تتكفل به هذه المصلحة." },
  cached: { fr: "Liste gardée sur la tablette ({t})", ar: "قائمة محفوظة على اللوحة ({t})" },
  bed: { fr: "Lit {b}", ar: "السرير {b}" },
  vitals: { fr: "Constantes", ar: "العلامات الحيوية" },
  tapToEnter: { fr: "Toucher pour saisir", ar: "المس للإدخال" },
  save: { fr: "Enregistrer", ar: "تسجيل" },
  cancel: { fr: "Annuler", ar: "إلغاء" },
  meds: { fr: "Médicaments à donner", ar: "أدوية يجب إعطاؤها" },
  noMeds: { fr: "Aucune prescription en attente d'administration.", ar: "لا وصفة في انتظار الإعطاء." },
  give: { fr: "Donné", ar: "أعطي" },
  given: { fr: "Donné à {t}", ar: "أعطي على {t}" },
  noStock: { fr: "Pas de réserve de ce médicament dans le service : demandez-la à la pharmacie.", ar: "لا مخزون لهذا الدواء في المصلحة: اطلبوه من الصيدلية." },
  left: { fr: "{n} en réserve dans le service", ar: "{n} في مخزون المصلحة" },
  note: { fr: "Note de soins", ar: "ملاحظة علاج" },
  notePh: { fr: "Par exemple : patient calme, douleur 3/10, perfusion en place.", ar: "مثلا: المريض هادئ، الألم 3/10، التسريب في مكانه." },
  saveNote: { fr: "Enregistrer la note", ar: "تسجيل الملاحظة" },
  recent: { fr: "Saisies récentes", ar: "الإدخالات الأخيرة" },
  noRecent: { fr: "Rien saisi pour ce patient depuis cette tablette.", ar: "لا شيء أدخل لهذا المريض من هذه اللوحة." },
  stPending: { fr: "Gardée sur la tablette", ar: "محفوظ على اللوحة" },
  stSent: { fr: "Enregistrée au poste", ar: "مسجل في الجهاز" },
  stFailed: { fr: "Refusée", ar: "مرفوض" },
  dismiss: { fr: "Retirer", ar: "إزالة" },
  syncOk: { fr: "Synchronisé", ar: "تمت المزامنة" },
  syncSending: { fr: "Envoi de {n} saisie(s) au poste…", ar: "جار إرسال {n} إدخال إلى الجهاز…" },
  syncOffline: {
    fr: "Wi-Fi perdu : {n} saisie(s) gardée(s) sur cette tablette. Elles partiront seules au retour du réseau.",
    ar: "انقطع الواي فاي: {n} إدخال محفوظ على هذه اللوحة. سترسل تلقائيا عند عودة الشبكة.",
  },
  syncOfflineEmpty: {
    fr: "Wi-Fi perdu : vous pouvez continuer, les saisies sont gardées sur la tablette.",
    ar: "انقطع الواي فاي: يمكنكم المواصلة، تحفظ الإدخالات على اللوحة.",
  },
  syncFailed: { fr: "{n} saisie(s) refusée(s) par le poste : voir le motif sous le patient.", ar: "{n} إدخال رفضه الجهاز: انظروا السبب تحت المريض." },
  invalid: { fr: "Entrez un nombre.", ar: "أدخلوا رقما." },
  notAllowed: { fr: "Votre rôle ne permet pas cette saisie.", ar: "دوركم لا يسمح بهذا الإدخال." },
} satisfies Record<string, L>;
type Key = keyof typeof S;
const fillL = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ""));

// Same measures and units as the action panel's "vitals.recorded" form.
const VITALS: { code: string; unit: string; label: L; step: string }[] = [
  { code: "Heart rate", unit: "/min", label: { fr: "Fréquence cardiaque", ar: "نبض القلب" }, step: "1" },
  { code: "Systolic blood pressure", unit: "mmHg", label: { fr: "Tension systolique", ar: "الضغط الانقباضي" }, step: "1" },
  { code: "Diastolic blood pressure", unit: "mmHg", label: { fr: "Tension diastolique", ar: "الضغط الانبساطي" }, step: "1" },
  { code: "Body temperature", unit: "°C", label: { fr: "Température", ar: "درجة الحرارة" }, step: "0.1" },
  { code: "Oxygen saturation", unit: "%", label: { fr: "Saturation SpO₂", ar: "تشبع الأكسجين" }, step: "1" },
  { code: "Respiratory rate", unit: "/min", label: { fr: "Fréquence respiratoire", ar: "معدل التنفس" }, step: "1" },
  { code: "Capillary glucose", unit: "g/L", label: { fr: "Glycémie capillaire", ar: "سكر الدم الشعيري" }, step: "0.01" },
];

// ------------------------------------------------------------- the tablet's queue

interface QItem {
  /** also the command_id: the node applies a resent command once */
  id: string;
  type: string;
  resource: Record<string, unknown>;
  body: Record<string, unknown>;
  patient: string;
  /** what the nurse sees in the list */
  what: string;
  at: number;
  state: "pending" | "sent" | "failed";
  error?: string;
}
// One queue per person: an entry is sent only under the session of the person who wrote it,
// never under the next user's on a shared PC.
const qkey = (user: string) => `nabd.bedside.queue.${user}`;
const KEEP_MS = 12 * 3600 * 1000;
const newId = () => `tab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

function loadQueue(user: string): QItem[] {
  if (!user) return [];
  try {
    const q = JSON.parse(localStorage.getItem(qkey(user)) ?? "[]") as QItem[];
    return q.filter((x) => x.state !== "sent" || Date.now() - x.at < KEEP_MS);
  } catch {
    return [];
  }
}

/** Entries are saved here first, then sent in order. A refusal stays visible with its reason. */
function useQueue(token: string | null, user: string) {
  const { lang } = useI18n();
  const [queue, setQueue] = useState<QItem[]>([]);
  const [reachable, setReachable] = useState(true);
  const busy = useRef(false);

  useEffect(() => setQueue(loadQueue(user)), [user]);
  const save = useCallback((f: (q: QItem[]) => QItem[]) => {
    setQueue((q) => {
      const next = f(q);
      if (user) localStorage.setItem(qkey(user), JSON.stringify(next));
      return next;
    });
  }, [user]);

  const flush = useCallback(async () => {
    if (!token || !user || busy.current) return;
    const pending = loadQueue(user).filter((x) => x.state === "pending");
    if (!pending.length) return;
    busy.current = true;
    try {
      for (const it of pending) {
        try {
          await api.command(token, it.type, it.resource, it.body, it.id);
          save((q) => q.map((x) => (x.id === it.id ? { ...x, state: "sent" } : x)));
          setReachable(true);
        } catch (e) {
          if (e instanceof Unreachable || (e instanceof ApiError && (e.status >= 500 || e.status === 401))) {
            setReachable(!(e instanceof Unreachable));
            break; // keep the order: try again later from this entry
          }
          const detail = e instanceof ApiError ? e.detail : String(e);
          save((q) => q.map((x) => (x.id === it.id ? { ...x, state: "failed", error: explainRefusal(detail, lang) ?? detail } : x)));
        }
      }
    } finally {
      busy.current = false;
    }
  }, [token, user, save, lang]);

  useEffect(() => {
    flush();
    const id = setInterval(flush, 2500);
    const on = () => flush();
    window.addEventListener("online", on);
    return () => {
      clearInterval(id);
      window.removeEventListener("online", on);
    };
  }, [flush]);

  const add = (it: Omit<QItem, "id" | "at" | "state">) => {
    save((q) => [...q, { ...it, id: newId(), at: Date.now(), state: "pending" }]);
    setTimeout(flush, 50);
  };
  const dismiss = (id: string) => save((q) => q.filter((x) => x.id !== id));
  return { queue, add, dismiss, reachable };
}

/** Last good copy of a read, kept on the tablet so a reload without Wi-Fi still shows the ward. */
function useCached<T>(key: string, fresh: T | null | undefined): { data: T | null; savedAt: number | null } {
  const [cached, setCached] = useState<{ data: T; at: number } | null>(null);
  useEffect(() => {
    try {
      const c = localStorage.getItem(key);
      if (c) setCached(JSON.parse(c));
    } catch {
      /* nothing kept */
    }
  }, [key]);
  useEffect(() => {
    if (fresh == null) return;
    const v = { data: fresh, at: Date.now() };
    localStorage.setItem(key, JSON.stringify(v));
    setCached(v);
  }, [key, fresh]);
  return { data: fresh ?? cached?.data ?? null, savedAt: fresh ? null : (cached?.at ?? null) };
}

// ------------------------------------------------------------- the page

interface WardPatient {
  id: string;
  encounter: string;
  name: string;
  sexAge: string;
  bed?: string;
}

export default function Bedside() {
  const { lang, t } = useI18n();
  const tr = (k: Key, v: Record<string, string | number> = {}) => fillL(S[k][lang], v);
  const fmt = useFormat();
  const age = useAge();
  const { token, user } = useAuth();
  const { status, state } = useNodeStatus(4000);
  const allowed = useAllowedSpecs();
  const may = (type: string) => allowed.some((s) => s.type === type);
  const { queue, add, dismiss, reachable } = useQueue(token, user?.user_id ?? "");

  const work = usePoll((tok) => api.worklist(tok), [], 10000);
  const pats = usePatients(20000);
  const esc = usePoll((tok) => api.escrow(tok).catch(() => null), [], 15000);
  const dept = status?.department ?? "";
  const scope = `${status?.hospital ?? ""}.${dept}.${user?.user_id ?? ""}`; // a copy per person: no one sees what only another role may read

  const freshWard = useMemo<WardPatient[] | null>(() => {
    if (!work.data || !pats.data) return null;
    const beds = new Map<string, string>();
    for (const p of esc.data?.pools ?? []) for (const [u, x] of Object.entries(p.units)) if (x.patient && x.state === "occupied") beds.set(x.patient, u);
    // the worklist gives references ("Patient/…", "Encounter/…"): keep bare ids
    return work.data.patients_here
      .filter((p) => p.patient)
      .map((p) => {
        const id = refId(p.patient);
        const r = pats.byId.get(id)?.resource as PatientRes | undefined;
        const sex = r?.gender === "male" ? t.common.male : r?.gender === "female" ? t.common.female : "";
        return {
          id,
          encounter: refId(p.encounter),
          name: r ? displayName(r) : id,
          sexAge: [sex, age(r?.birthDate)].filter(Boolean).join(t.listSep),
          bed: beds.get(id),
        };
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [work.data, pats.data, pats.byId, esc.data, lang]);
  const ward = useCached(`nabd.bedside.ward.${scope}`, freshWard);
  const grants = useCached(`nabd.bedside.escrow.${scope}`, esc.data ?? undefined);

  const [sel, setSel] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const list = (ward.data ?? []).filter((p) => !q.trim() || p.name.toLowerCase().includes(q.trim().toLowerCase()) || p.id === q.trim());
  const current = (ward.data ?? []).find((p) => p.id === sel) ?? null;

  const offline = state === "unreachable" || !reachable;
  const pending = queue.filter((x) => x.state === "pending").length;
  const failed = queue.filter((x) => x.state === "failed").length;

  return (
    <AppShell>
      <PageHeader eyebrow={dept ? deptName(dept, lang) : undefined} title={tr("title")} />

      {(failed > 0 || offline || pending > 0) && (
        <div
          role="status"
          aria-live="polite"
          className={`mb-4 flex items-center gap-3 rounded-lg px-4 py-3 text-sm ${
            failed ? "bg-alert-tint text-alert" : offline ? "bg-amber-tint text-amber-ink" : "bg-white"
          }`}
        >
          <Lamp state={failed ? "rebuilding" : offline ? "offline" : "connected"} />
          <span className="font-medium">
            {failed
              ? tr("syncFailed", { n: failed })
              : offline
                ? pending
                  ? tr("syncOffline", { n: pending })
                  : tr("syncOfflineEmpty")
                : pending
                  ? tr("syncSending", { n: pending })
                  : tr("syncOk")}
          </span>
        </div>
      )}

      <div className={current ? "grid gap-6 md:grid-cols-[17rem_minmax(0,1fr)] lg:grid-cols-[19rem_minmax(0,1fr)]" : ""}>
        {/* ---------------------------------------------------------------- patients */}
        <div className={current ? "hidden min-w-0 md:block" : "min-w-0"}>
          <form
            className="max-w-lg"
            onSubmit={(e) => {
              e.preventDefault();
              const hit = (ward.data ?? []).find((p) => p.id === q.trim()) ?? (list.length === 1 ? list[0] : null);
              if (hit) {
                setSel(hit.id);
                setQ("");
              }
            }}
          >
            <label htmlFor="scan" className="mb-1 block text-sm font-medium">
              {tr("scan")}
            </label>
            <div className="relative">
              <IconSearch size={20} className="pointer-events-none absolute start-3.5 top-1/2 -translate-y-1/2 text-ink-faint" />
              <input
                id="scan"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                autoComplete="off"
                enterKeyHint="search"
                className="h-12 w-full rounded-lg border border-rule bg-white ps-11 pe-3 text-base outline-none focus:border-sign"
              />
            </div>
          </form>

          <h2 className="mb-2 mt-5 flex items-center justify-between text-sm font-semibold">
            {tr("patients")}
            {ward.savedAt && <span className="text-xs font-normal text-amber-ink">{tr("cached", { t: fmt.time(ward.savedAt) })}</span>}
          </h2>
          {!ward.data ? (
            <div className="space-y-2">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-[4.5rem] animate-pulse rounded-lg bg-white shadow-panel" />
              ))}
            </div>
          ) : list.length === 0 ? (
            <Empty>{tr("noPatients")}</Empty>
          ) : (
            <ul className="divide-y divide-line overflow-hidden rounded-lg bg-white shadow-panel">
              {list.map((p) => {
                const on = p.id === sel;
                const waiting = queue.filter((x) => x.patient === p.id && x.state === "pending").length;
                const refused = queue.some((x) => x.patient === p.id && x.state === "failed");
                return (
                  <li key={p.id}>
                    <button
                      type="button"
                      onClick={() => setSel(p.id)}
                      aria-current={on ? "true" : undefined}
                      className={`flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-start hover:bg-hover focus-visible:-outline-offset-2 ${
                        on ? "bg-sign-tint text-sign" : "text-ink"
                      }`}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-base font-semibold">{p.name}</span>
                        <span className="block text-xs text-ink-soft">{p.bed && tr("bed", { b: p.bed })}</span>
                      </span>
                      {refused ? (
                        <IconAlert size={18} className="text-alert" />
                      ) : waiting > 0 ? (
                        <span className={`num grid h-6 min-w-6 place-items-center rounded-full bg-amber-tint px-1.5 text-xs font-semibold text-amber-ink`}>
                          {waiting}
                        </span>
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* ---------------------------------------------------------------- the patient */}
        {current && (
          <div className="min-w-0">
            <button type="button" onClick={() => setSel(null)} className="mb-3 inline-flex min-h-10 items-center gap-2 text-sm font-medium text-sign md:hidden">
              <span aria-hidden>{lang === "fr" ? "←" : "→"}</span> {tr("patients")}
            </button>
            <PatientPanel
              key={current.id}
              p={current}
              dept={dept}
              scope={scope}
              pools={grants.data?.pools ?? []}
              grants={grants.data?.grants ?? []}
              queue={queue.filter((x) => x.patient === current.id)}
              add={add}
              dismiss={dismiss}
              may={may}
              tr={tr}
            />
          </div>
        )}
      </div>
    </AppShell>
  );
}

function PatientPanel({
  p,
  dept,
  scope,
  pools,
  grants,
  queue,
  add,
  dismiss,
  may,
  tr,
}: {
  p: WardPatient;
  dept: string;
  scope: string;
  pools: Pool[];
  grants: Grant[];
  queue: QItem[];
  add: (it: Omit<QItem, "id" | "at" | "state">) => void;
  dismiss: (id: string) => void;
  may: (t: string) => boolean;
  tr: (k: Key, v?: Record<string, string | number>) => string;
}) {
  const { lang, t } = useI18n();
  const fmt = useFormat();
  const orders = usePoll((tok) => api.orders(tok, p.id), [p.id], 15000);
  const kept = useCached<Order[]>(`nabd.bedside.orders.${scope}.${p.id}`, orders.data?.items);
  const subject = { reference: `Patient/${p.id}` };
  const enc = p.encounter ? { encounter: { reference: `Encounter/${p.encounter}` } } : {};

  const rx = (kept.data ?? []).filter((o) => o.order.type === "medication.requested" && !o.done);
  const mine = grants.filter((g) => g.holder === dept && g.status === "active" && g.remaining > 0);
  const grantFor = (what: string) => {
    const word = what.toLowerCase().split(" ")[0];
    return mine.find((g) => (pools.find((x) => x.pool_id === g.pool_id)?.label ?? g.pool_id).toLowerCase().includes(word));
  };
  // what this tablet already gave, so the button turns into a time even before the node answers
  const givenAt = (ref: string) =>
    queue
      .filter(
        (x) => x.type === "medication.administered" && (x.resource.request as { reference?: string } | undefined)?.reference === ref && x.state !== "failed",
      )
      .at(-1)?.at;
  const lastVital = (code: string) =>
    queue.filter((x) => x.type === "vitals.recorded" && (x.resource.code as { text?: string }).text === code && x.state !== "failed").at(-1);

  return (
    <div className="space-y-4">
      <div className="rounded-lg bg-white px-5 py-4 shadow-panel">
        <p className="text-2xl font-semibold tracking-[-0.012em]">{p.name}</p>
        <p className="mt-0.5 text-sm text-ink-soft">
          {p.sexAge}
          {p.bed && <> · {tr("bed", { b: p.bed })}</>}
        </p>
      </div>

      <Tabs label={p.name}>
        {may("vitals.recorded") && (
          <Tab id="vitals" label={tr("vitals")}>
            <ul className="grid grid-cols-2 gap-2.5 lg:grid-cols-3 xl:grid-cols-4">
              {VITALS.map((v) => (
                <VitalTile
                  key={v.code}
                  v={v}
                  last={lastVital(v.code)}
                  tr={tr}
                  onSave={(n) =>
                    add({
                      type: "vitals.recorded",
                      patient: p.id,
                      what: `${v.label[lang]} ${n} ${v.unit}`,
                      resource: { subject, code: { text: v.code }, valueQuantity: { value: n, unit: v.unit }, ...enc },
                      body: {},
                    })
                  }
                />
              ))}
            </ul>
          </Tab>
        )}

        {may("medication.administered") && (
          <Tab id="meds" label={tr("meds")} count={rx.length}>
            {rx.length === 0 ? (
              <Empty>{tr("noMeds")}</Empty>
            ) : (
              <ul className="divide-y divide-line overflow-hidden rounded-lg bg-white shadow-panel">
                {rx.map((o) => {
                  const what = o.order.what ?? "";
                  const g = grantFor(what);
                  const at = givenAt(o.order.ref);
                  return (
                    <li key={o.order.ref} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-5 py-4">
                      <div className="min-w-0">
                        <p className="text-lg font-semibold">{term(what, lang)}</p>
                        <p className="text-sm text-ink-soft">
                          {fill(t.work.orderedBy, { dept: deptName(o.order.ordered_by, lang) })}
                          {g && <> · {tr("left", { n: g.remaining })}</>}
                        </p>
                        {!g && <p className="mt-1 text-sm text-amber-ink">{tr("noStock")}</p>}
                      </div>
                      {at ? (
                        <span className="inline-flex h-12 items-center gap-2 rounded-lg bg-sign-tint px-4 text-base font-semibold text-sign">
                          <IconCheck size={18} /> {tr("given", { t: fmt.time(at) })}
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={!g}
                          onClick={() =>
                            g &&
                            add({
                              type: "medication.administered",
                              patient: p.id,
                              what: `${term(what, lang)}`,
                              resource: {
                                subject,
                                medicationCodeableConcept: { text: pools.find((x) => x.pool_id === g.pool_id)?.label ?? what },
                                status: "completed",
                                request: { reference: o.order.ref },
                              },
                              body: { grant_id: g.grant_id, quantity: 1 },
                            })
                          }
                          className="inline-flex h-12 min-w-32 items-center justify-center gap-2 rounded-lg bg-sign px-5 text-base font-semibold text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.12)] transition-[background-color,transform] duration-150 hover:bg-sign-deep active:scale-[0.97] disabled:opacity-40"
                        >
                          <IconCheck size={18} /> {tr("give")}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Tab>
        )}

        {may("note.added") && (
          <Tab id="note" label={tr("note")}>
            <NoteBox
              tr={tr}
              onSave={(text) =>
                add({
                  type: "note.added",
                  patient: p.id,
                  what: text.length > 60 ? `${text.slice(0, 57)}…` : text,
                  resource: { subject, payload: [{ contentString: text }], ...enc },
                  body: {},
                })
              }
            />
          </Tab>
        )}

        <Tab id="recent" label={tr("recent")} count={queue.length} tone={queue.some((x) => x.state === "failed") ? "alert" : undefined}>
          {queue.length === 0 ? (
            <Empty>{tr("noRecent")}</Empty>
          ) : (
            <ul className="divide-y divide-line overflow-hidden rounded-lg bg-white shadow-panel">
              {[...queue].reverse().map((x) => (
                <li key={x.id} className="arrive px-5 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="min-w-0 text-base">
                      <span className="num me-3 text-sm text-ink-soft">{fmt.time(x.at)}</span>
                      {x.what}
                    </p>
                    {x.state === "sent" ? (
                      <Tag tone="ok">
                        <IconCheck size={12} /> {tr("stSent")}
                      </Tag>
                    ) : x.state === "pending" ? (
                      <Tag tone="warn">
                        <IconClock size={12} /> {tr("stPending")}
                      </Tag>
                    ) : (
                      <span className="flex items-center gap-2">
                        <Tag tone="alert">{tr("stFailed")}</Tag>
                        <Button size="sm" variant="quiet" onClick={() => dismiss(x.id)}>
                          {tr("dismiss")}
                        </Button>
                      </span>
                    )}
                  </div>
                  {x.error && <p className="mt-1 text-sm text-alert">{x.error}</p>}
                </li>
              ))}
            </ul>
          )}
        </Tab>
      </Tabs>
    </div>
  );
}

function VitalTile({
  v,
  last,
  onSave,
  tr,
}: {
  v: (typeof VITALS)[number];
  last?: QItem;
  onSave: (n: number) => void;
  tr: (k: Key, v?: Record<string, string | number>) => string;
}) {
  const { lang } = useI18n();
  const fmt = useFormat();
  const [open, setOpen] = useState(false);
  const [val, setVal] = useState("");
  const [bad, setBad] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);
  const value = (last?.resource.valueQuantity as { value?: number } | undefined)?.value;

  const submit = () => {
    const n = Number(val.replace(",", "."));
    if (!val.trim() || !Number.isFinite(n)) {
      setBad(true);
      return;
    }
    onSave(n);
    setOpen(false);
    setVal("");
    setBad(false);
  };

  if (!open)
    return (
      <li>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="flex min-h-[6.5rem] w-full flex-col rounded-lg bg-white px-4 py-3 text-start shadow-panel transition-[background-color,transform] duration-150 hover:bg-hover active:scale-[0.98]"
        >
          <span className="text-sm text-ink-soft">{v.label[lang]}</span>
          {value !== undefined ? (
            <span className="mt-auto">
              <span className="num text-2xl font-semibold">{value}</span>
              <span className="ms-1 text-sm text-ink-soft">{v.unit}</span>
              <span className="num block text-xs text-ink-soft">{fmt.time(last!.at)}</span>
            </span>
          ) : (
            <span className="mt-auto text-sm font-medium text-sign">{tr("tapToEnter")}</span>
          )}
        </button>
      </li>
    );

  return (
    <li className="col-span-2 rounded-lg bg-white px-4 py-3 shadow-[0_0_0_2px_var(--color-sign)]">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <label htmlFor={`v-${v.code}`} className="text-sm font-medium">
          {v.label[lang]}
        </label>
        <div className="mt-1.5 flex items-center gap-2">
          <div className="relative flex-1">
            <input
              ref={input}
              id={`v-${v.code}`}
              inputMode="decimal"
              dir="ltr"
              value={val}
              onChange={(e) => {
                setVal(e.target.value);
                setBad(false);
              }}
              aria-invalid={bad || undefined}
              className={`num h-14 w-full rounded-lg border bg-white ps-4 pe-16 text-2xl font-semibold outline-none focus:border-sign ${bad ? "border-alert" : "border-rule"}`}
            />
            <span className="pointer-events-none absolute end-4 top-1/2 -translate-y-1/2 text-base text-ink-soft" dir="ltr">
              {v.unit}
            </span>
          </div>
        </div>
        {bad && (
          <p role="alert" className="mt-1 text-sm text-alert">
            {tr("invalid")}
          </p>
        )}
        <div className="mt-2.5 flex gap-2">
          <button type="submit" className="h-12 flex-1 rounded-lg bg-sign text-base font-semibold text-white hover:bg-sign-deep active:scale-[0.98]">
            {tr("save")}
          </button>
          <button type="button" onClick={() => setOpen(false)} className="h-12 rounded-lg px-5 text-base font-medium text-ink-soft hover:bg-hover">
            {tr("cancel")}
          </button>
        </div>
      </form>
    </li>
  );
}

function NoteBox({ onSave, tr }: { onSave: (text: string) => void; tr: (k: Key, v?: Record<string, string | number>) => string }) {
  const [text, setText] = useState("");
  return (
    <section aria-labelledby="bs-note">
      <h2 id="bs-note" className="sr-only">
        <label htmlFor="bs-note-text">{tr("note")}</label>
      </h2>
      <textarea
        id="bs-note-text"
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={3}
        placeholder={tr("notePh")}
        className="w-full rounded-lg border border-rule bg-white px-4 py-3 text-base outline-none placeholder:text-ink-faint focus:border-sign"
      />
      <Button
        className="mt-2 h-12 px-5 text-base"
        disabled={!text.trim()}
        onClick={() => {
          onSave(text.trim());
          setText("");
        }}
      >
        {tr("saveNote")}
      </Button>
    </section>
  );
}
