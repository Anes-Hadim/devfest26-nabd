"use client";

import { gatewayFor } from "@/api/nodes";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { ApiError, gateway, network, Unreachable, type GatewayStatus, type Member } from "@/api/client";
import { useNodeStatus } from "@/api/useNodeStatus";
import { useAuth } from "@/auth/AuthContext";
import AppShell from "@/components/AppShell";
import { IconCheck, IconShield } from "@/components/icons";
import { Button, Empty, Lamp, LoadState, PageHeader, Section, Tag } from "@/components/ui";
import { useI18n } from "@/i18n";
import { typeLabel } from "@/i18n/operations";
import { hospitalName } from "@/i18n/places";

type L = { fr: string; ar: string };
const S = {
  title: { fr: "Établissements du réseau", ar: "مؤسسات الشبكة" },
  intro: {
    fr: "Qui fait partie du réseau Nabd, et avec quels droits. Aucun registre central : chaque entrée est votée par les hôpitaux et inscrite dans leur journal commun.",
    ar: "من ينتمي إلى شبكة نبض وبأي صلاحيات. لا يوجد سجل مركزي: كل انضمام يصوت عليه المستشفيات ويسجل في سجلها المشترك.",
  },
  hospitals: { fr: "Hôpitaux", ar: "المستشفيات" },
  hospitalsHelp: {
    fr: "Ils votent : une décision commune (accès à un dossier, entrée d'un membre) est valable quand la majorité d'entre eux l'a inscrite.",
    ar: "يصوتون: يكون القرار المشترك (الدخول إلى ملف، انضمام عضو) صالحا عندما تسجله أغلبيتهم.",
  },
  partners: { fr: "Partenaires", ar: "الشركاء" },
  partnersHelp: {
    fr: "Laboratoires, pharmacies, cliniques : ils publient ce qu'ils ont le droit de publier et consultent avec les mêmes règles, mais ne votent pas.",
    ar: "مخابر، صيدليات، عيادات: ينشرون ما يحق لهم نشره ويطلعون بنفس القواعد، لكنهم لا يصوتون.",
  },
  pending: { fr: "Adhésions en attente d'accord", ar: "انضمامات في انتظار الموافقة" },
  pendingHelp: {
    fr: "Un membre devient actif quand la majorité des hôpitaux a donné son accord. Chaque hôpital vote depuis sa propre passerelle.",
    ar: "يصبح العضو نشطا عندما توافق أغلبية المستشفيات. يصوت كل مستشفى من بوابته الخاصة.",
  },
  noPending: { fr: "Aucune adhésion en attente.", ar: "لا انضمام في الانتظار." },
  noPartners: { fr: "Aucun partenaire pour l'instant.", ar: "لا شركاء حاليا." },
  you: { fr: "votre hôpital", ar: "مستشفاكم" },
  leader: { fr: "Meneur : ordonne le journal commun", ar: "القائد: ينظم السجل المشترك" },
  follower: { fr: "En ligne", ar: "متصل" },
  isolated: { fr: "Coupé du réseau", ar: "معزول عن الشبكة" },
  down: { fr: "Injoignable", ar: "غير متاح" },
  entries: { fr: "{n} entrées", ar: "{n} مدخل" },
  mayPublish: { fr: "Peut publier", ar: "يمكنه نشر" },
  nothing: { fr: "rien", ar: "لا شيء" },
  active: { fr: "Actif", ar: "نشط" },
  waiting: { fr: "En attente", ar: "في الانتظار" },
  approve: { fr: "Donner l'accord de {h}", ar: "منح موافقة {h}" },
  approving: { fr: "Vote…", ar: "جار التصويت…" },
  admin: { fr: "Clé d'administration de l'hôpital", ar: "مفتاح إدارة المستشفى" },
  adminHelp: { fr: "Valeur de NABD_ADMIN_TOKEN de votre passerelle (admin-dev en démonstration). Elle n'est gardée que sur cette page.", ar: "قيمة NABD_ADMIN_TOKEN لبوابتكم (admin-dev في العرض). لا تحفظ إلا في هذه الصفحة." },
  propose: { fr: "Proposer un partenaire", ar: "اقتراح شريك" },
  proposeHelp: {
    fr: "Le partenaire crée ses clés sur son propre poste (python scripts/enroll.py keys PH-Y) et vous envoie la partie publique : collez-la ici. Sa clé privée ne quitte jamais son poste.",
    ar: "ينشئ الشريك مفاتيحه على جهازه (python scripts/enroll.py keys PH-Y) ويرسل لكم الجزء العام: الصقوه هنا. لا يغادر مفتاحه الخاص جهازه أبدا.",
  },
  keys: { fr: "Clés publiques du partenaire", ar: "المفاتيح العامة للشريك" },
  keysBad: { fr: "Collez le texte complet envoyé par le partenaire (avec sign_pub et box_pub).", ar: "الصقوا النص الكامل الذي أرسله الشريك (مع sign_pub و box_pub)." },
  keysOk: { fr: "Clés lues pour {org}", ar: "تمت قراءة مفاتيح {org}" },
  name: { fr: "Nom affiché", ar: "الاسم المعروض" },
  namePh: { fr: "Par exemple : Pharmacie Y, Bab El Oued", ar: "مثلا: صيدلية Y، باب الوادي" },
  scope: { fr: "Ce qu'il pourra publier", ar: "ما يمكنه نشره" },
  send: { fr: "Proposer au vote", ar: "عرض للتصويت" },
  sending: { fr: "Inscription de la proposition…", ar: "جار تسجيل الاقتراح…" },
  badKey: { fr: "Clé d'administration refusée.", ar: "مفتاح الإدارة مرفوض." },
  noQuorum: { fr: "La majorité des hôpitaux est injoignable : le vote sera inscrit au retour du réseau.", ar: "أغلبية المستشفيات غير متاحة: سيسجل التصويت عند عودة الشبكة." },
  gwDown: { fr: "La passerelle de l'hôpital ne répond pas.", ar: "بوابة المستشفى لا تستجيب." },
  how: { fr: "Comment un établissement entre", ar: "كيف تنضم مؤسسة" },
  how1: { fr: "Il crée ses clés chez lui.", ar: "ينشئ مفاتيحه عنده." },
  how2: { fr: "Un hôpital propose son entrée, avec ce qu'il pourra publier.", ar: "يقترح مستشفى انضمامه مع ما يمكنه نشره." },
  how3: { fr: "Les autres hôpitaux votent depuis leur passerelle.", ar: "تصوت المستشفيات الأخرى من بواباتها." },
  how4: { fr: "À la majorité, il est actif partout en même temps.", ar: "بالأغلبية يصبح نشطا في كل مكان في نفس الوقت." },
  votes: { fr: "{n} accord(s) : en attente de la majorité des hôpitaux.", ar: "{n} موافقة: في انتظار أغلبية المستشفيات." },
  activeNow: { fr: "Majorité atteinte : le membre est actif dans tout le réseau.", ar: "تم بلوغ الأغلبية: العضو نشط في كل الشبكة." },
  queuedVote: { fr: "Vote gardé : il sera inscrit dès que la majorité des hôpitaux répond.", ar: "حفظ التصويت: سيسجل حالما تستجيب أغلبية المستشفيات." },
  nothingToApprove: { fr: "Rien à approuver : déjà actif, ou votre hôpital a déjà voté.", ar: "لا شيء للموافقة: نشط من قبل أو صوت مستشفاكم من قبل." },
  hospitalNote: {
    fr: "Ajouter un hôpital votant change aussi le groupe qui ordonne le journal : c'est une opération planifiée (docs/ENROLLMENT.md), pas un bouton.",
    ar: "إضافة مستشفى مصوت تغير أيضا المجموعة التي تنظم السجل: إنها عملية مخططة (docs/ENROLLMENT.md) وليست زرا.",
  },
} satisfies Record<string, L>;
type Key = keyof typeof S;
const fillL = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ""));
const SCOPES = ["Observation", "DiagnosticReport", "MedicationDispense", "MedicationRequest", "ImagingStudy", "Bundle"];

