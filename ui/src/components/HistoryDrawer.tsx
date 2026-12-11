"use client";

import { useEffect, useRef } from "react";
import { api } from "@/api/client";
import { hlcMs } from "@/api/fhir";
import { usePoll } from "@/api/usePoll";
import { fill, useI18n } from "@/i18n";
import { useFormat } from "@/i18n/format";
import { opLabel, typeLabel } from "@/i18n/operations";
import { deptName } from "@/i18n/places";
import { LoadState } from "@/components/ui";

const FIELDS: Record<string, { fr: string; ar: string }> = {
  name: { fr: "nom", ar: "الاسم" },
  gender: { fr: "sexe", ar: "الجنس" },
  birthDate: { fr: "date de naissance", ar: "تاريخ الميلاد" },
  telecom: { fr: "téléphone", ar: "الهاتف" },
  address: { fr: "adresse", ar: "العنوان" },
  identifier: { fr: "identifiants", ar: "المعرفات" },
  status: { fr: "statut", ar: "الحالة" },
  subject: { fr: "patient", ar: "المريض" },
  code: { fr: "examen", ar: "الفحص" },
  valueQuantity: { fr: "valeur", ar: "القيمة" },
  valueString: { fr: "valeur", ar: "القيمة" },
  conclusion: { fr: "conclusion", ar: "الخلاصة" },
  class: { fr: "type de séjour", ar: "نوع الإقامة" },
  reasonCode: { fr: "motif", ar: "السبب" },
  link: { fr: "lien de doublon", ar: "ربط الملفات" },
  active: { fr: "actif", ar: "نشط" },
};
const SKIP = new Set(["id", "resourceType", "meta"]);

/** Every version of one item: who changed what, when, from which department. */
export default function HistoryDrawer({ type, id, title, onClose }: { type: string; id: string; title: string; onClose: () => void }) {
  const { t, lang } = useI18n();
  const fmt = useFormat();
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const h = usePoll((tok) => api.history(tok, type, id), [type, id]);

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onCloseRef.current();
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      prev?.focus();
    };
  }, []);

  const items = h.data?.items ?? [];
  return (
    <div className="fixed inset-0 z-40">
      <div className="absolute inset-0 bg-ink/40" onClick={onClose} aria-hidden />
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="history-title"
        className="drawer absolute inset-y-0 end-0 flex w-full max-w-[30rem] flex-col bg-tile shadow-[0_0_0_1px_var(--color-line)]"
      >
        <div className="flex items-start justify-between gap-4 border-b border-line bg-white px-6 py-5">
          <div className="min-w-0">
            <p className="text-sm text-ink-soft">{typeLabel(type, lang)}</p>
            <h2 id="history-title" className="truncate text-xl font-bold">{title}</h2>
            <p className="mt-1 text-base text-ink-soft">{t.history.intro}</p>
          </div>
          <button ref={closeRef} type="button" onClick={onClose} className="h-10 shrink-0 rounded-md border-2 border-rule px-3 font-bold hover:border-sign hover:text-sign">
            {t.common.close}
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-5">
          <LoadState error={h.error} loading={h.loading && !h.data} onRetry={h.reload} />
          {h.data && items.length === 0 && <p className="text-ink-soft">{t.history.empty}</p>}
          <ol className="relative border-s-2 border-line ps-6">
            {[...items].reverse().map((ev, i) => {
              const n = items.length - i;
              const ms = hlcMs(ev.hlc);
              const fields = Object.keys(ev.resource ?? {}).filter((k) => !SKIP.has(k)).map((k) => FIELDS[k]?.[lang] ?? k);
              return (
                <li key={ev.event_id} className="relative pb-6 last:pb-0">
                  <span aria-hidden className={`absolute -start-[1.95rem] top-1 size-3.5 rounded-full border-2 border-tile ${i === 0 ? "bg-sign" : "bg-rule"}`} />
                  <p className="text-sm text-ink-soft">
                    {fill(t.history.version, { n })}
                    {ms ? `${t.listSep}${fmt.dateTime(ms)}` : ""}
                  </p>
                  <p className="text-base font-bold">{opLabel(ev.type, lang)}</p>
                  <p className="text-base">
                    {t.roles[ev.author.role] ?? ev.author.role}{" "}
                    <span className="text-ink-soft">({ev.author.user_id})</span>
                  </p>
                  <p className="text-sm text-ink-soft">{fill(t.history.from, { dept: deptName(ev.origin.department, lang) })}</p>
                  {n > 1 && fields.length > 0 && (
                    <p className="mt-1 text-sm">{fill(t.history.changed, { fields: fields.join(t.listSep) })}</p>
                  )}
                  {n === 1 && <p className="mt-1 text-sm">{t.history.created}</p>}
                  {!ev._applied && <p className="mt-1 text-sm font-bold text-amber-ink">{t.history.notApplied}</p>}
                </li>
              );
            })}
          </ol>
        </div>
      </aside>
    </div>
  );
}
