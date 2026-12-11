"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ApiError, shared, Unreachable, type Dispute, type Identity, type InboxItem } from "@/api/client";
import { hlcMs } from "@/api/fhir";
import { usePoll } from "@/api/usePoll";
import { useNodeStatus } from "@/api/useNodeStatus";
import { useAuth } from "@/auth/AuthContext";
import AppShell from "@/components/AppShell";
import { IconAlert, IconCheck, IconSearch } from "@/components/icons";
import { Button, Empty, LoadState, PageHeader, Section, Tag } from "@/components/ui";
import { useI18n } from "@/i18n";
import { useFormat } from "@/i18n/format";
import { hospitalName } from "@/i18n/places";

type L = { fr: string; ar: string };
const S = {
  title: { fr: "Conflits à trancher", ar: "تعارضات للحسم" },
  intro: {
    fr: "Quand des hôpitaux sont coupés les uns des autres, chacun continue de travailler. Au retour du réseau, deux cas demandent une décision humaine : rien n'est fusionné ni écrasé automatiquement.",
    ar: "عندما تنقطع المستشفيات عن بعضها يواصل كل منها العمل. عند عودة الشبكة تحتاج حالتان إلى قرار بشري: لا يدمج شيء ولا يمحى تلقائيا.",
  },
  identity: { fr: "Même personne enregistrée deux fois", ar: "نفس الشخص مسجل مرتين" },
  identityHelp: {
    fr: "Deux hôpitaux ont enregistré un patient avec les mêmes identifiants alors qu'ils ne se voyaient pas. Vérifiez puis réunissez les deux fiches : tous les dossiers suivront la fiche gardée.",
    ar: "سجل مستشفيان مريضا بنفس المعرفات بينما كانا منقطعين. تحققوا ثم وحدوا البطاقتين: تتبع كل الملفات البطاقة المحتفظ بها.",
  },
  record: { fr: "Deux versions d'un même dossier", ar: "نسختان من نفس الملف" },
  recordHelp: {
    fr: "Une correction a été écrite hors ligne à partir d'une version qui n'était plus la dernière. Les deux versions sont gardées ; l'hôpital propriétaire du dossier choisit celle qui fait foi.",
    ar: "كتب تصحيح دون اتصال انطلاقا من نسخة لم تعد الأخيرة. تحفظ النسختان، والمستشفى المالك للملف يختار المعتمدة.",
  },
  none: { fr: "Aucun patient enregistré en double. Les doublons apparaissent ici après une coupure entre hôpitaux.", ar: "لا يوجد مريض مسجل مرتين. تظهر الازدواجيات هنا بعد انقطاع بين المستشفيات." },
  noneRecord: { fr: "Aucun dossier en double version.", ar: "لا يوجد ملف بنسختين." },
  card: { fr: "Fiche {n}", ar: "البطاقة {n}" },
  records: { fr: "{n} dossier(s) partagé(s)", ar: "{n} ملف(ات) مشتركة" },
  from: { fr: "Dossier de {h}", ar: "ملف من {h}" },
  version: { fr: "version {v}", ar: "النسخة {v}" },
  keep: { fr: "Garder cette fiche", ar: "الاحتفاظ بهذه البطاقة" },
  kept: { fr: "Fiche gardée", ar: "البطاقة المحتفظ بها" },
  joins: { fr: "Rejoint la fiche gardée", ar: "تنضم إلى البطاقة المحتفظ بها" },
  merge: { fr: "Confirmer : c'est la même personne", ar: "تأكيد: إنه نفس الشخص" },
  merging: { fr: "Enregistrement dans le journal commun…", ar: "جار التسجيل في السجل المشترك…" },
  merged: { fr: "Fiches réunies. La décision est inscrite dans le journal commun des hôpitaux.", ar: "تم توحيد البطاقتين. سجل القرار في السجل المشترك للمستشفيات." },
  different: {
    fr: "Deux personnes différentes ? Ne faites rien : les fiches restent séparées.",
    ar: "شخصان مختلفان؟ لا تفعلوا شيئا: تبقى البطاقتان منفصلتين.",
  },
  onlyAdmission: { fr: "Seul un agent d'admission peut réunir deux fiches.", ar: "وحده عون القبول يمكنه توحيد بطاقتين." },
  raisedBy: { fr: "Signalé par {h}", ar: "أبلغ عنه {h}" },
  lookup: { fr: "Voir tous ses dossiers", ar: "عرض كل ملفاته" },
  current: { fr: "En vigueur", ar: "المعتمدة" },
  candidate: { fr: "Écrite hors ligne", ar: "مكتوبة دون اتصال" },
  pick: { fr: "Faire foi : version {v}", ar: "اعتماد النسخة {v}" },
  resolving: { fr: "Enregistrement…", ar: "جار التسجيل…" },
  resolved: { fr: "Version {v} retenue.", ar: "تم اعتماد النسخة {v}." },
  owner: { fr: "Propriétaire : {h}", ar: "المالك: {h}" },
  notOwner: { fr: "Seul {h} peut trancher ce dossier.", ar: "وحده {h} يمكنه حسم هذا الملف." },
  noQuorum: { fr: "La majorité des hôpitaux est injoignable : la décision sera enregistrée au retour du réseau.", ar: "أغلبية المستشفيات غير متاحة: سيسجل القرار عند عودة الشبكة." },
  queued: { fr: "Décision gardée : elle sera inscrite dès que la majorité des hôpitaux répond.", ar: "حفظ القرار: سيسجل حالما تستجيب أغلبية المستشفيات." },
  gwDown: { fr: "La passerelle de l'hôpital ne répond pas. Le travail dans les services continue normalement.", ar: "بوابة المستشفى لا تستجيب. يستمر العمل في المصالح بشكل عادي." },
  how: { fr: "Pourquoi ces conflits existent", ar: "لماذا توجد هذه التعارضات" },
  howText: {
    fr: "Un hôpital coupé du réseau ne peut pas savoir ce que les autres ont écrit pendant ce temps. Plutôt que de deviner, Nabd garde les deux versions et vous les montre ici. Chaque décision est signée et inscrite dans le journal commun : on sait qui a tranché, et quand.",
    ar: "لا يمكن لمستشفى منقطع عن الشبكة معرفة ما كتبه الآخرون خلال ذلك. بدل التخمين، يحتفظ نبض بالنسختين ويعرضهما هنا. كل قرار موقع ومسجل في السجل المشترك: نعرف من حسم ومتى.",
  },
} satisfies Record<string, L>;
type Key = keyof typeof S;
const fillL = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ""));

