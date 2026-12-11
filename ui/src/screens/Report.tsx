"use client";

import { Tab, Tabs } from "@/components/Tabs";

import { useState } from "react";
import { api } from "@/api/client";
import { usePoll } from "@/api/usePoll";
import { useAuth } from "@/auth/AuthContext";
import AppShell from "@/components/AppShell";
import { Empty, LoadState, PageHeader } from "@/components/ui";
import { useI18n } from "@/i18n";
import { deptName, hospitalName } from "@/i18n/places";
import { term } from "@/i18n/operations";

const S = {
  title: { fr: "Activité de l'hôpital", ar: "نشاط المستشفى" },
  h24: { fr: "24 heures", ar: "24 ساعة" },
  d7: { fr: "7 jours", ar: "7 أيام" },
  d30: { fr: "30 jours", ar: "30 يوما" },
  period: { fr: "Période", ar: "الفترة" },
  inHospital: { fr: "Patients hospitalisés maintenant", ar: "المرضى المقيمون الآن" },
  movements: { fr: "Mouvements", ar: "الحركة" },
  beds: { fr: "Lits", ar: "الأسرة" },
  stock: { fr: "Stock", ar: "المخزون" },
  orders: { fr: "Demandes en attente", ar: "طلبات معلقة" },
  noBeds: { fr: "Aucun lit enregistré.", ar: "لا أسرّة مسجلة." },
  noStock: { fr: "Aucun stock enregistré.", ar: "لا مخزون مسجل." },
  noOrders: { fr: "Aucune demande en attente.", ar: "لا طلبات منتظرة." },
  overdue: { fr: "{n} déclaration(s) à l'état civil en retard sur le délai légal.", ar: "{n} تصريح(ات) للحالة المدنية متأخرة عن الأجل القانوني." },
  stale: { fr: "Chiffres incomplets : sans nouvelles de {list}.", ar: "أرقام غير كاملة: لا أخبار من {list}." },
  lateDecl: { fr: "Déclarations en retard", ar: "تصريحات متأخرة" },
  inStore: { fr: "en réserve", ar: "في المخزن" },
  reserved: { fr: "confiés aux services", ar: "مسلمة للمصالح" },
} as const;

const COUNTS: [string, { fr: string; ar: string }][] = [
  ["admissions", { fr: "Admissions", ar: "القبول" }],
  ["discharges", { fr: "Sorties", ar: "الخروج" }],
  ["births", { fr: "Naissances", ar: "الولادات" }],
  ["deaths", { fr: "Décès", ar: "الوفيات" }],
  ["referrals_sent", { fr: "Transferts envoyés", ar: "التحويلات المرسلة" }],
  ["arrivals", { fr: "Patients transférés reçus", ar: "المرضى المحولون المستقبلون" }],
  ["operations_booked", { fr: "Interventions programmées", ar: "العمليات المبرمجة" }],
  ["lab_results_released", { fr: "Résultats de laboratoire", ar: "نتائج المخبر" }],
  ["imaging_reports", { fr: "Comptes rendus d'imagerie", ar: "تقارير الأشعة" }],
  ["dispensings", { fr: "Délivrances pharmacie", ar: "صرف الأدوية" }],
  ["blood_issues", { fr: "Délivrances de sang", ar: "تسليم الدم" }],
];

const POOLS: Record<string, { fr: string; ar: string }> = {
  "Cardiology beds": { fr: "Lits de cardiologie", ar: "أسرة أمراض القلب" },
  "Maternity beds": { fr: "Lits de maternité", ar: "أسرة الأمومة" },
};

