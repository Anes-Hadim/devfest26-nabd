"use client";

import { Tab, Tabs } from "@/components/Tabs";

import { useCallback, useEffect, useState } from "react";
import { ApiError, control, CONTROL_URL, type Service } from "@/api/client";
import { SCENARIOS, type Scenario } from "@/demoScenarios";
import DetailRow from "@/components/DetailRow";
import AppShell from "@/components/AppShell";
import { Button, PageHeader, Tag } from "@/components/ui";
import NetworkMap from "@/components/NetworkMap";
import { useI18n } from "@/i18n";
import { deptName, hospitalName } from "@/i18n/places";

type L = { fr: string; ar: string };
const S = {
  title: { fr: "Démonstration : provoquer des pannes", ar: "العرض: إحداث أعطال" },
  down: { fr: "Le module de démonstration n'est pas lancé. Sur la machine de démo, lancez :", ar: "وحدة العرض غير مشغلة. على جهاز العرض شغلوا:" },
  key: { fr: "Clé d'administration", ar: "مفتاح الإدارة" },
  configure: { fr: "Configurer", ar: "إعداد" },
  scenarios: { fr: "Scénarios", ar: "السيناريوهات" },
  monitor: { fr: "Moniteur du réseau", ar: "مراقب الشبكة" },
  monitorHelp: {
    fr: "Toutes les machines, mises à jour toutes les 2 secondes. Chaque hôpital a son réseau local ; seules les passerelles se parlent entre hôpitaux.",
    ar: "كل الأجهزة، تحدث كل ثانيتين. لكل مستشفى شبكته المحلية؛ البوابات وحدها تتصل بين المستشفيات.",
  },
  running: { fr: "En cours…", ar: "جار التنفيذ…" },
  ok: { fr: "Fait", ar: "تم" },
  failed: { fr: "Échec", ar: "فشل" },
  output: { fr: "Sortie de la commande", ar: "مخرجات الأمر" },
  up: { fr: "en marche", ar: "يعمل" },
  isolated: { fr: "coupé du réseau", ar: "معزول عن الشبكة" },
  stopped: { fr: "arrêté", ar: "متوقف" },
  frozen: { fr: "figé", ar: "مجمد" },
  gateway: { fr: "Passerelle (lien entre hôpitaux)", ar: "البوابة (الربط بين المستشفيات)" },
  leader: { fr: "meneur", ar: "قائد" },
  follower: { fr: "suiveur", ar: "تابع" },
  pending: { fr: "{n} en attente d'envoi", ar: "{n} في انتظار الإرسال" },
  department: { fr: "Service", ar: "المصلحة" },
  hospital: { fr: "Hôpital", ar: "المستشفى" },
} satisfies Record<string, L>;

