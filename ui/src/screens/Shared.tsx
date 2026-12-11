"use client";

import { useState } from "react";
import Link from "next/link";
import { ApiError, shared, Unreachable, type Accepted, type AccessResult, type InboxItem } from "@/api/client";
import { hlcMs, label, obsValue } from "@/api/fhir";
import { usePoll } from "@/api/usePoll";
import { useNodeStatus } from "@/api/useNodeStatus";
import { useAuth } from "@/auth/AuthContext";
import AppShell from "@/components/AppShell";
import { IconAlert, IconCheck, IconShield } from "@/components/icons";
import { Button, Empty, LoadState, PageHeader, Section, Tag } from "@/components/ui";
import { useI18n } from "@/i18n";
import { useFormat } from "@/i18n/format";
import { term, typeLabel } from "@/i18n/operations";
import { hospitalName } from "@/i18n/places";

type L = { fr: string; ar: string };
const S = {
  title: { fr: "Entre hôpitaux", ar: "بين المستشفيات" },
  intro: {
    fr: "Dossiers que d'autres hôpitaux ont partagés avec le vôtre. Le contenu est chiffré : il ne s'ouvre que pour un motif, avec l'accord d'une majorité d'hôpitaux, et chaque ouverture est inscrite dans leur journal commun.",
    ar: "ملفات شاركتها مستشفيات أخرى مع مستشفاكم. المحتوى مشفر: لا يفتح إلا لسبب وبموافقة أغلبية المستشفيات، وكل فتح يسجل في سجلها المشترك.",
  },
  received: { fr: "Reçus", ar: "المستلمة" },
  receivedHelp: {
    fr: "L'admission accueille le patient : un dossier local et un séjour prévu sont créés ici, sans recopier à la main.",
    ar: "يستقبل مكتب القبول المريض: ينشأ هنا ملف محلي وإقامة مبرمجة دون إعادة الكتابة يدويا.",
  },
  sent: { fr: "Envoyés par cet hôpital", ar: "المرسلة من هذا المستشفى" },
  none: { fr: "Aucun dossier reçu pour l'instant. Quand un hôpital vous transfère un patient, il apparaît ici.", ar: "لا ملفات مستلمة حاليا. عندما يحول إليكم مستشفى مريضا يظهر هنا." },
  noneSent: { fr: "Aucun dossier envoyé.", ar: "لا ملفات مرسلة." },
  from: { fr: "De {h}", ar: "من {h}" },
  to: { fr: "Vers {h}", ar: "إلى {h}" },
  transfer: { fr: "Transfert", ar: "تحويل" },
  version: { fr: "version {v}", ar: "النسخة {v}" },
  accept: { fr: "Accueillir le patient", ar: "استقبال المريض" },
  accepting: { fr: "Accueil…", ar: "جار الاستقبال…" },
  accepted: { fr: "Patient accueilli : dossier local et séjour prévu créés.", ar: "تم استقبال المريض: أنشئ ملف محلي وإقامة مبرمجة." },
  already: { fr: "Déjà accueilli : rien n'a été dupliqué.", ar: "تم استقباله من قبل: لم يكرر شيء." },
  openFile: { fr: "Ouvrir son dossier", ar: "فتح ملفه" },
  welcomed: { fr: "Accueilli", ar: "تم استقباله" },
  read: { fr: "Ouvrir", ar: "فتح" },
  reading: { fr: "Ouverture…", ar: "جار الفتح…" },
  purpose: { fr: "Motif", ar: "السبب" },
  treatment: { fr: "Soins", ar: "العلاج" },
  dispensing: { fr: "Délivrance", ar: "الصرف" },
  emergency: { fr: "Urgence vitale (bris de glace)", ar: "استعجال حيوي (كسر الزجاج)" },
  emergencyHelp: {
    fr: "À n'utiliser que si la vie du patient est en jeu. La lecture est accordée tout de suite, puis examinée par le délégué à la protection des données de l'hôpital d'origine.",
    ar: "لا يستعمل إلا إذا كانت حياة المريض في خطر. تمنح القراءة فورا ثم يراجعها مسؤول حماية المعطيات في المستشفى الأصلي.",
  },
  denied: { fr: "Accès refusé : {r}", ar: "رفض الدخول: {r}" },
  noQuorum: {
    fr: "La majorité des hôpitaux est injoignable : l'accès ne peut pas être autorisé maintenant. Les dossiers locaux restent disponibles dans les services.",
    ar: "أغلبية المستشفيات غير متاحة: لا يمكن منح الدخول الآن. تبقى الملفات المحلية متاحة في المصالح.",
  },
  gwDown: { fr: "La passerelle de l'hôpital ne répond pas. Le travail dans les services continue normalement.", ar: "بوابة المستشفى لا تستجيب. يستمر العمل في المصالح بشكل عادي." },
  proof: { fr: "Origine vérifiée", ar: "مصدر موثق" },
  proofLine: { fr: "Écrit par {who} à {h}, version {v}, publié {t}.", ar: "كتبه {who} في {h}، النسخة {v}، نشر {t}." },
  keys: { fr: "Clé reconstituée avec : {list}", ar: "أعيد بناء المفتاح مع: {list}" },
  hash: { fr: "Empreinte", ar: "البصمة" },
  withheld: { fr: "Masqué pour votre rôle : {list}", ar: "مخفي عن دوركم: {list}" },
  bg: { fr: "Lecture d'urgence enregistrée : elle sera examinée.", ar: "سجلت القراءة الاستعجالية: ستتم مراجعتها." },
  took: { fr: "{ms} ms", ar: "{ms} مللي ثانية" },
  close: { fr: "Fermer", ar: "إغلاق" },
} satisfies Record<string, L>;

