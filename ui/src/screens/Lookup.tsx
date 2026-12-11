"use client";

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ApiError, shared, Unreachable, type Identity, type InboxItem } from "@/api/client";
import { hlcMs } from "@/api/fhir";
import { usePoll } from "@/api/usePoll";
import { useNodeStatus } from "@/api/useNodeStatus";
import { useAuth } from "@/auth/AuthContext";
import AppShell from "@/components/AppShell";
import { IconSearch } from "@/components/icons";
import { Button, Empty, LoadState, PageHeader, Section, Tag } from "@/components/ui";
import { useI18n } from "@/i18n";
import { useFormat } from "@/i18n/format";
import { hospitalName } from "@/i18n/places";
import { SharedRecord } from "@/screens/Shared";

type L = { fr: string; ar: string };
const S = {
  title: { fr: "Dossiers d'un patient dans le réseau", ar: "ملفات مريض في الشبكة" },
  search: { fr: "Numéro réseau du patient", ar: "رقم الشبكة للمريض" },
  go: { fr: "Rechercher", ar: "بحث" },
  known: { fr: "Patients déjà vus par cet hôpital", ar: "مرضى سبق أن رآهم هذا المستشفى" },
  knownEmpty: { fr: "Aucun dossier partagé avec cet hôpital pour l'instant.", ar: "لا ملفات مشتركة مع هذا المستشفى حاليا." },
  result: { fr: "Dossiers de ce patient", ar: "ملفات هذا المريض" },
  where: { fr: "Présent dans {n} hôpital(aux)", ar: "موجود في {n} مستشفى" },
  notFound: { fr: "Aucun patient avec ce numéro dans le réseau.", ar: "لا يوجد مريض بهذا الرقم في الشبكة." },
  merged: { fr: "Ce numéro a été réuni avec {g} : voici la fiche commune.", ar: "تم توحيد هذا الرقم مع {g}: هذه هي البطاقة المشتركة." },
  notShared: {
    fr: "Pas partagé avec votre hôpital : seule une urgence vitale permet de l'ouvrir, et elle sera examinée.",
    ar: "غير مشترك مع مستشفاكم: وحدها حالة الاستعجال الحيوي تسمح بفتحه، وستتم مراجعتها.",
  },
  ours: { fr: "Écrit par votre hôpital", ar: "كتبه مستشفاكم" },
  records: { fr: "{n} dossier(s)", ar: "{n} ملف(ات)" },
  gwDown: { fr: "La passerelle de l'hôpital ne répond pas. Le travail dans les services continue normalement.", ar: "بوابة المستشفى لا تستجيب. يستمر العمل في المصالح بشكل عادي." },
} satisfies Record<string, L>;
const fillL = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ""));

