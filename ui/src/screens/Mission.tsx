"use client";

import { Tab, Tabs } from "@/components/Tabs";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { gateway, nodeStatusAt, shared, type GatewayStatus, type LogEntry } from "@/api/client";
import { hlcMs } from "@/api/fhir";
import { GATEWAYS, NODES, nodeRef, type NodeRef } from "@/api/nodes";
import { usePoll } from "@/api/usePoll";
import { linkState, peerReachable, type LinkState } from "@/api/useNodeStatus";
import type { NodeStatus } from "@/api/types";
import DetailRow from "@/components/DetailRow";
import AppShell from "@/components/AppShell";
import { IconPlay } from "@/components/icons";
import { Lamp, PageHeader, Tag } from "@/components/ui";
import { DEMO } from "@/demo";
import { useI18n } from "@/i18n";
import { useFormat } from "@/i18n/format";
import { deptName, hospitalName } from "@/i18n/places";

type L = { fr: string; ar: string };
const S = {
  title: { fr: "Supervision du réseau", ar: "مراقبة الشبكة" },
  eyebrow: { fr: "Tous les hôpitaux, en direct", ar: "كل المستشفيات، مباشرة" },
  summary: {
    fr: "{up} services sur {all} répondent · {gw} passerelles sur {gwAll} · journal commun : {h} entrées",
    ar: "{up} مصلحة من {all} تستجيب · {gw} بوابة من {gwAll} · السجل المشترك: {h} مدخل",
  },
  quorumOk: { fr: "majorité atteinte", ar: "الأغلبية متوفرة" },
  quorumKo: { fr: "pas de majorité : les décisions communes attendent", ar: "لا أغلبية: القرارات المشتركة تنتظر" },
  leaderIs: { fr: "meneur : {h}", ar: "القائد: {h}" },
  gateway: { fr: "Passerelle", ar: "البوابة" },
  leader: { fr: "Meneur", ar: "قائد" },
  follower: { fr: "Suiveur", ar: "تابع" },
  candidate: { fr: "Élection", ar: "انتخاب" },
  isolated: { fr: "Coupé", ar: "معزول" },
  down: { fr: "Injoignable", ar: "غير متاح" },
  rebuilding: { fr: "Reconstruction", ar: "إعادة بناء" },
  outbox: { fr: "{n} en attente d'envoi", ar: "{n} في انتظار الإرسال" },
  height: { fr: "{n} entrées", ar: "{n} مدخل" },
  events: { fr: "{n} événements", ar: "{n} حدث" },
  peers: { fr: "voit {ok}/{all} services", ar: "يرى {ok}/{all} مصلحة" },
  parked: { fr: "{n} en attente de dépendance", ar: "{n} في انتظار تبعية" },
  held: { fr: "{n} en attente d'accord", ar: "{n} في انتظار موافقة" },
  activity: { fr: "Activité, une barre toutes les 2 s", ar: "النشاط، شريط كل ثانيتين" },
  log: { fr: "Journal commun des hôpitaux", ar: "السجل المشترك للمستشفيات" },
  logDown: { fr: "Journal illisible : la passerelle de cet hôpital ne répond pas.", ar: "السجل غير مقروء: بوابة هذا المستشفى لا تستجيب." },
  demo: { fr: "Provoquer une panne", ar: "إحداث عطل" },
  thisPc: { fr: "ce poste", ar: "هذا الجهاز" },
  accepted: { fr: "inscrit", ar: "مسجل" },
  rejected: { fr: "refusé", ar: "مرفوض" },
  disputed: { fr: "conflit", ar: "تعارض" },
} satisfies Record<string, L>;
type Key = keyof typeof S;
const fillL = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ""));

const KINDS: Record<string, L> = {
  "record.put": { fr: "Dossier publié", ar: "نشر ملف" },
  "record.resolve": { fr: "Version tranchée", ar: "حسم نسخة" },
  "access.request": { fr: "Demande d'accès", ar: "طلب دخول" },
  "access.review": { fr: "Accès d'urgence examiné", ar: "مراجعة دخول استعجالي" },
  "identity.link": { fr: "Patient relié au réseau", ar: "ربط مريض بالشبكة" },
  "identity.merge": { fr: "Fiches réunies", ar: "توحيد بطاقات" },
  "member.propose": { fr: "Adhésion proposée", ar: "اقتراح انضمام" },
  "member.approve": { fr: "Adhésion approuvée", ar: "موافقة على انضمام" },
};

