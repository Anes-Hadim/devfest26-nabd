"use client";

import { useState } from "react";
import Link from "next/link";
import { ApiError, shared, Unreachable, type Accepted, type AccessResult, type InboxItem } from "@/api/client";
import { displayName, hlcMs, label, obsValue, type PatientRes } from "@/api/fhir";
import { useInbox } from "@/api/useInbox";
import { useNodeStatus } from "@/api/useNodeStatus";
import { useAuth } from "@/auth/AuthContext";
import { Tab, Tabs } from "@/components/Tabs";
import AppShell from "@/components/AppShell";
import DetailDialog from "@/components/DetailDialog";
import { IconAlert, IconCheck, IconChevron, IconShield } from "@/components/icons";
import { Button, Empty, LoadState, PageHeader, Tag } from "@/components/ui";
import { useI18n } from "@/i18n";
import { useFormat } from "@/i18n/format";
import { term, typeLabel } from "@/i18n/operations";
import { hospitalName } from "@/i18n/places";

type L = { fr: string; ar: string };
const S = {
  title: { fr: "Entre hôpitaux", ar: "بين المستشفيات" },
  received: { fr: "Reçus", ar: "المستلمة" },
  sent: { fr: "Envoyés", ar: "المرسلة" },
  none: { fr: "Aucun dossier reçu.", ar: "لا ملفات مستلمة." },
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
  unavailable: { fr: "Dossier temporairement indisponible.", ar: "الملف غير متاح مؤقتا." },
  notShared: { fr: "Ce dossier n’est pas partagé avec votre hôpital.", ar: "هذا الملف غير مشترك مع مستشفاكم." },
  networkFile: { fr: "Dossier réseau", ar: "ملف الشبكة" },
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
  gwDown: {
    fr: "La passerelle de l'hôpital ne répond pas. Le travail dans les services continue normalement.",
    ar: "بوابة المستشفى لا تستجيب. يستمر العمل في المصالح بشكل عادي.",
  },
  proof: { fr: "Origine vérifiée", ar: "مصدر موثق" },
  proofLine: { fr: "Écrit par {who} à {h}, version {v}, publié {t}.", ar: "كتبه {who} في {h}، النسخة {v}، نشر {t}." },
  withheld: { fr: "Masqué pour votre rôle : {list}", ar: "مخفي عن دوركم: {list}" },
  bg: { fr: "Lecture d'urgence enregistrée : elle sera examinée.", ar: "سجلت القراءة الاستعجالية: ستتم مراجعتها." },
} satisfies Record<string, L>;

const fillL = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ""));

export default function Shared() {
  const { lang, t } = useI18n();
  const tr = (k: keyof typeof S, v: Record<string, string | number> = {}) => fillL(S[k][lang], v);
  const { user } = useAuth();
  const { status } = useNodeStatus(15000);
  const inbox = useInbox(8000);
  const here = status?.hospital ?? user?.hospital ?? "";
  const items = inbox.data?.items ?? [];
  const received = items
    .filter((i) => i.origin !== here)
    .sort((a, b) => Number(!!a.accepted) - Number(!!b.accepted) || (hlcMs(b.ts) ?? 0) - (hlcMs(a.ts) ?? 0));
  const sent = items.filter((i) => i.origin === here).sort((a, b) => (hlcMs(b.ts) ?? 0) - (hlcMs(a.ts) ?? 0));
  const showRows = (rows: InboxItem[], incoming: boolean) =>
    rows.length ? (
      <ul className="divide-y divide-line">
        {rows.map((it) => (
          <Row key={`${it.record_id}-${it.version}`} it={it} incoming={incoming} tr={tr} person={inbox.localPatients.get(it.record_id)} listed linkToIdentity />
        ))}
      </ul>
    ) : (
      <Empty>{incoming ? tr("none") : tr("noneSent")}</Empty>
    );

  return (
    <AppShell>
      <PageHeader eyebrow={hospitalName(here, lang)} title={tr("title")} />
      {inbox.error instanceof Unreachable ? (
        <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-md bg-amber-tint px-4 py-3 text-sm text-amber-ink">
          <span>{tr("gwDown")}</span>
          <Button size="sm" variant="secondary" onClick={inbox.reload}>
            {t.common.retry}
          </Button>
        </div>
      ) : inbox.error || !inbox.data ? (
        <LoadState error={inbox.error} loading={inbox.loading} onRetry={inbox.reload} />
      ) : null}
      {inbox.data && (
        <Tabs label={tr("title")} initial={received.length || !sent.length ? "received" : "sent"}>
          <Tab id="received" label={tr("received")} count={received.length} sheet={received.length > 0}>
            {showRows(received, true)}
          </Tab>
          <Tab id="sent" label={tr("sent")} count={sent.length} sheet={sent.length > 0}>
            {showRows(sent, false)}
          </Tab>
        </Tabs>
      )}
    </AppShell>
  );
}