function useTr() {
  const { lang } = useI18n();
  return (k: Key, v: Record<string, string | number> = {}) => fillL(S[k][lang], v);
}

/** Members from this hospital's gateway, plus the live status of each voting hospital's gateway. */
function useMembers() {
  const [members, setMembers] = useState<Record<string, Member> | null>(null);
  const [live, setLive] = useState<Record<string, GatewayStatus | null>>({});
  const [error, setError] = useState<unknown>(null);
  const load = useCallback(async () => {
    try {
      const m = await gateway.members();
      setMembers(m);
      setError(null);
      const pairs = await Promise.all(
        Object.entries(m).filter(([, x]) => x.voting && x.http).map(([id, x]) => gateway.status(gatewayFor(id, x.http)).then((s) => [id, s] as const).catch(() => [id, null] as const)),
      );
      setLive(Object.fromEntries(pairs));
    } catch (e) {
      setError(e);
    }
  }, []);
  useEffect(() => {
    load();
    const id = setInterval(() => document.visibilityState === "visible" && load(), 5000);
    return () => clearInterval(id);
  }, [load]);
  return { members, live, error, reload: load };
}

export default function Members() {
  const { lang } = useI18n();
  const tr = useTr();
  const { user } = useAuth();
  const { status } = useNodeStatus(15000);
  const here = status?.hospital ?? user?.hospital ?? "";
  const { members, live, error, reload } = useMembers();
  const [admin, setAdmin] = useState("");

  const all = Object.entries(members ?? {});
  const hospitals = all.filter(([, m]) => m.voting);
  const partners = all.filter(([, m]) => !m.voting && m.status !== "pending");
  const pending = all.filter(([, m]) => m.status === "pending");
  const name = (id: string, m: Member) => (hospitalName(id, lang) !== id ? hospitalName(id, lang) : (m.name ?? id).replace(/\s*\(synthetic\)/, ""));

  return (
    <AppShell>
      <PageHeader eyebrow={hospitalName(here, lang)} title={tr("title")} intro={tr("intro")} />
      {error instanceof Unreachable ? (
        <p className="rounded-md bg-amber-tint px-4 py-3 text-sm text-amber-ink">{tr("gwDown")}</p>
      ) : !members ? (
        <LoadState error={error} loading onRetry={reload} />
      ) : (
        <div className="grid gap-x-10 gap-y-10 xl:grid-cols-[minmax(0,1fr)_18rem]">
          <div className="min-w-0 space-y-10">
            <Section title={tr("hospitals")} count={hospitals.length} help={tr("hospitalsHelp")}>
              <ul className="grid divide-y divide-line md:grid-cols-3 md:divide-x md:divide-y-0 rtl:md:divide-x-reverse">
                {hospitals.map(([id, m]) => {
                  const s = live[id];
                  const state = s === undefined ? "checking" : s === null ? "unreachable" : s.isolated ? "offline" : "connected";
                  const leader = s?.raft.state === "leader";
                  return (
                    <li key={id} className="px-5 py-4">
                      <p className="flex items-center gap-2">
                        <Lamp state={state} />
                        <span className="text-base font-semibold">{name(id, m)}</span>
                      </p>
                      <p className="mt-0.5 text-xs text-ink-soft">
                        <span className="num" dir="ltr">{id}</span>
                        {id === here && <> · {tr("you")}</>}
                      </p>
                      <p className="mt-3 text-sm">
                        {s === null ? (
                          <span className="font-semibold text-alert">{tr("down")}</span>
                        ) : s?.isolated ? (
                          <span className="font-semibold text-amber-ink">{tr("isolated")}</span>
                        ) : leader ? (
                          <span className="font-semibold text-sign">{tr("leader")}</span>
                        ) : (
                          <span className="text-ink-soft">{s ? tr("follower") : "…"}</span>
                        )}
                      </p>
                      {s && <p className="num mt-0.5 text-xs text-ink-soft">{tr("entries", { n: s.height })}</p>}
                    </li>
                  );
                })}
              </ul>
            </Section>

            <Section title={tr("partners")} count={partners.length} help={tr("partnersHelp")}>
              {partners.length === 0 ? (
                <Empty>{tr("noPartners")}</Empty>
              ) : (
                <ul className="divide-y divide-line">
                  {partners.map(([id, m]) => <PartnerRow key={id} id={id} m={m} label={name(id, m)} />)}
                </ul>
              )}
            </Section>

            <Section title={tr("pending")} count={pending.length} tone="warn" help={tr("pendingHelp")}>
              {pending.length === 0 ? (
                <Empty icon={<IconCheck size={16} />}>{tr("noPending")}</Empty>
              ) : (
                <ul className="divide-y divide-line">
                  {pending.map(([id, m]) => (
                    <PartnerRow key={id} id={id} m={m} label={name(id, m)}>
                      <Approve org={id} here={here} admin={admin} onDone={reload} />
                    </PartnerRow>
                  ))}
                </ul>
              )}
            </Section>

            <section aria-labelledby="propose-title" className="rounded-lg bg-white px-5 py-5 shadow-panel">
              <h2 id="propose-title" className="flex items-center gap-2 text-base font-semibold">
                <IconShield size={18} className="text-sign" />
                {tr("propose")}
              </h2>
              <p className="mt-1 max-w-[68ch] text-sm text-ink-soft">{tr("proposeHelp")}</p>
              <div className="mt-4 max-w-sm">
                <label htmlFor="admin-key" className="mb-1 block text-sm font-medium">{tr("admin")}</label>
                <input id="admin-key" type="password" value={admin} onChange={(e) => setAdmin(e.target.value)} autoComplete="off"
                  className="h-10 w-full rounded-md border border-rule bg-white px-3 text-sm outline-none focus:border-sign" />
                <p className="mt-1 text-xs text-ink-soft">{tr("adminHelp")}</p>
              </div>
              <Propose admin={admin} known={new Set(Object.keys(members))} onDone={reload} />
            </section>
          </div>

          <aside className="h-fit space-y-4 xl:sticky xl:top-8">
            <div className="rounded-lg border border-line px-4 py-4 text-sm">
              <p className="font-semibold">{tr("how")}</p>
              {/* a real sequence: these steps happen in this order */}
              <ol className="mt-2 space-y-2">
                {(["how1", "how2", "how3", "how4"] as const).map((k, i) => (
                  <li key={k} className="flex gap-2.5">
                    <span className="num grid size-5 shrink-0 place-items-center rounded-full bg-sign-tint text-xs font-semibold text-sign">{i + 1}</span>
                    <span className="text-ink-soft">{tr(k)}</span>
                  </li>
                ))}
              </ol>
            </div>
            <p className="px-1 text-xs text-ink-soft">{tr("hospitalNote")}</p>
          </aside>
        </div>
      )}
    </AppShell>
  );
}