const POLL_MS = 2000;
const BARS = 30;

interface Live {
  status: NodeStatus | null;
  failed: boolean;
  /** events added at each poll, newest last */
  deltas: number[];
}

/** Every department node and gateway, read in parallel; the event deltas make the activity bars. */
function useNetwork() {
  const [nodes, setNodes] = useState<Record<string, Live>>({});
  const [gws, setGws] = useState<Record<string, GatewayStatus | null>>({});
  const last = useRef<Record<string, number>>({});
  useEffect(() => {
    let alive = true;
    const tick = async () => {
      if (document.visibilityState !== "visible") return;
      const [ns, gs] = await Promise.all([
        Promise.all(
          NODES.map((n) =>
            nodeStatusAt(n.url)
              .then((s) => [n.url, s] as const)
              .catch(() => [n.url, null] as const),
          ),
        ),
        Promise.all(
          Object.entries(GATEWAYS).map(([h, url]) =>
            gateway
              .status(url)
              .then((s) => [h, s] as const)
              .catch(() => [h, null] as const),
          ),
        ),
      ]);
      if (!alive) return;
      setNodes((prev) => {
        const next: Record<string, Live> = {};
        for (const [url, s] of ns) {
          const before = last.current[url];
          const d = s && before !== undefined ? Math.max(0, s.events - before) : 0;
          if (s) last.current[url] = s.events;
          next[url] = { status: s ?? prev[url]?.status ?? null, failed: !s, deltas: [...(prev[url]?.deltas ?? []), d].slice(-BARS) };
        }
        return next;
      });
      setGws(Object.fromEntries(gs));
    };
    tick();
    const id = setInterval(tick, POLL_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);
  return { nodes, gws };
}

export default function Mission() {
  const { lang } = useI18n();
  const tr = (k: Key, v: Record<string, string | number> = {}) => fillL(S[k][lang], v);
  const { nodes, gws } = useNetwork();
  const log = usePoll((tok) => shared.log(tok, 18), [], 3000);
  const me = nodeRef();

  const hospitals = [...new Set(NODES.map((n) => n.hospital))];
  const up = NODES.filter((n) => nodes[n.url] && !nodes[n.url].failed).length;
  const gwUp = Object.values(gws).filter(Boolean).length;
  const anyGw = Object.values(gws).find((g) => g && !g.isolated) ?? null;
  const leaderAddr = anyGw?.raft.leader;
  const leaderOrg = Object.entries(gws).find(([, g]) => g && g.raft.self === leaderAddr)?.[0];

  return (
    <AppShell>
      <PageHeader
        eyebrow={tr("eyebrow")}
        title={tr("title")}

        aside={
          DEMO && (
            <Link href="/demo/" className="inline-flex h-9 items-center gap-1.5 rounded-md bg-white px-3.5 text-sm font-medium shadow-panel hover:bg-hover">
              <IconPlay size={16} className="text-sign" />
              {tr("demo")}
            </Link>
          )
        }
      />

      {/* one sentence that says whether the network is whole */}
      <p className="mb-6 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm" aria-live="polite">
        <Lamp state={up === NODES.length && gwUp === Object.keys(GATEWAYS).length ? "connected" : up === 0 ? "unreachable" : "offline"} />
        <span className="num font-medium">
          {tr("summary", { up, all: NODES.length, gw: gwUp, gwAll: Object.keys(GATEWAYS).length, h: anyGw?.height ?? "—" })}
        </span>
        {anyGw && (
          <span className={anyGw.quorum ? "text-sign" : "font-semibold text-alert"}>
            {anyGw.quorum ? tr("quorumOk") : tr("quorumKo")}
            {anyGw.quorum && leaderOrg && <span className="text-ink-soft"> · {tr("leaderIs", { h: hospitalName(leaderOrg, lang) })}</span>}
          </span>
        )}
      </p>

      <Tabs label={tr("title")} initial={me?.hospital}>
        {hospitals.map((h) => (
          <Tab key={h} id={h} label={hospitalName(h, lang)}>
            <HospitalColumn h={h} gw={gws[h]} nodes={NODES.filter((n) => n.hospital === h)} live={nodes} me={me} tr={tr} />
          </Tab>
        ))}
        <Tab id="log" label={tr("log")} count={log.data?.height} sheet>
          {log.error && !log.data ? <p className="px-5 py-4 text-sm text-amber-ink">{tr("logDown")}</p> : <LogList items={log.data?.items ?? []} tr={tr} />}
        </Tab>
      </Tabs>
    </AppShell>
  );
}

function HospitalColumn({
  h,
  gw,
  nodes,
  live,
  me,
  tr,
}: {
  h: string;
  gw: GatewayStatus | null | undefined;
  nodes: NodeRef[];
  live: Record<string, Live>;
  me?: NodeRef;
  tr: (k: Key, v?: Record<string, string | number>) => string;
}) {
  const { lang } = useI18n();
  const gwState: LinkState = gw === undefined ? "checking" : gw === null ? "unreachable" : gw.isolated ? "offline" : "connected";
  const role = gw?.raft.state;
  return (
    <section aria-labelledby={`h-${h}`} className="min-w-0 overflow-hidden rounded-lg bg-white shadow-panel">
      {/* the gateway is the hospital's door to the others: it heads the column */}
      <header className={`border-b border-line px-4 py-3.5 ${gwState === "unreachable" ? "bg-alert-tint" : gwState === "offline" ? "bg-amber-tint" : ""}`}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id={`h-${h}`} className="text-base font-semibold leading-tight">
              {hospitalName(h, lang)}
            </h2>
            <p className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-soft">
              <Lamp state={gwState} />
              {tr("gateway")}
              {gw && <span className="num">· {tr("height", { n: gw.height })}</span>}
            </p>
          </div>
          {gw === null ? (
            <Tag tone="alert">{tr("down")}</Tag>
          ) : gw?.isolated ? (
            <Tag tone="warn">{tr("isolated")}</Tag>
          ) : role === "leader" ? (
            <Tag tone="brand">{tr("leader")}</Tag>
          ) : role ? (
            <Tag>{role === "follower" ? tr("follower") : tr("candidate")}</Tag>
          ) : null}
        </div>
        {gw && gw.outbox_pending > 0 && <p className="mt-2 text-xs font-semibold text-amber-ink">{tr("outbox", { n: gw.outbox_pending })}</p>}
      </header>
      <ul className="divide-y divide-line">
        {nodes.map((n) => (
          <DeptRow key={n.url} n={n} live={live[n.url]} mine={me?.url === n.url} tr={tr} />
        ))}
      </ul>
    </section>
  );
}

function DeptRow({ n, live, mine, tr }: { n: NodeRef; live?: Live; mine: boolean; tr: (k: Key, v?: Record<string, string | number>) => string }) {
  const { lang } = useI18n();
  const s = live?.status ?? null;
  const state: LinkState = !live ? "checking" : linkState(live.failed ? null : s, live.failed);
  const peersOk = s ? s.peers.filter(peerReachable).length : 0;

  return (
    <DetailRow
      title={deptName(n.dept, lang)}
      label={
        <span className="flex items-center gap-2">
          <Lamp state={state} />
          {deptName(n.dept, lang)}
        </span>
      }
      subtitle={mine && tr("thisPc")}
      summary={
        state === "unreachable" ? (
          <Tag tone="alert">{tr("down")}</Tag>
        ) : state === "rebuilding" ? (
          <Tag tone="alert">{tr("rebuilding")}</Tag>
        ) : state === "offline" ? (
          <Tag tone="warn">{tr("isolated")}</Tag>
        ) : !!s?.parked ? (
          <Tag tone="warn">{tr("parked", { n: s.parked })}</Tag>
        ) : !!s?.held ? (
          <Tag tone="warn">{tr("held", { n: s.held })}</Tag>
        ) : undefined
      }
    >
      <div className="flex flex-wrap items-end justify-between gap-4 text-sm">
        <div className="space-y-1">
          {!s && <p className="text-ink-soft">{live?.failed ? tr("down") : "…"}</p>}
          {s && <p className="num">{tr("events", { n: s.events })}</p>}
          {s && s.peers.length > 0 && (
            <p className={peersOk < s.peers.length && !s.isolated ? "font-semibold text-amber-ink" : ""}>
              {tr("peers", { ok: s.isolated ? 0 : peersOk, all: s.peers.length })}
            </p>
          )}
          {!!s?.parked && <p className="text-amber-ink">{tr("parked", { n: s.parked })}</p>}
          {!!s?.held && <p className="text-amber-ink">{tr("held", { n: s.held })}</p>}
        </div>
        {s && <Spark deltas={live?.deltas ?? []} label={tr("activity")} tone={state === "offline" ? "warn" : "ok"} />}
      </div>
    </DetailRow>
  );
}

/** Events written per poll. */
function Spark({ deltas, label, tone }: { deltas: number[]; label: string; tone: "ok" | "warn" }) {
  const max = Math.max(1, ...deltas);
  const w = 3;
  const gap = 1.5;
  const H = 22;
  const pad = Array(Math.max(0, BARS - deltas.length))
    .fill(0)
    .concat(deltas) as number[];
  return (
    <svg role="img" aria-label={`${label} : ${deltas.reduce((a, b) => a + b, 0)}`} width={BARS * (w + gap)} height={H} className="shrink-0 rtl:-scale-x-100">
      {pad.map((d, i) => {
        const h = d === 0 ? 1.5 : 3 + (d / max) * (H - 3);
        return (
          <rect
            key={i}
            x={i * (w + gap)}
            y={H - h}
            width={w}
            height={h}
            rx={1}
            className={d === 0 ? "fill-line" : tone === "warn" ? "fill-lamp-warn" : "fill-sign"}
          />
        );
      })}
    </svg>
  );
}

function LogList({ items, tr }: { items: LogEntry[]; tr: (k: Key, v?: Record<string, string | number>) => string }) {
  const { lang, t } = useI18n();
  const fmt = useFormat();
  if (!items.length) return <p className="px-5 py-4 text-sm text-ink-soft">—</p>;
  return (
    <ol className="divide-y divide-line">
      {[...items].reverse().map((e) => {
        const ts = hlcMs((e as LogEntry & { ts?: string }).ts);
        const tone = e.status === "accepted" ? "ok" : e.status === "disputed" ? "warn" : "alert";
        return (
          <DetailRow
            key={e.height}
            title={KINDS[e.kind]?.[lang] ?? e.kind}
            subtitle={
              <>
                {hospitalName(e.org, lang)}
                {ts && (
                  <>
                    {" "}
                    · <span className="num">{fmt.time(ts)}</span>
                  </>
                )}
              </>
            }
            summary={<Tag tone={tone}>{e.status === "accepted" ? tr("accepted") : e.status === "disputed" ? tr("disputed") : tr("rejected")}</Tag>}
          >
            <div className="space-y-2 text-sm">
              <p>
                #{e.height} · {hospitalName(e.org, lang)}
                {ts && <> · {fmt.dateTime(ts)}</>}
              </p>
              {e.author && (
                <p>
                  {t.roles[e.author.role] ?? e.author.role} · <bdi dir="ltr">{e.author.user_id}</bdi>
                </p>
              )}
              {e.reason && <p className="text-amber-ink">{e.reason}</p>}
              {e.target && (
                <p className="break-all">
                  <bdi dir="ltr">{e.target}</bdi>
                </p>
              )}
              <details className="border-t border-line pt-2">
                <summary className="cursor-pointer font-medium text-sign">{t.audit.hash}</summary>
                <p className="mt-2 break-all text-xs">
                  <bdi dir="ltr">{e.hash}</bdi>
                </p>
              </details>
            </div>
          </DetailRow>
        );
      })}
    </ol>
  );
}