/** One shared record with its open / accept controls, for other pages (network patient lookup). */
export function SharedRecord({ it, incoming, person, listed }: { it: InboxItem; incoming: boolean; person?: { id: string; name: string }; listed: boolean }) {
  const { lang } = useI18n();
  const tr = (k: keyof typeof S, v: Record<string, string | number> = {}) => fillL(S[k][lang], v);
  return <Row it={it} incoming={incoming} tr={tr} person={person} listed={listed} />;
}

function Row({
  it,
  incoming,
  tr,
  person,
  listed,
  linkToIdentity,
}: {
  it: InboxItem;
  incoming: boolean;
  tr: (k: keyof typeof S, v?: Record<string, string | number>) => string;
  person?: { id: string; name: string };
  listed: boolean;
  linkToIdentity?: boolean;
}) {
  const { lang, t } = useI18n();
  const fmt = useFormat();
  const { token, user } = useAuth();
  const [purpose, setPurpose] = useState(user?.role === "pharmacist" ? "dispensing" : "treatment");
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [accepted, setAccepted] = useState<Accepted | null>(null);
  const done = it.accepted || !!accepted;
  const [doc, setDoc] = useState<AccessResult | null>(null);
  const isAdmission = user?.role === "admission_officer";
  const to = it.summary?.match(/ to (H-\w+)/)?.[1];

  const route = incoming ? tr("from", { h: hospitalName(it.origin, lang) }) : to ? tr("to", { h: hospitalName(to, lang) }) : tr("sent");
  const patient = doc?.document?.entry?.find(({ resource }) => resource.resourceType === "Patient")?.resource;
  const name = person?.name || displayName(patient as PatientRes | undefined);
  const heading = name || tr("transfer");
  const pid = accepted?.local_patient ?? it.local_patient ?? person?.id;
  const date = hlcMs(it.ts);
  const mayWelcome = incoming && listed && isAdmission && !done;

  const fail = (e: unknown) =>
    setError(e instanceof ApiError ? (e.status === 503 ? tr("noQuorum") : e.detail) : e instanceof Unreachable ? tr("gwDown") : String(e));

  const accept = async () => {
    if (!token || !patient || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await shared.accept(token, it.record_id);
      if (result.status !== "accepted" && result.status !== "already accepted") {
        setError(tr("unavailable"));
        return;
      }
      setAccepted(result);
      window.dispatchEvent(new Event("nabd:changed"));
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  const read = async (accessPurpose: string) => {
    if (!token) return;
    setBusy(true);
    setError(null);
    try {
      const r = await shared.access(token, it.record_id, accessPurpose);
      if (!r.granted) setError(tr("denied", { r: r.reason ?? "" }));
      else if (!r.readable) setError(tr("unavailable"));
      else setDoc(r);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const openDetails = () => {
    setExpanded(true);
    if (mayWelcome && !doc && !busy) void read("referral");
  };

  return (
    <li>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={openDetails}
        className="flex min-h-14 w-full items-center gap-3 px-5 py-3 text-start text-sm hover:bg-hover focus-visible:-outline-offset-2"
      >
        <span className="min-w-0 flex-1">
          <span className="block break-words font-semibold">{heading}</span>
          <span className="mt-0.5 block text-xs text-ink-soft">
            {route}
            {date && <> · {fmt.dateTime(date)}</>}
          </span>
        </span>
        {done && <Tag tone="ok">{tr("welcomed")}</Tag>}
        <IconChevron size={16} className="shrink-0 text-ink-faint rtl:-scale-x-100" />
      </button>
      {expanded && (
        <DetailDialog title={heading} wide onClose={() => setExpanded(false)}>
          <div className="space-y-3">
            <p className="text-sm text-ink-soft">
              {route}
              {date && <> · {fmt.dateTime(date)}</>}
              {it.version > 1 && <> · {tr("version", { v: it.version })}</>}
            </p>
            {incoming && !listed && <p className="text-sm text-amber-ink">{tr("notShared")}</p>}
            {incoming && !isAdmission && !doc && (
              <div className="flex flex-wrap items-center gap-2">
                <label className="sr-only" htmlFor={`p-${it.record_id}`}>
                  {tr("purpose")}
                </label>
                <select
                  id={`p-${it.record_id}`}
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value)}
                  className="h-9 max-w-full rounded-md border border-rule bg-white px-2 text-sm focus:border-sign"
                >
                  <option value="treatment">{tr("treatment")}</option>
                  {user?.role === "pharmacist" && <option value="dispensing">{tr("dispensing")}</option>}
                  <option value="emergency">{tr("emergency")}</option>
                </select>
                <Button variant={purpose === "emergency" ? "danger" : "primary"} onClick={() => read(purpose)} disabled={busy}>
                  {busy ? tr("reading") : tr("read")}
                </Button>
              </div>
            )}
            {incoming && !isAdmission && purpose === "emergency" && !doc && (
              <p className="flex gap-2 rounded-md bg-alert-tint px-3 py-2.5 text-sm text-alert">
                <IconAlert size={16} className="mt-0.5 shrink-0" />
                {tr("emergencyHelp")}
              </p>
            )}
            {incoming && isAdmission && busy && !doc && (
              <p role="status" className="text-sm text-ink-soft">
                {tr("reading")}
              </p>
            )}
            {error && (
              <p role="alert" className="rounded-md bg-alert-tint px-3 py-2 text-sm text-alert">
                {error}
              </p>
            )}
            {accepted && (
              <p role="status" className="flex items-center gap-2 rounded-md bg-sign-tint px-3 py-2 text-sm font-medium text-sign">
                <IconCheck size={16} />
                {accepted.status === "already accepted" ? tr("already") : tr("accepted")}
              </p>
            )}
            {doc && (
              <div className="arrive mt-4 rounded-lg border border-line">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line bg-hover/60 px-4 py-3">
                  <details className="min-w-0 text-sm">
                    <summary className="cursor-pointer font-semibold text-sign">
                      <IconShield className="inline" size={16} /> {tr("proof")}
                    </summary>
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
                  </details>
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
                          {r.resourceType === "Patient"
                            ? patientLine(r)
                            : label(r) !== r.resourceType
                              ? term(label(r), lang)
                              : r.resourceType === "Encounter"
                                ? encounterLine(r, lang)
                                : ""}
                        </span>
                        {r.resourceType !== "Patient" && obsValue(r) && <span className="num ms-2 text-ink-soft">{obsValue(r)}</span>}
                        {typeof r.description === "string" && (
                          <span className={label(r) === r.resourceType ? "" : "ms-2 text-ink-soft"}>{term(r.description, lang)}</span>
                        )}
                        {typeof r.conclusion === "string" && <span className="block text-ink-soft">{r.conclusion}</span>}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {(pid || linkToIdentity || mayWelcome) && (
              <div className="flex flex-wrap items-center gap-3 border-t border-line pt-3">
                {pid && (
                  <Link href={`/patient/?id=${encodeURIComponent(pid)}`} className="text-sm font-semibold text-sign underline underline-offset-4">
                    {tr("openFile")}
                  </Link>
                )}
                {linkToIdentity && (
                  <Link href={`/lookup/?gpid=${encodeURIComponent(it.gpid)}`} className="text-sm font-medium text-sign hover:underline">
                    {tr("networkFile")}
                  </Link>
                )}
                {mayWelcome && (patient ? (
                  <Button className="ms-auto" onClick={accept} disabled={busy}>
                    {busy ? tr("accepting") : tr("accept")}
                  </Button>
                ) : !busy && error ? (
                  <Button className="ms-auto" onClick={() => read("referral")}>{t.common.retry}</Button>
                ) : null)}
              </div>
            )}
          </div>
        </DetailDialog>
      )}
    </li>
  );
}

function patientLine(r: Record<string, unknown>) {
  const n = (r.name as { family?: string; given?: string[] }[] | undefined)?.[0];
  return [n?.family?.toUpperCase(), n?.given?.join(" "), r.birthDate as string | undefined].filter(Boolean).join(" · ");
}

const CLASS: Record<string, { fr: string; ar: string }> = {
  EMER: { fr: "Urgence", ar: "استعجال" },
  IMP: { fr: "Hospitalisation", ar: "استشفاء" },
  AMB: { fr: "Consultation", ar: "فحص" },
};
const STATUS: Record<string, { fr: string; ar: string }> = {
  "in-progress": { fr: "en cours", ar: "جارية" },
  finished: { fr: "terminé", ar: "منتهية" },
  planned: { fr: "prévu", ar: "مبرمجة" },
};
function encounterLine(r: Record<string, unknown>, lang: "fr" | "ar") {
  const c = (r.class as { code?: string } | undefined)?.code ?? "";
  const st = String(r.status ?? "");
  return [CLASS[c]?.[lang] ?? c, STATUS[st]?.[lang] ?? st].filter(Boolean).join(" · ");
}