function useTr() {
  const { lang } = useI18n();
  return (k: Key, v: Record<string, string | number> = {}) => fillL(S[k][lang], v);
}

export default function Conflicts() {
  const { lang } = useI18n();
  const tr = useTr();
  const { user } = useAuth();
  const { status } = useNodeStatus(15000);
  const here = status?.hospital ?? user?.hospital ?? "";
  const disputes = usePoll((tok) => shared.disputes(tok), [], 6000);
  const inbox = usePoll((tok) => shared.inbox(tok).catch(() => ({ items: [] as InboxItem[] })), [], 15000);
  const byRecord = useMemo(() => new Map((inbox.data?.items ?? []).map((i) => [i.record_id, i])), [inbox.data]);
  const items = disputes.data?.items ?? [];
  const ids = items.filter((d): d is Extract<Dispute, { type: "identity" }> => d.type === "identity");
  const recs = items.filter((d): d is Extract<Dispute, { type: "record" }> => d.type === "record");

  return (
    <AppShell>
      <PageHeader eyebrow={hospitalName(here, lang)} title={tr("title")} intro={tr("intro")} />
      {disputes.error instanceof Unreachable ? (
        <p className="rounded-md bg-amber-tint px-4 py-3 text-sm text-amber-ink">{tr("gwDown")}</p>
      ) : !disputes.data ? (
        <LoadState error={disputes.error} loading={disputes.loading} onRetry={disputes.reload} />
      ) : (
        <div className="grid gap-x-10 gap-y-10 xl:grid-cols-[minmax(0,1fr)_18rem]">
          <div className="min-w-0 space-y-10">
            <Section title={tr("identity")} count={ids.length} tone="warn" help={tr("identityHelp")} sheet={false}>
              {ids.length === 0 ? (
                <Empty icon={<IconCheck size={16} />}>{tr("none")}</Empty>
              ) : (
                <ul className="space-y-4">
                  {ids.map((d) => <IdentityConflict key={d.gpids.join("+")} d={d} byRecord={byRecord} onDone={disputes.reload} />)}
                </ul>
              )}
            </Section>
            <Section title={tr("record")} count={recs.length} tone="warn" help={tr("recordHelp")} sheet={false}>
              {recs.length === 0 ? (
                <Empty icon={<IconCheck size={16} />}>{tr("noneRecord")}</Empty>
              ) : (
                <ul className="space-y-4">
                  {recs.map((d) => <RecordConflict key={`${d.record_id}-${d.candidate}`} d={d} here={here} owner={byRecord.get(d.record_id)?.origin} onDone={disputes.reload} />)}
                </ul>
              )}
            </Section>
          </div>
          <aside className="h-fit rounded-lg border border-line px-4 py-4 text-sm xl:sticky xl:top-8">
            <p className="font-semibold">{tr("how")}</p>
            <p className="mt-1.5 text-ink-soft">{tr("howText")}</p>
          </aside>
        </div>
      )}
    </AppShell>
  );
}