const fillL = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ""));

export default function Shared() {
  const { lang } = useI18n();
  const tr = (k: keyof typeof S, v: Record<string, string | number> = {}) => fillL(S[k][lang], v);
  const { user } = useAuth();
  const { status } = useNodeStatus(15000);
  const inbox = usePoll((tok) => shared.inbox(tok), [], 8000);
  const here = status?.hospital ?? user?.hospital ?? "";
  const items = inbox.data?.items ?? [];
  const received = items.filter((i) => i.origin !== here)
    .sort((a, b) => Number(!!a.accepted) - Number(!!b.accepted) || (hlcMs(b.ts) ?? 0) - (hlcMs(a.ts) ?? 0));
  const sent = items.filter((i) => i.origin === here).sort((a, b) => (hlcMs(b.ts) ?? 0) - (hlcMs(a.ts) ?? 0));
  const gwError = inbox.error instanceof Unreachable;

  return (
    <AppShell>
      <PageHeader eyebrow={hospitalName(here, lang)} title={tr("title")} intro={tr("intro")} />
      {gwError ? (
        <p className="rounded-md bg-amber-tint px-4 py-3 text-sm text-amber-ink">{tr("gwDown")}</p>
      ) : !inbox.data ? (
        <LoadState error={inbox.error} loading={inbox.loading} onRetry={inbox.reload} />
      ) : (
        <div className="space-y-10">
          <Section title={tr("received")} count={received.length} help={user?.role === "admission_officer" ? tr("receivedHelp") : undefined}>
            {received.length === 0 ? (
              <Empty>{tr("none")}</Empty>
            ) : (
              <ul className="divide-y divide-line">{received.map((it) => <Row key={it.record_id} it={it} incoming tr={tr} />)}</ul>
            )}
          </Section>
          <Section title={tr("sent")} count={sent.length}>
            {sent.length === 0 ? (
              <Empty>{tr("noneSent")}</Empty>
            ) : (
              <ul className="divide-y divide-line">{sent.map((it) => <Row key={it.record_id} it={it} incoming={false} tr={tr} />)}</ul>
            )}
          </Section>
        </div>
      )}
    </AppShell>
  );
}

/** One shared record with its open / accept controls, for other pages (network patient lookup). */
export function SharedRecord({ it, incoming }: { it: InboxItem; incoming: boolean }) {
  const { lang } = useI18n();
  const tr = (k: keyof typeof S, v: Record<string, string | number> = {}) => fillL(S[k][lang], v);
  return <Row it={it} incoming={incoming} tr={tr} />;
}

