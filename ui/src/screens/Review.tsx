"use client";

import { useState } from "react";
import { ApiError, shared, Unreachable, type BreakGlass } from "@/api/client";
import { usePoll } from "@/api/usePoll";
import { useAuth } from "@/auth/AuthContext";
import { Tab, Tabs } from "@/components/Tabs";
import DetailRow from "@/components/DetailRow";
import AppShell from "@/components/AppShell";
import { IconShield } from "@/components/icons";
import { Button, Empty, LoadState, PageHeader, Tag } from "@/components/ui";
import { useI18n } from "@/i18n";
import { hospitalName } from "@/i18n/places";

const S = {
  title: { fr: "Accès d'urgence à vérifier", ar: "الدخول الاستعجالي للمراجعة" },
  pending: { fr: "À examiner", ar: "للمراجعة" },
  done: { fr: "Déjà examinés", ar: "تمت مراجعتها" },
  none: { fr: "Aucune ouverture d'urgence à examiner.", ar: "لا يوجد دخول استعجالي للمراجعة." },
  noneDone: { fr: "Rien d'examiné pour l'instant.", ar: "لم تتم مراجعة شيء بعد." },
  who: { fr: "{role} de {h}", ar: "{role} من {h}" },
  entry: { fr: "Entrée n° {n} du journal commun", ar: "المدخل رقم {n} في السجل المشترك" },
  examine: { fr: "Examiner", ar: "مراجعة" },
  note: { fr: "Note (ce qui a été vérifié)", ar: "ملاحظة (ما تم التحقق منه)" },
  ok: { fr: "Justifié", ar: "مبرر" },
  ko: { fr: "Non justifié", ar: "غير مبرر" },
  saving: { fr: "Enregistrement…", ar: "جار التسجيل…" },
  noQuorum: {
    fr: "La majorité des hôpitaux est injoignable : réessayez quand le réseau revient.",
    ar: "أغلبية المستشفيات غير متاحة: أعيدوا المحاولة عند عودة الشبكة.",
  },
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
      <PageHeader eyebrow={hospitalName(user?.hospital ?? "", lang)} title={tr("title")} />
      {list.error instanceof Unreachable ? (
        <p className="rounded-md bg-amber-tint px-4 py-3 text-sm text-amber-ink">{tr("gwDown")}</p>
      ) : !list.data ? (
        <LoadState error={list.error} loading={list.loading} onRetry={list.reload} />
      ) : (
        <Tabs label={tr("title")} initial={pending.length || !reviewed.length ? "pending" : "reviewed"}>
          <Tab id="pending" label={tr("pending")} count={pending.length} sheet={pending.length > 0} tone="alert">
            {pending.length === 0 ? (
              <Empty icon={<IconShield size={16} />}>{tr("none")}</Empty>
            ) : (
              <ul className="divide-y divide-line">
                {pending.map((i) => (
                  <Item key={i.request_id} i={i} tr={tr} onDone={list.reload} />
                ))}
              </ul>
            )}
          </Tab>
          <Tab id="reviewed" label={tr("done")} count={reviewed.length} sheet={reviewed.length > 0}>
            {reviewed.length === 0 ? (
              <Empty>{tr("noneDone")}</Empty>
            ) : (
              <ul className="divide-y divide-line">
                {reviewed.map((i) => (
                  <Item key={i.request_id} i={i} tr={tr} onDone={list.reload} />
                ))}
              </ul>
            )}
          </Tab>
        </Tabs>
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

  const title = tr("who", { role, h: hospitalName(i.by_org, lang) });
  const verdict = i.review && <Tag tone={i.review.verdict === "justified" ? "ok" : "alert"}>{i.review.verdict === "justified" ? tr("ok") : tr("ko")}</Tag>;
  return (
    <DetailRow title={title} subtitle={tr("entry", { n: i.audit_height })} summary={verdict} action={!i.review ? tr("examine") : undefined}>
      <div className="space-y-3 text-sm">
        <p className="text-ink-soft">{tr("entry", { n: i.audit_height })}</p>
        {i.review ? (
          <div className="border-t border-line pt-3">
            {verdict}
            {i.review.note && <p className="mt-2 whitespace-pre-wrap">{i.review.note}</p>}
            <p className="mt-1 text-xs text-ink-soft">{tr("by", { u: i.review.by.user_id })}</p>
          </div>
        ) : (
          <div className="border-t border-line pt-3">
            <label htmlFor={`n-${i.request_id}`} className="mb-1 block font-medium">
              {tr("note")}
            </label>
            <textarea
              id={`n-${i.request_id}`}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={3}
              className="w-full rounded-md border border-rule px-3 py-2 focus:border-sign"
            />
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <Button variant="danger" onClick={() => send("not justified")} disabled={busy}>
                {tr("ko")}
              </Button>
              <Button onClick={() => send("justified")} disabled={busy}>
                {busy ? tr("saving") : tr("ok")}
              </Button>
            </div>
          </div>
        )}
        {error && (
          <p role="alert" className="rounded-md bg-alert-tint px-3 py-2 text-alert">
            {error}
          </p>
        )}
      </div>
    </DetailRow>
  );
}