function decisionError(e: unknown, tr: ReturnType<typeof useTr>) {
  return e instanceof ApiError ? (e.status === 503 ? tr("noQuorum") : e.detail) : e instanceof Unreachable ? tr("gwDown") : String(e);
}

/** Two network identities side by side; the officer picks the one to keep. */
function IdentityConflict({ d, byRecord, onDone }: { d: Extract<Dispute, { type: "identity" }>; byRecord: Map<string, InboxItem>; onDone: () => void }) {
  const { lang } = useI18n();
  const tr = useTr();
  const fmt = useFormat();
  const { token, user } = useAuth();
  const [cards, setCards] = useState<(Identity | null)[]>([]);
  const [keep, setKeep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const isAdmission = user?.role === "admission_officer";

  useEffect(() => {
    if (!token) return;
    let alive = true;
    Promise.all(d.gpids.map((g) => shared.identity(token, g).catch(() => null))).then((r) => alive && setCards(r));
    return () => {
      alive = false;
    };
  }, [token, d.gpids]);

  // keep, by default, the identity with the most records: fewer links to move
  useEffect(() => {
    if (cards.length) setKeep(cards.reduce((best, c, i) => ((c?.records.length ?? 0) > (cards[best]?.records.length ?? 0) ? i : best), 0));
  }, [cards]);

  const merge = async () => {
    if (!token) return;
    setBusy(true);
    setMsg(null);
    try {
      const keepId = d.gpids[keep];
      for (const g of d.gpids.filter((_, i) => i !== keep)) {
        const r = await shared.merge(token, keepId, g);
        if (r.status === "rejected") throw new ApiError(409, r.reason ?? "rejected");
        if (r.status === "queued") {
          setMsg({ ok: true, text: tr("queued") });
          return;
        }
      }
      setMsg({ ok: true, text: tr("merged") });
      setTimeout(onDone, 1200);
    } catch (e) {
      setMsg({ ok: false, text: decisionError(e, tr) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className="arrive overflow-hidden rounded-lg bg-white shadow-panel">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3">
        <p className="flex items-center gap-2 text-sm font-semibold">
          <IconAlert size={16} className="text-amber-ink" />
          {tr("identity")}
        </p>
        <p className="text-xs text-ink-soft">{tr("raisedBy", { h: hospitalName(d.by, lang) })}</p>
      </div>

      <fieldset className="grid md:grid-cols-2" disabled={!isAdmission || busy}>
        <legend className="sr-only">{tr("keep")}</legend>
        {d.gpids.map((g, i) => {
          const c = cards[i];
          const on = keep === i;
          const origins = [...new Set(c?.records.map((r) => r.origin) ?? [])];
          return (
            <label
              key={g}
              className={`relative block cursor-pointer px-5 py-4 transition-colors md:[&:nth-child(n+2)]:border-s md:[&:nth-child(n+2)]:border-line ${
                on ? "bg-sign-tint/60" : "hover:bg-hover/60"
              } ${!isAdmission ? "cursor-default" : ""}`}
            >
              {/* the kept identity carries the brand edge; the other one is marked as joining it */}
              <span aria-hidden className={`absolute inset-y-0 start-0 w-[3px] ${on ? "bg-sign" : "bg-transparent"}`} />
              <span className="flex items-center justify-between gap-3">
                <span className="text-xs font-semibold text-ink-soft">{tr("card", { n: i + 1 })}</span>
                {isAdmission ? (
                  <span className="flex items-center gap-2 text-sm font-medium">
                    <input type="radio" name={`keep-${d.gpids.join()}`} checked={on} onChange={() => setKeep(i)} className="size-4 accent-[var(--color-sign)]" />
                    {on ? tr("kept") : tr("keep")}
                  </span>
                ) : (
                  on && <Tag tone="ok">{tr("kept")}</Tag>
                )}
              </span>
              <span className="mt-1 block text-lg font-semibold leading-snug">
                {origins.length ? origins.map((o) => hospitalName(o, lang)).join(" + ") : "…"}
              </span>
              <span className="num mt-0.5 block text-xs text-ink-faint" dir="ltr">{g}</span>
              {c && (
                <span className="mt-3 block">
                  <span className="text-sm text-ink-soft">{tr("records", { n: c.records.length })}</span>
                  <span className="mt-1.5 block divide-y divide-line rounded-md border border-line bg-white">
                    {c.records.map((r) => {
                      const known = byRecord.get(r.record_id);
                      return (
                        <span key={r.record_id} className="flex flex-wrap items-baseline justify-between gap-x-3 px-3 py-2 text-sm">
                          <span className="min-w-0">
                            <span className="font-medium">{known?.summary ?? tr("from", { h: hospitalName(r.origin, lang) })}</span>
                            {known?.ts && <span className="num ms-2 text-xs text-ink-soft">{fmt.ago(hlcMs(known.ts) ?? 0)}</span>}
                          </span>
                          <span className="text-xs text-ink-soft">{tr("version", { v: r.version })}</span>
                        </span>
                      );
                    })}
                  </span>
                </span>
              )}
              {!on && c && <span className="mt-2 block text-xs font-medium text-ink-soft">{tr("joins")}</span>}
            </label>
          );
        })}
      </fieldset>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-tile/50 px-5 py-3">
        <p className="text-sm text-ink-soft">{isAdmission ? tr("different") : tr("onlyAdmission")}</p>
        <div className="flex items-center gap-2">
          <Link href={`/lookup/?gpid=${encodeURIComponent(d.gpids[keep])}`} className="inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-sm font-medium text-sign hover:bg-sign-tint">
            <IconSearch size={16} />
            {tr("lookup")}
          </Link>
          {isAdmission && <Button onClick={merge} disabled={busy || cards.length === 0}>{busy ? tr("merging") : tr("merge")}</Button>}
        </div>
      </div>
      {msg && (
        <p role={msg.ok ? "status" : "alert"} className={`px-5 py-2.5 text-sm ${msg.ok ? "bg-sign-tint text-sign" : "bg-alert-tint text-alert"}`}>{msg.text}</p>
      )}
    </li>
  );
}

/** One record, two versions: the one in force, the one written offline. Only the owner decides. */
function RecordConflict({ d, here, owner, onDone }: { d: Extract<Dispute, { type: "record" }>; here: string; owner?: string; onDone: () => void }) {
  const { lang } = useI18n();
  const tr = useTr();
  const { token } = useAuth();
  const [busy, setBusy] = useState<number | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const mayDecide = !owner || owner === here;

  const pick = async (v: number) => {
    if (!token) return;
    setBusy(v);
    setMsg(null);
    try {
      const r = await shared.resolve(token, d.record_id, v);
      if (r.status === "rejected") throw new ApiError(409, r.reason ?? "rejected");
      setMsg({ ok: true, text: r.status === "queued" ? tr("queued") : tr("resolved", { v }) });
      if (r.status !== "queued") setTimeout(onDone, 1200);
    } catch (e) {
      setMsg({ ok: false, text: decisionError(e, tr) });
    } finally {
      setBusy(null);
    }
  };

  const side = (v: number, kind: "current" | "candidate") => (
    <div className={`px-5 py-4 ${kind === "candidate" ? "md:border-s md:border-line" : ""}`}>
      <Tag tone={kind === "current" ? "ok" : "warn"}>{tr(kind)}</Tag>
      <p className="mt-2 text-2xl font-semibold tracking-[-0.01em]">{tr("version", { v })}</p>
      {mayDecide && (
        <Button className="mt-3" variant={kind === "current" ? "secondary" : "primary"} onClick={() => pick(v)} disabled={busy !== null}>
          {busy === v ? tr("resolving") : tr("pick", { v })}
        </Button>
      )}
    </div>
  );

  return (
    <li className="arrive overflow-hidden rounded-lg bg-white shadow-panel">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3">
        <p className="num text-sm font-semibold" dir="ltr">{d.record_id}</p>
        {owner && <p className="text-xs text-ink-soft">{tr("owner", { h: hospitalName(owner, lang) })}</p>}
      </div>
      <div className="grid md:grid-cols-2">
        {side(d.current, "current")}
        {side(d.candidate, "candidate")}
      </div>
      {!mayDecide && owner && <p className="border-t border-line px-5 py-2.5 text-sm text-ink-soft">{tr("notOwner", { h: hospitalName(owner, lang) })}</p>}
      {msg && (
        <p role={msg.ok ? "status" : "alert"} className={`px-5 py-2.5 text-sm ${msg.ok ? "bg-sign-tint text-sign" : "bg-alert-tint text-alert"}`}>{msg.text}</p>
      )}
    </li>
  );
}