function Row({ it, incoming, tr }: { it: InboxItem; incoming: boolean; tr: (k: keyof typeof S, v?: Record<string, string | number>) => string }) {
  const { lang, t } = useI18n();
  const fmt = useFormat();
  const { token, user } = useAuth();
  const [purpose, setPurpose] = useState(user?.role === "pharmacist" ? "dispensing" : "treatment");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [accepted, setAccepted] = useState<Accepted | null>(null);
  const done = it.accepted || !!accepted;
  const [doc, setDoc] = useState<AccessResult | null>(null);
  const isAdmission = user?.role === "admission_officer";
  const to = it.summary?.match(/ to (H-\w+)/)?.[1];

  const fail = (e: unknown) =>
    setError(e instanceof ApiError ? (e.status === 503 ? tr("noQuorum") : e.detail) : e instanceof Unreachable ? tr("gwDown") : String(e));

  const accept = async () => {
    if (!token) return;
    setBusy(true);
    setError(null);
    try {
      setAccepted(await shared.accept(token, it.record_id));
      window.dispatchEvent(new Event("nabd:changed"));
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  const open = async () => {
    if (!token) return;
    setBusy(true);
    setError(null);
    try {
      const r = await shared.access(token, it.record_id, purpose);
      if (!r.granted) setError(tr("denied", { r: r.reason ?? "" }));
      else setDoc(r);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const select =
    "h-9 rounded-md border border-rule bg-white px-2 text-sm outline-none focus:border-sign";

  return (
    <li className="px-5 py-4">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 text-xs text-ink-soft">
            <span className="font-semibold uppercase tracking-[0.04em] rtl:normal-case rtl:tracking-normal">
              {it.summary && !/ to H-|^Transfert/.test(it.summary) ? it.summary : tr("transfer")}
            </span>
            {it.ts && (
              <>
                <span aria-hidden>·</span>
                <span className="num">{fmt.ago(hlcMs(it.ts))}</span>
              </>
            )}
            <span aria-hidden>·</span>
            <span>{tr("version", { v: it.version })}</span>
          </p>
          <p className="mt-0.5 text-base font-semibold">
            {incoming ? tr("from", { h: hospitalName(it.origin, lang) }) : tr("to", { h: to ? hospitalName(to, lang) : "—" })}
          </p>
          <p className="num mt-0.5 text-xs text-ink-faint" dir="ltr">{it.record_id}</p>
        </div>
        {incoming && (
          <div className="flex flex-wrap items-center gap-2">
            {isAdmission && !done && (
              <Button onClick={accept} disabled={busy}>{busy ? tr("accepting") : tr("accept")}</Button>
            )}
            {isAdmission && it.accepted && !accepted && (
              <>
                <Tag tone="ok"><IconCheck size={12} /> {tr("welcomed")}</Tag>
                {it.local_patient && (
                  <Link href={`/patient/?id=${encodeURIComponent(it.local_patient)}`} className="text-sm font-semibold text-sign underline underline-offset-4">{tr("openFile")}</Link>
                )}
              </>
            )}
            {!isAdmission && !doc && (
              <>
                <label className="sr-only" htmlFor={`p-${it.record_id}`}>{tr("purpose")}</label>
                <select id={`p-${it.record_id}`} value={purpose} onChange={(e) => setPurpose(e.target.value)} className={select}>
                  <option value="treatment">{tr("treatment")}</option>
                  {user?.role === "pharmacist" && <option value="dispensing">{tr("dispensing")}</option>}
                  <option value="emergency">{tr("emergency")}</option>
                </select>
                <Button variant={purpose === "emergency" ? "danger" : "primary"} onClick={open} disabled={busy}>
                  {busy ? tr("reading") : tr("read")}
                </Button>
              </>
            )}
          </div>
        )}
      </div>

      {purpose === "emergency" && !doc && !isAdmission && incoming && (
        <p className="mt-3 flex gap-2 rounded-md bg-alert-tint px-3 py-2.5 text-sm text-alert">
          <IconAlert size={16} className="mt-0.5 shrink-0" />
          {tr("emergencyHelp")}
        </p>
      )}
      {error && <p role="alert" className="mt-3 rounded-md bg-alert-tint px-3 py-2.5 text-sm text-alert">{error}</p>}

      {accepted && (
        <div className="arrive mt-3 rounded-md bg-sign-tint px-4 py-3 text-sm">
          <p className="flex items-center gap-2 font-semibold text-sign">
            <IconCheck size={16} /> {accepted.status === "already accepted" ? tr("already") : tr("accepted")}
          </p>
          {accepted.key_shares_from?.length > 0 && (
            <p className="mt-1 text-ink-soft">{tr("keys", { list: accepted.key_shares_from.map((h) => hospitalName(h, lang)).join(t.listSep) })}</p>
          )}
          {accepted.withheld_for_role?.length > 0 && (
            <p className="mt-1 text-ink-soft">{tr("withheld", { list: accepted.withheld_for_role.map((x) => typeLabel(x, lang)).join(t.listSep) })}</p>
          )}
          {accepted.local_patient && (
            <Link href={`/patient/?id=${encodeURIComponent(accepted.local_patient)}`} className="mt-2 inline-block font-semibold text-sign underline underline-offset-4">
              {tr("openFile")}
            </Link>
          )}
        </div>
      )}

      {doc && (
        <div className="arrive mt-4 rounded-lg border border-line">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line bg-hover/60 px-4 py-3">
            <div className="min-w-0 text-sm">
              <p className="flex items-center gap-1.5 font-semibold text-sign"><IconShield size={16} /> {tr("proof")}</p>
              {doc.provenance && (
                <p className="mt-1 text-ink-soft">
                  {tr("proofLine", {
                    who: t.roles[doc.provenance.author.role as keyof typeof t.roles] ?? doc.provenance.author.role,
                    h: hospitalName(doc.provenance.origin, lang),
                    v: doc.provenance.version,
                    t: fmt.ago(hlcMs(doc.provenance.published_at)),
                  })}
                </p>
              )}
              {doc.key_shares_from && (
                <p className="mt-0.5 text-ink-soft">{tr("keys", { list: doc.key_shares_from.map((h) => hospitalName(h, lang)).join(t.listSep) })}</p>
              )}
              {doc.provenance && (
                <p className="mt-0.5 text-xs text-ink-faint">
                  {tr("hash")} <span className="num" dir="ltr">{doc.provenance.content_hash.slice(0, 16)}…</span> · <span className="num">{tr("took", { ms: doc.elapsed_ms ?? 0 })}</span>
                </p>
              )}
            </div>
            <Button variant="quiet" size="sm" onClick={() => setDoc(null)}>{tr("close")}</Button>
          </div>
          {doc.break_glass && <p className="border-b border-line bg-alert-tint px-4 py-2 text-sm text-alert">{tr("bg")}</p>}
          {doc.withheld_for_role && doc.withheld_for_role.length > 0 && (
            <p className="border-b border-line bg-amber-tint px-4 py-2 text-sm text-amber-ink">
              {tr("withheld", { list: doc.withheld_for_role.map((x) => typeLabel(x, lang)).join(t.listSep) })}
            </p>
          )}
          <ul className="divide-y divide-line">
            {(doc.document?.entry ?? []).map(({ resource: r }) => (
              <li key={`${r.resourceType}/${r.id}`} className="grid gap-x-6 px-4 py-2.5 text-sm sm:grid-cols-[10rem_minmax(0,1fr)]">
                <span className="eyebrow pt-0.5">{typeLabel(r.resourceType, lang)}</span>
                <span className="min-w-0">
                  <span className="font-medium">
                    {r.resourceType === "Patient" ? patientLine(r) : label(r) !== r.resourceType ? term(label(r), lang) : r.resourceType === "Encounter" ? encounterLine(r, lang) : ""}
                  </span>
                  {obsValue(r) && <span className="num ms-2 text-ink-soft">{obsValue(r)}</span>}
                  {typeof r.description === "string" && <span className={label(r) === r.resourceType ? "" : "ms-2 text-ink-soft"}>{term(r.description, lang)}</span>}
                  {typeof r.conclusion === "string" && <span className="block text-ink-soft">{r.conclusion}</span>}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </li>
  );
}

function patientLine(r: Record<string, unknown>) {
  const n = (r.name as { family?: string; given?: string[] }[] | undefined)?.[0];
  return [n?.family?.toUpperCase(), n?.given?.join(" "), r.birthDate as string | undefined].filter(Boolean).join(" · ");
}

const CLASS: Record<string, { fr: string; ar: string }> = {
  EMER: { fr: "Urgence", ar: "استعجال" }, IMP: { fr: "Hospitalisation", ar: "استشفاء" }, AMB: { fr: "Consultation", ar: "فحص" },
};
const STATUS: Record<string, { fr: string; ar: string }> = {
  "in-progress": { fr: "en cours", ar: "جارية" }, finished: { fr: "terminé", ar: "منتهية" }, planned: { fr: "prévu", ar: "مبرمجة" },
};
function encounterLine(r: Record<string, unknown>, lang: "fr" | "ar") {
  const c = (r.class as { code?: string } | undefined)?.code ?? "";
  const st = String(r.status ?? "");
  return [CLASS[c]?.[lang] ?? c, STATUS[st]?.[lang] ?? st].filter(Boolean).join(" · ");
}