export default function Report() {
  const { lang, t } = useI18n();
  const { user } = useAuth();
  const [hours, setHours] = useState(24);
  const tr = (k: keyof typeof S, v: Record<string, string | number> = {}) => S[k][lang].replace(/\{(\w+)\}/g, (_, x) => String(v[x] ?? ""));
  const r = usePoll((tok) => api.activity(tok, hours), [hours], 15000);
  const d = r.data;

  const periods: [number, keyof typeof S][] = [
    [24, "h24"],
    [168, "d7"],
    [720, "d30"],
  ];
  const switcher = (
    <div role="radiogroup" aria-label={tr("period")} className="inline-flex rounded-md bg-hover p-0.5">
      {periods.map(([h, k]) => (
        <button
          key={h}
          type="button"
          role="radio"
          aria-checked={hours === h}
          onClick={() => setHours(h)}
          className={`h-8 rounded px-3 text-sm ${hours === h ? "bg-white font-semibold text-ink shadow-panel" : "text-ink-soft hover:text-ink"}`}
        >
          {tr(k)}
        </button>
      ))}
    </div>
  );

  return (
    <AppShell>
      <PageHeader eyebrow={hospitalName(user?.hospital ?? "", lang)} title={tr("title")} aside={switcher} />
      {!d ? (
        <LoadState error={r.error} loading={r.loading} onRetry={r.reload} />
      ) : (
        <div className="space-y-4">
          {(d.declarations_overdue > 0 || d.stale_departments.length > 0) && (
            <div className="space-y-2">
              {d.declarations_overdue > 0 && (
                <p className="rounded-md bg-alert-tint px-4 py-3 text-sm font-medium text-alert">{tr("overdue", { n: d.declarations_overdue })}</p>
              )}
              {d.stale_departments.length > 0 && (
                <p className="rounded-md bg-amber-tint px-4 py-3 text-sm text-amber-ink">
                  {tr("stale", { list: d.stale_departments.map((x) => deptName(x, lang)).join(t.listSep) })}
                </p>
              )}
            </div>
          )}

          <Tabs label={tr("title")}>
            <Tab id="movements" label={tr("movements")}>
              <div className="mb-4 flex items-baseline gap-4">
                <span className="num text-[2.75rem] font-semibold leading-none tracking-[-0.02em] text-sign">{d.patients_in_hospital}</span>
                <span className="text-base text-ink-soft">{tr("inHospital")}</span>
              </div>

              <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg bg-line shadow-panel sm:grid-cols-3 lg:grid-cols-4">
                {COUNTS.map(([k, l]) => (
                  <div key={k} className="bg-white px-4 py-3.5">
                    <dt className="text-sm text-ink-soft">{l[lang]}</dt>
                    <dd className={`num mt-1 text-2xl font-semibold ${d.counts[k] ? "text-ink" : "text-ink-faint"}`}>{d.counts[k] ?? 0}</dd>
                  </div>
                ))}
                <div className={d.declarations_overdue ? "bg-alert-tint px-4 py-3.5" : "bg-white px-4 py-3.5"}>
                  <dt className={`text-sm ${d.declarations_overdue ? "text-alert" : "text-ink-soft"}`}>{tr("lateDecl")}</dt>
                  <dd className={`num mt-1 text-2xl font-semibold ${d.declarations_overdue ? "text-alert" : "text-ink-faint"}`}>{d.declarations_overdue}</dd>
                </div>
              </dl>
            </Tab>

            <Tab sheet={d.beds.length > 0} id="beds" label={tr("beds")}>
              {d.beds.length === 0 ? (
                <Empty>{tr("noBeds")}</Empty>
              ) : (
                <ul className="divide-y divide-line">
                  {d.beds.map((b) => (
                    <li key={b.pool} className="px-5 py-3">
                      <div className="flex items-baseline justify-between gap-3 text-sm">
                        <span className="font-medium">
                          {POOLS[b.pool]?.[lang] ?? b.pool} <span className="font-normal text-ink-soft">· {deptName(b.owner, lang)}</span>
                        </span>
                        <span className="num">
                          {b.occupied} / {b.total}
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-line">
                        <div
                          className={`h-full rounded-full ${b.occupied / Math.max(1, b.total) > 0.85 ? "bg-alert" : "bg-sign"}`}
                          style={{ width: `${(100 * b.occupied) / Math.max(1, b.total)}%` }}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Tab>
            <Tab sheet={d.stock.length > 0} id="stock" label={tr("stock")}>
              {d.stock.length === 0 ? (
                <Empty>{tr("noStock")}</Empty>
              ) : (
                <ul className="divide-y divide-line">
                  {d.stock.map((s) => (
                    <li key={s.item} className="flex flex-wrap items-baseline justify-between gap-3 px-5 py-3 text-sm">
                      <span className="font-medium">
                        {term(s.item, lang)} <span className="font-normal text-ink-soft">· {deptName(s.owner, lang)}</span>
                      </span>
                      <span className="text-ink-soft">
                        <span className="num font-semibold text-ink">{s.in_store}</span> {tr("inStore")} ·{" "}
                        <span className="num">{s.reserved_in_departments}</span> {tr("reserved")}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Tab>
            <Tab sheet id="orders" label={tr("orders")} count={Object.keys(d.open_orders_by_department).length}>
              {Object.keys(d.open_orders_by_department).length === 0 ? (
                <Empty>{tr("noOrders")}</Empty>
              ) : (
                <ul className="divide-y divide-line">
                  {Object.entries(d.open_orders_by_department)
                    .sort((a, b) => b[1] - a[1])
                    .map(([dep, n]) => (
                      <li key={dep} className="flex justify-between px-5 py-3 text-sm">
                        <span>{deptName(dep, lang)}</span>
                        <span className="num font-semibold">{n}</span>
                      </li>
                    ))}
                </ul>
              )}
            </Tab>
          </Tabs>
        </div>
      )}
    </AppShell>
  );
}
