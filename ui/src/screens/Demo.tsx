"use client";

import { useCallback, useEffect, useState } from "react";
import { ApiError, control, CONTROL_URL, type Service } from "@/api/client";
import AppShell from "@/components/AppShell";
import { Button, PageHeader, Section, Tag } from "@/components/ui";
import { useI18n } from "@/i18n";
import { deptName, hospitalName } from "@/i18n/places";

type L = { fr: string; ar: string };
const S = {
  title: { fr: "Démonstration : provoquer des pannes", ar: "العرض: إحداث أعطال" },
  intro: {
    fr: "Chaque bouton reproduit un incident réel : un câble arraché, un serveur éteint, un disque perdu. Pour chacun, la colonne « À regarder » dit ce qui doit se passer à l'écran. Ces boutons n'existent que sur la machine de démonstration.",
    ar: "كل زر يحاكي حادثا حقيقيا: كابل مقطوع، خادم مطفأ، قرص ضائع. لكل منها يقول عمود «ما يجب ملاحظته» ما يجب أن يحدث على الشاشة. هذه الأزرار موجودة فقط على جهاز العرض.",
  },
  down: { fr: "Le module de démonstration n'est pas lancé. Sur la machine de démo, lancez :", ar: "وحدة العرض غير مشغلة. على جهاز العرض شغلوا:" },
  key: { fr: "Clé d'administration", ar: "مفتاح الإدارة" },
  keyHelp: { fr: "Valeur de NABD_ADMIN_TOKEN (admin-dev par défaut).", ar: "قيمة NABD_ADMIN_TOKEN (admin-dev افتراضيا)." },
  scenarios: { fr: "Scénarios", ar: "السيناريوهات" },
  watch: { fr: "À regarder", ar: "ما يجب ملاحظته" },
  services: { fr: "État de toutes les machines", ar: "حالة كل الأجهزة" },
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

interface Scenario {
  id: string;
  title: L;
  what: L;
  watch: L;
  pick?: "department" | "hospital";
  start: { label: L; run: (target: string) => [string, string][] | "drill" };
  undo?: { label: L; run: (target: string) => [string, string][] };
  initial: string;
}

const SCENARIOS: Scenario[] = [
  {
    id: "isolate",
    title: { fr: "Couper un service du réseau", ar: "عزل مصلحة عن الشبكة" },
    what: { fr: "Comme un câble réseau arraché : le PC du service reste allumé mais ne joint plus personne.", ar: "مثل كابل شبكة مقطوع: يبقى جهاز المصلحة شغالا لكنه لا يتصل بأحد." },
    watch: {
      fr: "Le service continue de travailler (bandeau orange). Les autres services affichent ses données comme « copie de il y a … ». À la reconnexion, tout se rejoint seul, sans doublon.",
      ar: "تواصل المصلحة العمل (شريط برتقالي). تعرض المصالح الأخرى بياناتها كـ«نسخة منذ…». عند إعادة الربط يتزامن كل شيء تلقائيا دون تكرار.",
    },
    pick: "department",
    initial: "H-A/lab",
    start: { label: { fr: "Couper", ar: "قطع" }, run: (t) => [["isolate", t]] },
    undo: { label: { fr: "Reconnecter", ar: "إعادة الربط" }, run: (t) => [["reconnect", t]] },
  },
  {
    id: "power",
    title: { fr: "Éteindre le PC d'un service", ar: "إطفاء جهاز مصلحة" },
    what: { fr: "Une coupure de courant sur un poste.", ar: "انقطاع الكهرباء عن جهاز." },
    watch: {
      fr: "Les lits et le stock que ce service tient restent à lui : personne d'autre ne peut les donner. Au redémarrage, il rattrape ce qu'il a manqué.",
      ar: "تبقى الأسرة والمخزون التي تتحكم فيها المصلحة لها: لا يمكن لأحد آخر منحها. عند إعادة التشغيل تستدرك ما فاتها.",
    },
    pick: "department",
    initial: "H-A/ward",
    start: { label: { fr: "Éteindre", ar: "إطفاء" }, run: (t) => [["stop", t]] },
    undo: { label: { fr: "Rallumer", ar: "إعادة التشغيل" }, run: (t) => [["start", t]] },
  },
  {
    id: "hospital",
    title: { fr: "Perdre un hôpital entier", ar: "فقدان مستشفى كامل" },
    what: { fr: "La passerelle d'un hôpital s'arrête : il disparaît du réseau entre hôpitaux.", ar: "تتوقف بوابة مستشفى: يختفي من الشبكة بين المستشفيات." },
    watch: {
      fr: "Les deux autres hôpitaux restent majoritaires : transferts et lectures de dossiers continuent. Dans l'hôpital arrêté, les services soignent normalement.",
      ar: "يبقى المستشفيان الآخران أغلبية: تستمر التحويلات وقراءة الملفات. في المستشفى المتوقف تعالج المصالح بشكل عادي.",
    },
    pick: "hospital",
    initial: "H-C",
    start: { label: { fr: "Arrêter", ar: "إيقاف" }, run: (h) => [["kill", `gw:${h}`]] },
    undo: { label: { fr: "Relancer", ar: "إعادة التشغيل" }, run: (h) => [["start", `gw:${h}`]] },
  },
  {
    id: "majority",
    title: { fr: "Perdre la majorité", ar: "فقدان الأغلبية" },
    what: { fr: "Deux hôpitaux sur trois s'arrêtent en même temps.", ar: "يتوقف مستشفيان من ثلاثة في نفس الوقت." },
    watch: {
      fr: "Aucune décision commune n'est possible : un transfert est enregistré mais attend (Réseau → file d'envoi). Les soins locaux ne s'arrêtent pas. Au retour, la file part seule.",
      ar: "لا قرار مشترك ممكن: يسجل التحويل لكنه ينتظر (الشبكة ← قائمة الإرسال). العلاج المحلي لا يتوقف. عند العودة تنطلق القائمة تلقائيا.",
    },
    initial: "",
    start: { label: { fr: "Arrêter H-B et H-C", ar: "إيقاف H-B و H-C" }, run: () => [["kill", "gw:H-B"], ["kill", "gw:H-C"]] },
    undo: { label: { fr: "Relancer", ar: "إعادة التشغيل" }, run: () => [["start", "gw:H-B"], ["start", "gw:H-C"]] },
  },
  {
    id: "rebuild",
    title: { fr: "Remplacer un PC détruit", ar: "تعويض جهاز متلف" },
    what: { fr: "Le disque d'un service est perdu. Un PC neuf est installé à sa place.", ar: "ضاع قرص مصلحة. يركب جهاز جديد مكانه." },
    watch: {
      fr: "Le PC neuf part vide et récupère tout auprès de ses voisins, avec la même empreinte de données (écran Réseau). Pendant ce temps il refuse les saisies.",
      ar: "ينطلق الجهاز الجديد فارغا ويسترجع كل شيء من جيرانه بنفس بصمة البيانات (شاشة الشبكة). خلال ذلك يرفض الإدخالات.",
    },
    pick: "department",
    initial: "H-A/ward",
    start: { label: { fr: "Détruire et reconstruire", ar: "إتلاف وإعادة البناء" }, run: (t) => [["rebuild", t]] },
  },
  {
    id: "drill",
    title: { fr: "Perdre le disque d'un hôpital et restaurer", ar: "فقدان قرص مستشفى واسترجاعه" },
    what: {
      fr: "Sauvegarde chiffrée, puis tout l'hôpital s'arrête et ses données sont effacées. On restaure la sauvegarde et il rattrape ce que les autres ont fait entre-temps.",
      ar: "نسخة احتياطية مشفرة، ثم يتوقف المستشفى كله وتمحى بياناته. تسترجع النسخة ويستدرك ما فعله الآخرون خلال ذلك.",
    },
    watch: {
      fr: "Pendant la panne, les deux autres hôpitaux continuent. Le rapport compare les événements avant et après, et mesure le temps de retour au service (écran Réseau).",
      ar: "خلال العطل يستمر المستشفيان الآخران. يقارن التقرير الأحداث قبل وبعد ويقيس مدة العودة للخدمة (شاشة الشبكة).",
    },
    pick: "hospital",
    initial: "H-A",
    start: { label: { fr: "Lancer l'exercice", ar: "بدء التمرين" }, run: () => "drill" },
  },
];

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
    control.services().then((r) => { setItems(r.items); setDown(false); }).catch(() => setDown(true));
  }, []);
  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 3000);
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
  const stateLabel = (i: Service) => (i.state === "up" ? tr("up") : i.state === "isolated" ? tr("isolated") : i.state === "frozen" ? tr("frozen") : tr("stopped"));
  const dot = (i: Service) => (i.state === "up" ? "bg-lamp-ok" : i.state === "isolated" || i.state === "frozen" ? "bg-lamp-warn" : "bg-lamp-stop");
  const nameOf = (n: string) => {
    const [h, d] = n.split("/");
    return `${hospitalName(h, lang)} · ${deptName(d, lang)}`;
  };

  return (
    <AppShell>
      <PageHeader title={tr("title")} intro={tr("intro")} />
      {down ? (
        <div className="rounded-lg border border-dashed border-rule px-5 py-4 text-sm">
          <p className="text-ink-soft">{tr("down")}</p>
          <pre className="num mt-2 overflow-x-auto rounded-md bg-ink px-3 py-2 text-[13px] text-white" dir="ltr">python scripts/control.py</pre>
          <p className="num mt-2 text-xs text-ink-faint" dir="ltr">{CONTROL_URL}</p>
        </div>
      ) : (
        <div className="space-y-10">
          <div className="max-w-sm">
            <label htmlFor="admin" className="mb-1 block text-sm font-medium">{tr("key")}</label>
            <input id="admin" type="password" value={admin} onChange={(e) => setAdmin(e.target.value)} dir="ltr"
              className="h-10 w-full rounded-md border border-rule bg-white px-3 text-sm outline-none focus:border-sign" />
            <p className="mt-1 text-xs text-ink-soft">{tr("keyHelp")}</p>
          </div>

          <Section title={tr("scenarios")}>
            <ol className="divide-y divide-line">
              {SCENARIOS.map((s, n) => (
                <li key={s.id} className="grid gap-x-8 gap-y-3 px-5 py-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                  <div className="min-w-0">
                    <p className="text-base font-semibold"><span className="num me-2 text-ink-faint">{n + 1}</span>{s.title[lang]}</p>
                    <p className="mt-1 text-sm text-ink-soft">{s.what[lang]}</p>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      {s.pick && (
                        <select aria-label={s.pick === "department" ? tr("department") : tr("hospital")} value={targets[s.id]}
                          onChange={(e) => setTargets((x) => ({ ...x, [s.id]: e.target.value }))}
                          className="h-9 rounded-md border border-rule bg-white px-2 text-sm outline-none focus:border-sign">
                          {(s.pick === "department" ? depts : ["H-A", "H-B", "H-C"]).map((v) => (
                            <option key={v} value={v}>{s.pick === "department" ? nameOf(v) : hospitalName(v, lang)}</option>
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
                  </div>
                  <div className="rounded-md bg-sign-tint/60 px-4 py-3 text-sm">
                    <p className="eyebrow !text-sign">{tr("watch")}</p>
                    <p className="mt-1 leading-relaxed">{s.watch[lang]}</p>
                  </div>
                  {log?.id === s.id && (
                    <div className="lg:col-span-2">
                      <p className="mb-1 text-xs font-semibold">
                        <Tag tone={log.ok ? "ok" : "alert"}>{log.ok ? tr("ok") : tr("failed")}</Tag> <span className="ms-1 text-ink-soft">{tr("output")}</span>
                      </p>
                      <pre className="num max-h-56 overflow-auto rounded-md bg-ink px-3 py-2 text-[12px] leading-relaxed text-white/90" dir="ltr">{log.text || "—"}</pre>
                    </div>
                  )}
                </li>
              ))}
            </ol>
          </Section>

          <Section title={tr("services")} count={items?.length}>
            <ul className="grid divide-y divide-line sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-3">
              {(items ?? []).map((i) => {
                const raft = (i.status as { raft?: { state?: string } } | null)?.raft;
                const pend = (i.status as { outbox_pending?: number } | null)?.outbox_pending;
                return (
                  <li key={i.name} className="flex items-center gap-2.5 border-line px-5 py-2.5 text-sm sm:border-b">
                    <span aria-hidden className={`size-2.5 shrink-0 rounded-full ${dot(i)}`} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{i.kind === "gateway" ? `${hospitalName(i.hospital, lang)} · ${tr("gateway")}` : nameOf(i.name)}</span>
                      <span className="text-xs text-ink-soft">
                        {stateLabel(i)}
                        {raft?.state && i.state === "up" ? ` · ${raft.state === "leader" ? tr("leader") : tr("follower")}` : ""}
                        {pend ? ` · ${tr("pending", { n: pend })}` : ""}
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
          </Section>
        </div>
      )}
    </AppShell>
  );
}
