"use client";

import { useState } from "react";
import { ApiError, shared, Unreachable, type BreakGlass } from "@/api/client";
import { usePoll } from "@/api/usePoll";
import { useAuth } from "@/auth/AuthContext";
import AppShell from "@/components/AppShell";
import { IconShield } from "@/components/icons";
import { Button, Empty, LoadState, PageHeader, Section, Tag } from "@/components/ui";
import { useI18n } from "@/i18n";
import { hospitalName } from "@/i18n/places";

const S = {
  title: { fr: "Accès d'urgence à vérifier", ar: "الدخول الاستعجالي للمراجعة" },
  intro: {
    fr: "En urgence vitale, un médecin d'un autre hôpital peut ouvrir un dossier de votre hôpital sans attendre (« bris de glace »). Chaque ouverture est inscrite dans le journal commun ; vous dites ici si elle était justifiée. Votre avis est inscrit dans le même journal et ne peut pas être effacé.",
    ar: "في حالة الاستعجال الحيوي يمكن لطبيب من مستشفى آخر فتح ملف من مستشفاكم دون انتظار (كسر الزجاج). يسجل كل فتح في السجل المشترك، وتقررون هنا إن كان مبررا. يسجل رأيكم في نفس السجل ولا يمكن محوه.",
  },
  pending: { fr: "À examiner", ar: "للمراجعة" },
  done: { fr: "Déjà examinés", ar: "تمت مراجعتها" },
  none: { fr: "Aucune ouverture d'urgence à examiner.", ar: "لا يوجد دخول استعجالي للمراجعة." },
  noneDone: { fr: "Rien d'examiné pour l'instant.", ar: "لم تتم مراجعة شيء بعد." },
  who: { fr: "{role} de {h}", ar: "{role} من {h}" },
  record: { fr: "Dossier", ar: "الملف" },
  entry: { fr: "Entrée n° {n} du journal commun", ar: "المدخل رقم {n} في السجل المشترك" },
  note: { fr: "Note (ce qui a été vérifié)", ar: "ملاحظة (ما تم التحقق منه)" },
  notePh: { fr: "Par exemple : patient admis inconscient aux urgences de H-B, appel du médecin confirmé.", ar: "مثلا: مريض أدخل فاقدا للوعي، تم تأكيد اتصال الطبيب." },
  ok: { fr: "Justifié", ar: "مبرر" },
  ko: { fr: "Non justifié", ar: "غير مبرر" },
  saving: { fr: "Enregistrement…", ar: "جار التسجيل…" },
  noQuorum: { fr: "La majorité des hôpitaux est injoignable : réessayez quand le réseau revient.", ar: "أغلبية المستشفيات غير متاحة: أعيدوا المحاولة عند عودة الشبكة." },
  gwDown: { fr: "La passerelle de l'hôpital ne répond pas.", ar: "بوابة المستشفى لا تستجيب." },
  by: { fr: "par {u}", ar: "بواسطة {u}" },
} as const;
const fillL = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ""));

export default function Review() {
  const { lang } = useI18n();
  const { user } = useAuth();
  const tr = (k: keyof typeof S, v: Record<string, string | number> = {}) => fillL(S[k][lang], v);
  const list = usePoll((tok) => shared.breakGlass(tok, "all"), [], 8000);
  const items = list.data?.items ?? [];
  const pending = items.filter((i) => !i.review).sort((a, b) => b.audit_height - a.audit_height);
  const reviewed = items.filter((i) => i.review).sort((a, b) => b.audit_height - a.audit_height);

  return (
    <AppShell>
      <PageHeader eyebrow={hospitalName(user?.hospital ?? "", lang)} title={tr("title")} intro={tr("intro")} />
      {list.error instanceof Unreachable ? (
        <p className="rounded-md bg-amber-tint px-4 py-3 text-sm text-amber-ink">{tr("gwDown")}</p>
      ) : !list.data ? (
        <LoadState error={list.error} loading={list.loading} onRetry={list.reload} />
      ) : (
        <div className="space-y-10">
          <Section title={tr("pending")} count={pending.length} tone="alert">
            {pending.length === 0 ? <Empty icon={<IconShield size={16} />}>{tr("none")}</Empty> : (
              <ul className="divide-y divide-line">{pending.map((i) => <Item key={i.request_id} i={i} tr={tr} onDone={list.reload} />)}</ul>
            )}
          </Section>
          <Section title={tr("done")} count={reviewed.length}>
            {reviewed.length === 0 ? <Empty>{tr("noneDone")}</Empty> : (
              <ul className="divide-y divide-line">{reviewed.map((i) => <Item key={i.request_id} i={i} tr={tr} onDone={list.reload} />)}</ul>
            )}
          </Section>
        </div>
      )}
    </AppShell>
  );
}

function Item({ i, tr, onDone }: { i: BreakGlass; tr: (k: keyof typeof S, v?: Record<string, string | number>) => string; onDone: () => void }) {
  const { lang, t } = useI18n();
  const { token } = useAuth();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const role = t.roles[i.by_user.role as keyof typeof t.roles] ?? i.by_user.role;

  const send = async (verdict: string) => {
    if (!token) return;
    setBusy(true);
    setError(null);
    try {
      await shared.review(token, i.request_id, verdict, note.trim());
      onDone();
    } catch (e) {
      setError(e instanceof ApiError ? (e.status === 503 ? tr("noQuorum") : e.detail) : e instanceof Unreachable ? tr("gwDown") : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className="px-5 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-base font-semibold">{tr("who", { role, h: hospitalName(i.by_org, lang) })}</p>
          <p className="mt-0.5 text-sm text-ink-soft">
            {tr("record")} <span className="num" dir="ltr">{i.record_id}</span> · {tr("entry", { n: i.audit_height })}
          </p>
          <p className="num mt-0.5 text-xs text-ink-faint" dir="ltr">{i.by_user.user_id}</p>
        </div>
        {i.review && (
          <div className="text-end">
            <Tag tone={i.review.verdict === "justified" ? "ok" : "alert"}>{i.review.verdict === "justified" ? tr("ok") : tr("ko")}</Tag>
            {i.review.note && <p className="mt-1 max-w-[40ch] text-sm text-ink-soft">{i.review.note}</p>}
            <p className="num mt-0.5 text-xs text-ink-faint">{tr("by", { u: i.review.by.user_id })}</p>
          </div>
        )}
      </div>
      {!i.review && (
        <div className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
          <div>
            <label htmlFor={`n-${i.request_id}`} className="mb-1 block text-sm font-medium">{tr("note")}</label>
            <input id={`n-${i.request_id}`} value={note} onChange={(e) => setNote(e.target.value)} placeholder={tr("notePh")}
              className="h-10 w-full rounded-md border border-rule bg-white px-3 text-sm outline-none placeholder:text-ink-faint focus:border-sign" />
          </div>
          <div className="flex gap-2">
            <Button onClick={() => send("justified")} disabled={busy}>{busy ? tr("saving") : tr("ok")}</Button>
            <Button variant="danger" onClick={() => send("not justified")} disabled={busy}>{tr("ko")}</Button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="mt-2 rounded-md bg-alert-tint px-3 py-2 text-sm text-alert">{error}</p>}
    </li>
  );
}
