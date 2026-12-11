"use client";

import { Tab, Tabs } from "@/components/Tabs";
import { gatewayFor } from "@/api/nodes";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { ApiError, gateway, network, Unreachable, type GatewayStatus, type Member } from "@/api/client";
import { useNodeStatus } from "@/api/useNodeStatus";
import { useAuth } from "@/auth/AuthContext";
import DetailRow from "@/components/DetailRow";
import AppShell from "@/components/AppShell";
import { IconCheck } from "@/components/icons";
import { Button, Empty, Lamp, LoadState, PageHeader, Tag } from "@/components/ui";
import { useI18n } from "@/i18n";
import { typeLabel } from "@/i18n/operations";
import { hospitalName } from "@/i18n/places";

type L = { fr: string; ar: string };
const S = {
  title: { fr: "Établissements du réseau", ar: "مؤسسات الشبكة" },
  hospitals: { fr: "Hôpitaux", ar: "المستشفيات" },
  partners: { fr: "Partenaires", ar: "الشركاء" },
  details: { fr: "Détails", ar: "تفاصيل" },
  pending: { fr: "En attente", ar: "في الانتظار" },
  noPending: { fr: "Aucune adhésion en attente.", ar: "لا انضمام في الانتظار." },
  noPartners: { fr: "Aucun partenaire pour l'instant.", ar: "لا شركاء حاليا." },
  you: { fr: "votre hôpital", ar: "مستشفاكم" },
  leader: { fr: "Meneur", ar: "القائد" },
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
  propose: { fr: "Proposer un partenaire", ar: "اقتراح شريك" },
  keys: { fr: "Clés publiques du partenaire", ar: "المفاتيح العامة للشريك" },
  keysBad: {
    fr: "Collez le texte complet envoyé par le partenaire (avec sign_pub et box_pub).",
    ar: "الصقوا النص الكامل الذي أرسله الشريك (مع sign_pub و box_pub).",
  },
  keysOk: { fr: "Clés lues pour {org}", ar: "تمت قراءة مفاتيح {org}" },
  name: { fr: "Nom affiché", ar: "الاسم المعروض" },
  namePh: { fr: "Par exemple : Pharmacie Y, Bab El Oued", ar: "مثلا: صيدلية Y، باب الوادي" },
  scope: { fr: "Ce qu'il pourra publier", ar: "ما يمكنه نشره" },
  send: { fr: "Proposer au vote", ar: "عرض للتصويت" },
  sending: { fr: "Inscription de la proposition…", ar: "جار تسجيل الاقتراح…" },
  badKey: { fr: "Clé d'administration refusée.", ar: "مفتاح الإدارة مرفوض." },
  noQuorum: {
    fr: "La majorité des hôpitaux est injoignable : le vote sera inscrit au retour du réseau.",
    ar: "أغلبية المستشفيات غير متاحة: سيسجل التصويت عند عودة الشبكة.",
  },
  gwDown: { fr: "La passerelle de l'hôpital ne répond pas.", ar: "بوابة المستشفى لا تستجيب." },
  votes: { fr: "{n} accord(s) : en attente de la majorité des hôpitaux.", ar: "{n} موافقة: في انتظار أغلبية المستشفيات." },
  activeNow: { fr: "Majorité atteinte : le membre est actif dans tout le réseau.", ar: "تم بلوغ الأغلبية: العضو نشط في كل الشبكة." },
  queuedVote: { fr: "Vote gardé : il sera inscrit dès que la majorité des hôpitaux répond.", ar: "حفظ التصويت: سيسجل حالما تستجيب أغلبية المستشفيات." },
  nothingToApprove: { fr: "Rien à approuver : déjà actif, ou votre hôpital a déjà voté.", ar: "لا شيء للموافقة: نشط من قبل أو صوت مستشفاكم من قبل." },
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
        Object.entries(m)
          .filter(([, x]) => x.voting && x.http)
          .map(([id, x]) =>
            gateway
              .status(gatewayFor(id, x.http))
              .then((s) => [id, s] as const)
              .catch(() => [id, null] as const),
          ),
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

  const adminKey = (id: string) => (
    <div className="max-w-sm">
      <label htmlFor={id} className="mb-1 block text-sm font-medium">
        {tr("admin")}
      </label>
      <input
        id={id}
        type="password"
        value={admin}
        onChange={(e) => setAdmin(e.target.value)}
        autoComplete="off"
        className="h-10 w-full rounded-md border border-rule bg-white px-3 text-sm outline-none focus:border-sign"
      />
    </div>
  );

  return (
    <AppShell>
      <PageHeader eyebrow={hospitalName(here, lang)} title={tr("title")} />
      {error instanceof Unreachable ? (
        <p className="rounded-md bg-amber-tint px-4 py-3 text-sm text-amber-ink">{tr("gwDown")}</p>
      ) : !members ? (
        <LoadState error={error} loading onRetry={reload} />
      ) : (
        <Tabs label={tr("title")}>
          <Tab id="hospitals" label={tr("hospitals")} count={hospitals.length} sheet>
            <ul className="divide-y divide-line">
              {hospitals.map(([id, m]) => {
                const s = live[id];
                const state = s === undefined ? "checking" : s === null ? "unreachable" : s.isolated ? "offline" : "connected";
                const leader = s?.raft.state === "leader";
                return (
                  <DetailRow
                    key={id}
                    title={name(id, m)}
                    label={
                      <span className="flex items-center gap-2">
                        <Lamp state={state} />
                        {name(id, m)}
                      </span>
                    }
                    subtitle={id === here ? tr("you") : undefined}
                    summary={
                      <Tag tone={s === null ? "alert" : s?.isolated ? "warn" : leader ? "brand" : "neutral"}>
                        {s === null ? tr("down") : s?.isolated ? tr("isolated") : leader ? tr("leader") : s ? tr("follower") : "…"}
                      </Tag>
                    }
                  >
                    <p className="flex flex-wrap items-center gap-2 text-sm">
                      <bdi dir="ltr">{id}</bdi>
                      {s && <span>· {tr("entries", { n: s.height })}</span>}
                    </p>
                  </DetailRow>
                );
              })}
            </ul>
          </Tab>

          <Tab id="partners" label={tr("partners")} count={partners.length} sheet={partners.length > 0}>
            {partners.length === 0 ? (
              <Empty>{tr("noPartners")}</Empty>
            ) : (
              <ul className="divide-y divide-line">
                {partners.map(([id, m]) => (
                  <PartnerRow key={id} id={id} m={m} label={name(id, m)} />
                ))}
              </ul>
            )}
          </Tab>

          <Tab id="pending" label={tr("pending")} count={pending.length} tone="warn" sheet={pending.length > 0}>
            {pending.length === 0 ? (
              <Empty icon={<IconCheck size={16} />}>{tr("noPending")}</Empty>
            ) : (
              <ul className="divide-y divide-line">
                {pending.map(([id, m]) => (
                  <PartnerRow key={id} id={id} m={m} label={name(id, m)}>
                    <div className="space-y-4 border-t border-line pt-4">
                      {adminKey(`approve-${id}`)}
                      <Approve org={id} here={here} admin={admin} onDone={reload} />
                    </div>
                  </PartnerRow>
                ))}
              </ul>
            )}
          </Tab>

          <Tab id="propose" label={tr("propose")} sheet>
            <div className="max-w-3xl p-5">
              {adminKey("propose-key")}
              <Propose admin={admin} known={new Set(Object.keys(members))} onDone={reload} />
            </div>
          </Tab>
        </Tabs>
      )}
    </AppShell>
  );
}