function PartnerRow({ id, m, label, children }: { id: string; m: Member; label: string; children?: ReactNode }) {
  const { lang, t } = useI18n();
  const tr = useTr();
  const put = m.scope?.put ?? [];
  return (
    <li className="arrive flex flex-wrap items-start justify-between gap-x-6 gap-y-3 px-5 py-4">
      <div className="min-w-0">
        <p className="flex items-center gap-2 text-base font-semibold">
          {label}
          <Tag tone={m.status === "pending" ? "warn" : "ok"}>{m.status === "pending" ? tr("waiting") : tr("active")}</Tag>
        </p>
        <p className="num mt-0.5 text-xs text-ink-faint" dir="ltr">{id}</p>
        <p className="mt-2 text-sm">
          <span className="text-ink-soft">{tr("mayPublish")} : </span>
          {put.length ? put.map((x) => typeLabel(x, lang)).join(t.listSep) : tr("nothing")}
        </p>
      </div>
      {children}
    </li>
  );
}

/** The gateway answers in English (it is also an API): say it in the staff's language. */
function voteText(r: { status: string; reason?: string }, tr: ReturnType<typeof useTr>) {
  const n = r.reason?.match(/^(\d+) approval/)?.[1];
  if (n) return tr("votes", { n });
  if (r.reason?.startsWith("majority approved")) return tr("activeNow");
  if (r.status === "queued") return tr("queuedVote");
  if (r.reason === "nothing to approve") return tr("nothingToApprove");
  return r.reason ?? r.status;
}