export default function Lookup() {
  const { lang } = useI18n();
  const tr = (k: keyof typeof S, v: Record<string, string | number> = {}) => fillL(S[k][lang], v);
  const fmt = useFormat();
  const { token, user } = useAuth();
  const { status } = useNodeStatus(15000);
  const here = status?.hospital ?? user?.hospital ?? "";
  const params = useSearchParams();
  const [q, setQ] = useState(params.get("gpid") ?? "");
  const [asked, setAsked] = useState(params.get("gpid") ?? "");
  const [found, setFound] = useState<Identity | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const inbox = usePoll((tok) => shared.inbox(tok), [], 15000);

  const byRecord = useMemo(() => new Map((inbox.data?.items ?? []).map((i) => [i.record_id, i])), [inbox.data]);
  // one row per network patient this hospital has seen, newest first
  const known = useMemo(() => {
    const m = new Map<string, { gpid: string; origins: Set<string>; n: number; ts: number }>();
    for (const it of inbox.data?.items ?? []) {
      const k = m.get(it.gpid) ?? { gpid: it.gpid, origins: new Set<string>(), n: 0, ts: 0 };
      k.origins.add(it.origin);
      k.n += 1;
      k.ts = Math.max(k.ts, hlcMs(it.ts) ?? 0);
      m.set(it.gpid, k);
    }
    return [...m.values()].sort((a, b) => b.ts - a.ts);
  }, [inbox.data]);

  useEffect(() => {
    const g = asked.trim();
    if (!token || !g) return;
    let alive = true;
    setBusy(true);
    setFound(null);
    setError(null);
    shared
      .identity(token, g)
      .then((r) => alive && setFound(r))
      .catch((e) => alive && (setFound(null), setError(e)))
      .finally(() => alive && setBusy(false));
    history.replaceState(null, "", `${location.pathname}?gpid=${encodeURIComponent(g)}`);
    return () => {
      alive = false;
    };
  }, [token, asked]);

  const origins = [...new Set(found?.records.map((r) => r.origin) ?? [])];
  const asRow = (r: Identity["records"][number]): InboxItem =>
    byRecord.get(r.record_id) ?? { record_id: r.record_id, gpid: found!.gpid, origin: r.origin, version: r.version, summary: null, ts: null };

  return (
    <AppShell>
      <PageHeader eyebrow={hospitalName(here, lang)} title={tr("title")} />

      <form
        onSubmit={(e) => {
          e.preventDefault();
          setAsked(q.trim());
        }}
        className="mb-5 max-w-2xl"
      >
        <label htmlFor="gpid" className="mb-1 block text-sm font-medium">
          {tr("search")}
        </label>
        <div className="flex gap-2">
          <div className="relative min-w-0 flex-1">
            <IconSearch size={18} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-ink-faint" />
            <input
              id="gpid"
              dir="ltr"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="gp-…"
              spellCheck={false}
              autoComplete="off"
              className="num h-10 w-full rounded-md border border-rule bg-white ps-10 pe-3 text-sm outline-none placeholder:text-ink-faint focus:border-sign rtl:text-right"
            />
          </div>
          <Button type="submit" disabled={!q.trim() || busy}>
            {tr("go")}
          </Button>
        </div>
      </form>

      {inbox.error instanceof Unreachable ? (
        <p className="rounded-md bg-amber-tint px-4 py-3 text-sm text-amber-ink">{tr("gwDown")}</p>
      ) : (
        <div>
          {!asked ? (
            <Section title={tr("known")} count={known.length}>
              {known.length === 0 ? (
                <Empty>{tr("knownEmpty")}</Empty>
              ) : (
                <ul className="divide-y divide-line">
                  {known.map((k) => {
                    return (
                      <li key={k.gpid}>
                        <button
                          type="button"
                          onClick={() => {
                            setQ(k.gpid);
                            setAsked(k.gpid);
                          }}
                          className="block w-full px-4 py-3 text-start transition-colors hover:bg-hover"
                        >
                          <span className="block text-sm font-semibold">{[...k.origins].map((o) => hospitalName(o, lang)).join(" + ")}</span>
                          <span className="num block text-xs text-ink-faint" dir="ltr">
                            {k.gpid}
                          </span>
                          <span className="mt-0.5 block text-xs text-ink-soft">
                            {tr("records", { n: k.n })}
                            {k.ts > 0 && <span className="num"> · {fmt.ago(k.ts)}</span>}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Section>
          ) : (
            <div className="min-w-0">
              <button
                type="button"
                className="mb-4 inline-flex min-h-10 items-center gap-2 text-sm font-medium text-sign hover:underline"
                onClick={() => {
                  setAsked("");
                  setFound(null);
                  setQ("");
                  setBusy(false);
                  setError(null);
                  history.replaceState(null, "", location.pathname);
                }}
              >
                <span aria-hidden>{lang === "fr" ? "←" : "→"}</span> {tr("known")}
              </button>
              {busy && !found ? (
                <LoadState error={null} loading />
              ) : error ? (
                error instanceof ApiError && error.status === 404 ? (
                  <Empty>{tr("notFound")}</Empty>
                ) : (
                  <LoadState error={error} loading={false} />
                )
              ) : found ? (
                <Section
                  title={tr("result")}
                  count={found.records.length}
                  action={<span className="text-sm text-ink-soft">{tr("where", { n: origins.length })}</span>}
                >
                  {found.gpid !== asked.trim() && (
                    <p className="border-b border-line bg-sign-tint px-5 py-2.5 text-sm text-sign">{tr("merged", { g: found.gpid })}</p>
                  )}
                  {/* the identity: which hospitals hold something, as a strip of places */}
                  <div className="flex flex-wrap items-center gap-2 border-b border-line px-5 py-3">
                    <span className="num text-sm font-semibold" dir="ltr">
                      {found.gpid}
                    </span>
                    {origins.map((o) => (
                      <Tag key={o} tone={o === here ? "ok" : "neutral"}>
                        {hospitalName(o, lang)}
                      </Tag>
                    ))}
                  </div>
                  <ul className="divide-y divide-line">
                    {found.records.map((r) => {
                      const row = asRow(r);
                      const sharedWithUs = byRecord.has(r.record_id);
                      return (
                        <li key={r.record_id}>
                          {r.origin === here ? (
                            <div className="px-5 py-4">
                              <p className="text-xs text-ink-soft">{tr("ours")}</p>
                              <p className="mt-0.5 text-base font-semibold">{row.summary ?? hospitalName(r.origin, lang)}</p>
                              <p className="num mt-0.5 text-xs text-ink-faint" dir="ltr">
                                {r.record_id} · v{r.version}
                              </p>
                            </div>
                          ) : (
                            <ul>
                              <SharedRecord it={row} incoming />
                              {!sharedWithUs && <p className="-mt-2 px-5 pb-4 text-sm text-amber-ink">{tr("notShared")}</p>}
                            </ul>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </Section>
              ) : null}
            </div>
          )}
        </div>
      )}
    </AppShell>
  );
}