export default function Demo() {
  const { lang } = useI18n();
  const tr = (k: keyof typeof S, v: Record<string, string | number> = {}) => S[k][lang].replace(/\{(\w+)\}/g, (_, x) => String(v[x] ?? ""));
  const [items, setItems] = useState<Service[] | null>(null);
  const [down, setDown] = useState(false);
  const [admin, setAdmin] = useState("admin-dev");
  const [busy, setBusy] = useState<string | null>(null);
  const [log, setLog] = useState<{ id: string; ok: boolean; text: string } | null>(null);
  const [targets, setTargets] = useState<Record<string, string>>(Object.fromEntries(SCENARIOS.map((s) => [s.id, s.initial])));

  useEffect(() => setAdmin(localStorage.getItem("nabd.admin") ?? "admin-dev"), []);
  const refresh = useCallback(() => {
    control
      .services()
      .then((r) => {
        setItems(r.items);
        setDown(false);
      })
      .catch(() => setDown(true));
  }, []);
  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 2000);
    return () => clearInterval(t);
  }, [refresh]);

  const run = async (s: Scenario, steps: [string, string][] | "drill", label: string) => {
    setBusy(`${s.id}:${label}`);
    setLog(null);
    localStorage.setItem("nabd.admin", admin);
    const out: string[] = [];
    let ok = true;
    try {
      if (steps === "drill") {
        const r = await control.drill(admin, targets[s.id]);
        ok = r.ok;
        out.push(r.output);
      } else {
        for (const [a, t] of steps) {
          const r = await control.act(admin, a, t);
          ok &&= r.ok;
          out.push(`$ nabd.py ${a} ${t}\n${r.output.trim()}`);
        }
      }
    } catch (e) {
      ok = false;
      out.push(e instanceof ApiError ? `${e.status} ${e.detail}` : String(e));
    } finally {
      setLog({ id: s.id, ok, text: out.join("\n\n") });
      setBusy(null);
      refresh();
      window.dispatchEvent(new Event("nabd:changed"));
    }
  };

  const depts = (items ?? []).filter((i) => i.kind === "department").map((i) => i.name);
  const nameOf = (n: string) => {
    const [h, d] = n.split("/");
    return `${hospitalName(h, lang)} · ${deptName(d, lang)}`;
  };

  return (
    <AppShell>
      <PageHeader title={tr("title")} />
      {down ? (
        <div className="rounded-lg border border-dashed border-rule px-5 py-4 text-sm">
          <p className="text-ink-soft">{tr("down")}</p>
          <pre className="num mt-2 overflow-x-auto rounded-md bg-ink px-3 py-2 text-[13px] text-white" dir="ltr">
            python scripts/control.py
          </pre>
          <p className="num mt-2 text-xs text-ink-faint" dir="ltr">
            {CONTROL_URL}
          </p>
        </div>
      ) : (
        <Tabs label={tr("title")}>
          <Tab id="scenarios" label={tr("scenarios")} sheet>
            <div className="max-w-sm px-5 py-4">
              <label htmlFor="admin" className="mb-1 block text-sm font-medium">
                {tr("key")}
              </label>
              <input
                id="admin"
                type="password"
                value={admin}
                onChange={(e) => setAdmin(e.target.value)}
                dir="ltr"
                className="h-10 w-full rounded-md border border-rule bg-white px-3 text-sm outline-none focus:border-sign"
              />
            </div>
            <ol className="divide-y divide-line border-t border-line">
              {SCENARIOS.map((s) => (
                <DetailRow
                  key={s.id}
                  title={s.title[lang]}
                  action={tr("configure")}
                  summary={log?.id === s.id && <Tag tone={log.ok ? "ok" : "alert"}>{log.ok ? tr("ok") : tr("failed")}</Tag>}
                >
                  <p className="mb-4 text-sm text-ink-soft">{s.what[lang]}</p>
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    {s.pick && (
                      <select
                        aria-label={s.pick === "department" ? tr("department") : tr("hospital")}
                        value={targets[s.id]}
                        onChange={(e) => setTargets((x) => ({ ...x, [s.id]: e.target.value }))}
                        className="h-9 max-w-full rounded-md border border-rule bg-white px-2 text-sm outline-none focus:border-sign"
                      >
                        {(s.pick === "department" ? depts : ["H-A", "H-B", "H-C"]).map((v) => (
                          <option key={v} value={v}>
                            {s.pick === "department" ? nameOf(v) : hospitalName(v, lang)}
                          </option>
                        ))}
                      </select>
                    )}
                    <Button variant="danger" size="sm" disabled={!!busy} onClick={() => run(s, s.start.run(targets[s.id]), "start")}>
                      {busy === `${s.id}:start` ? tr("running") : s.start.label[lang]}
                    </Button>
                    {s.undo && (
                      <Button variant="secondary" size="sm" disabled={!!busy} onClick={() => run(s, s.undo!.run(targets[s.id]), "undo")}>
                        {busy === `${s.id}:undo` ? tr("running") : s.undo.label[lang]}
                      </Button>
                    )}
                  </div>
                  {log?.id === s.id && (
                    <div className="mt-4">
                      <p className="mb-1 text-xs font-semibold">
                        <Tag tone={log.ok ? "ok" : "alert"}>{log.ok ? tr("ok") : tr("failed")}</Tag> <span className="ms-1 text-ink-soft">{tr("output")}</span>
                      </p>
                      <pre className="num max-h-56 overflow-auto rounded-md bg-ink px-3 py-2 text-[12px] leading-relaxed text-white/90" dir="ltr">
                        {log.text || "—"}
                      </pre>
                    </div>
                  )}
                </DetailRow>
              ))}
            </ol>
          </Tab>

          <Tab id="monitor" label={tr("monitor")} count={items?.length}>
            <p className="mb-3 text-sm text-ink-soft">{tr("monitorHelp")}</p>
            {items && <NetworkMap items={items} />}
          </Tab>
        </Tabs>
      )}
    </AppShell>
  );
}