function voteError(e: unknown, tr: ReturnType<typeof useTr>) {
  return e instanceof ApiError ? (e.status === 401 ? tr("badKey") : e.status === 503 ? tr("noQuorum") : e.detail) : e instanceof Unreachable ? tr("gwDown") : String(e);
}

function Approve({ org, here, admin, onDone }: { org: string; here: string; admin: string; onDone: () => void }) {
  const { lang } = useI18n();
  const tr = useTr();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const go = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await network.approve(admin, org);
      setMsg({ ok: r.status !== "rejected", text: voteText(r, tr) });
      onDone();
    } catch (e) {
      setMsg({ ok: false, text: voteError(e, tr) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex max-w-xs flex-col items-end gap-1.5">
      <Button onClick={go} disabled={busy || !admin}>{busy ? tr("approving") : tr("approve", { h: hospitalName(here, lang) })}</Button>
      {!admin && <p className="text-xs text-ink-soft">{tr("admin")} ↓</p>}
      {msg && <p role={msg.ok ? "status" : "alert"} className={`text-end text-xs ${msg.ok ? "text-sign" : "text-alert"}`}>{msg.text}</p>}
    </div>
  );
}

function Propose({ admin, known, onDone }: { admin: string; known: Set<string>; onDone: () => void }) {
  const { lang } = useI18n();
  const tr = useTr();
  const [raw, setRaw] = useState("");
  const [name, setName] = useState("");
  const [scope, setScope] = useState<string[]>(["MedicationDispense"]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // the partner sends `enroll.py keys` output: {"org", "sign_pub", "box_pub"}
  let parsed: { org: string; sign_pub: string; box_pub: string } | null = null;
  try {
    const j = JSON.parse(raw);
    if (typeof j.org === "string" && typeof j.sign_pub === "string" && typeof j.box_pub === "string") parsed = j;
  } catch {
    /* not yet */
  }
  const already = parsed && known.has(parsed.org);

  const send = async () => {
    if (!parsed) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await network.propose(admin, { org: parsed.org, name: name.trim() || parsed.org, sign_pub: parsed.sign_pub, box_pub: parsed.box_pub, http: null, voting: false, scope: { put: scope } });
      setMsg({ ok: r.status !== "rejected", text: voteText(r, tr) });
      if (r.status !== "rejected") {
        setRaw("");
        setName("");
      }
      onDone();
    } catch (e) {
      setMsg({ ok: false, text: voteError(e, tr) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-5 grid gap-4 border-t border-line pt-5 lg:grid-cols-2">
      <div>
        <label htmlFor="pkeys" className="mb-1 block text-sm font-medium">{tr("keys")}</label>
        <textarea id="pkeys" dir="ltr" value={raw} onChange={(e) => setRaw(e.target.value)} rows={6} spellCheck={false}
          placeholder={'{\n "org": "PH-Y",\n "sign_pub": "…",\n "box_pub": "…"\n}'}
          className="num w-full rounded-md border border-rule bg-white px-3 py-2 text-xs outline-none placeholder:text-ink-faint focus:border-sign" />
        {raw && (
          <p className={`mt-1 text-xs ${parsed && !already ? "text-sign" : "text-alert"}`}>
            {!parsed ? tr("keysBad") : already ? `${parsed.org} : ${tr("active")}` : tr("keysOk", { org: parsed.org })}
          </p>
        )}
      </div>
      <div className="space-y-4">
        <div>
          <label htmlFor="pname" className="mb-1 block text-sm font-medium">{tr("name")}</label>
          <input id="pname" value={name} onChange={(e) => setName(e.target.value)} placeholder={tr("namePh")}
            className="h-10 w-full rounded-md border border-rule bg-white px-3 text-sm outline-none placeholder:text-ink-faint focus:border-sign" />
        </div>
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium">{tr("scope")}</legend>
          <div className="flex flex-wrap gap-1.5">
            {SCOPES.map((x) => {
              const on = scope.includes(x);
              return (
                <label key={x} className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-sm transition-colors ${on ? "bg-sign-tint font-medium text-sign" : "bg-tile text-ink-soft hover:bg-hover"}`}>
                  <input type="checkbox" checked={on} onChange={() => setScope((s) => (on ? s.filter((y) => y !== x) : [...s, x]))} className="sr-only" />
                  {on && <IconCheck size={14} />}
                  {typeLabel(x, lang)}
                </label>
              );
            })}
          </div>
        </fieldset>
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={send} disabled={busy || !parsed || !!already || !admin || scope.length === 0}>{busy ? tr("sending") : tr("send")}</Button>
          {msg && <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-sign" : "text-alert"}`}>{msg.text}</p>}
        </div>
      </div>
    </div>
  );
}