function PartnerRow({ id, m, label, children }: { id: string; m: Member; label: string; children?: ReactNode }) {
  const { lang, t } = useI18n();
  const tr = useTr();
  const put = m.scope?.put ?? [];
  return (
    <DetailRow
      title={label}
      summary={<Tag tone={m.status === "pending" ? "warn" : "ok"}>{m.status === "pending" ? tr("waiting") : tr("active")}</Tag>}
      action={tr("details")}
    >
      <div className="space-y-3 text-sm">
        <p>
          <bdi dir="ltr" className="num text-ink-soft">
            {id}
          </bdi>
        </p>
        <p>
          {tr("mayPublish")} · {put.length ? put.map((x) => typeLabel(x, lang)).join(t.listSep) : tr("nothing")}
        </p>
        {children}
      </div>
    </DetailRow>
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
  return e instanceof ApiError
    ? e.status === 401
      ? tr("badKey")
      : e.status === 503
        ? tr("noQuorum")
        : e.detail
    : e instanceof Unreachable
      ? tr("gwDown")
      : String(e);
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
    <div className="flex flex-col items-end gap-1.5">
      <Button onClick={go} disabled={busy || !admin}>
        {busy ? tr("approving") : tr("approve", { h: hospitalName(here, lang) })}
      </Button>
      {msg && (
        <p role={msg.ok ? "status" : "alert"} className={`text-end text-xs ${msg.ok ? "text-sign" : "text-alert"}`}>
          {msg.text}
        </p>
      )}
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
      const r = await network.propose(admin, {
        org: parsed.org,
        name: name.trim() || parsed.org,
        sign_pub: parsed.sign_pub,
        box_pub: parsed.box_pub,
        http: null,
        voting: false,
        scope: { put: scope },
      });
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
        <label htmlFor="pkeys" className="mb-1 block text-sm font-medium">
          {tr("keys")}
        </label>
        <textarea
          id="pkeys"
          dir="ltr"
          value={raw}
          onChange={(e) => setRaw(e.target.value)}
          rows={6}
          spellCheck={false}
          placeholder={'{\n "org": "PH-Y",\n "sign_pub": "…",\n "box_pub": "…"\n}'}
          className="num w-full rounded-md border border-rule bg-white px-3 py-2 text-xs outline-none placeholder:text-ink-faint focus:border-sign"
        />
        {raw && (
          <p className={`mt-1 text-xs ${parsed && !already ? "text-sign" : "text-alert"}`}>
            {!parsed ? tr("keysBad") : already ? `${parsed.org} : ${tr("active")}` : tr("keysOk", { org: parsed.org })}
          </p>
        )}
      </div>
      <div className="space-y-4">
        <div>
          <label htmlFor="pname" className="mb-1 block text-sm font-medium">
            {tr("name")}
          </label>
          <input
            id="pname"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={tr("namePh")}
            className="h-10 w-full rounded-md border border-rule bg-white px-3 text-sm outline-none placeholder:text-ink-faint focus:border-sign"
          />
        </div>
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium">{tr("scope")}</legend>
          <div className="flex flex-wrap gap-1.5">
            {SCOPES.map((x) => {
              const on = scope.includes(x);
              return (
                <label
                  key={x}
                  className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-sm transition-colors ${on ? "bg-sign-tint font-medium text-sign" : "bg-tile text-ink-soft hover:bg-hover"}`}
                >
                  <input type="checkbox" checked={on} onChange={() => setScope((s) => (on ? s.filter((y) => y !== x) : [...s, x]))} className="sr-only" />
                  {on && <IconCheck size={14} />}
                  {typeLabel(x, lang)}
                </label>
              );
            })}
          </div>
        </fieldset>
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={send} disabled={busy || !parsed || !!already || !admin || scope.length === 0}>
            {busy ? tr("sending") : tr("send")}
          </Button>
          {msg && (
            <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-sign" : "text-alert"}`}>
              {msg.text}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
