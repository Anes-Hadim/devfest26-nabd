"use client";

import { Tab, Tabs } from "@/components/Tabs";
import { gatewayFor } from "@/api/nodes";

import { useEffect, useState } from "react";
import { api, gateway, type GatewayStatus, type Member, type Metric } from "@/api/client";
import { opLabel } from "@/i18n/operations";
import { peerReachable, STALE_AFTER_S, useNodeStatus } from "@/api/useNodeStatus";
import type { NodeStatus } from "@/api/types";
import { usePoll } from "@/api/usePoll";
import DetailRow from "@/components/DetailRow";
import AppShell from "@/components/AppShell";
import { canUseTechnicalTools } from "@/api/roles";
import { useAuth } from "@/auth/AuthContext";
import { Empty, Lamp, LoadState, PageHeader, Tag } from "@/components/ui";
import { fill, useI18n } from "@/i18n";
import { useFormat } from "@/i18n/format";
import { deptName, hospitalName } from "@/i18n/places";

/**
 * The departments of this hospital as they really are: a mesh, no centre.
 * This PC in the middle; a line to every department it copies from, solid
 * when the last copy is fresh, broken red when that department is silent.
 */
function LanMap({ s }: { s: NodeStatus }) {
  const { t, lang } = useI18n();
  const n = s.peers.length;
  const W = 640,
    H = 300,
    cx = W / 2,
    cy = H / 2,
    rx = 250,
    ry = 108;
  const pos = s.peers.map((_, i) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
    return { x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a) };
  });
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={t.net.inside}>
      {/* the mesh between peers, faint: they also copy from each other */}
      {pos.map((p, i) =>
        pos.slice(i + 1).map((q, j) => <line key={`${i}-${j}`} x1={p.x} y1={p.y} x2={q.x} y2={q.y} stroke="var(--color-line)" strokeWidth="1" />),
      )}
      {s.peers.map((p, i) => {
        const ok = !s.isolated && peerReachable(p);
        return (
          <line
            key={p.dept}
            x1={cx}
            y1={cy}
            x2={pos[i].x}
            y2={pos[i].y}
            stroke={ok ? "var(--color-sign)" : "var(--color-lamp-stop)"}
            strokeWidth={ok ? 1.75 : 1.5}
            strokeDasharray={ok ? undefined : "4 5"}
            className="transition-[stroke] duration-500"
          />
        );
      })}
      {s.peers.map((p, i) => {
        const ok = !s.isolated && peerReachable(p);
        const label = deptName(p.dept, lang);
        const w = Math.max(92, label.length * 7.2 + 30);
        return (
          <g key={p.dept} transform={`translate(${pos[i].x - w / 2} ${pos[i].y - 15})`}>
            <rect width={w} height="30" rx="15" fill="var(--color-white)" stroke={ok ? "var(--color-line)" : "var(--color-lamp-stop)"} />
            <circle cx="15" cy="15" r="4" fill={ok ? "var(--color-lamp-ok)" : "var(--color-lamp-stop)"} />
            <text x="26" y="19.5" fontSize="12" fill="var(--color-ink)" fontWeight="500">
              {label}
            </text>
          </g>
        );
      })}
      {(() => {
        const label = deptName(s.department, lang);
        const w = Math.max(128, label.length * 7.6 + 32);
        return (
          <g transform={`translate(${cx - w / 2} ${cy - 23})`}>
            <rect width={w} height="46" rx="10" fill="var(--color-sign)" />
            <text x={w / 2} y="19" textAnchor="middle" fontSize="10.5" fill="white" opacity="0.75">
              {t.net.thisPc}
            </text>
            <text x={w / 2} y="35" textAnchor="middle" fontSize="13" fill="white" fontWeight="600">
              {label}
            </text>
          </g>
        );
      })()}
    </svg>
  );
}

/** The three hospitals, read from each one's gateway: who coordinates, is there a majority. */
function useHospitals(enabled: boolean) {
  const [members, setMembers] = useState<Record<string, Member> | null>(null);
  const [states, setStates] = useState<Record<string, GatewayStatus | null>>({});
  const [own, setOwn] = useState<GatewayStatus | null | undefined>(undefined);
  const [metrics, setMetrics] = useState<Metric[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const run = async () => {
      if (document.visibilityState !== "visible") return;
      const mine = await gateway.status().catch(() => null);
      const m = members ?? (await gateway.members().catch(() => null));
      if (!alive) return;
      setOwn(mine);
      if (m) setMembers(m);
      const voting = Object.entries(m ?? {}).filter(([, v]) => v.voting && v.http);
      const res = await Promise.all(
        voting.map(([id, v]) =>
          gateway
            .status(gatewayFor(id, v.http))
            .then((x) => [id, x] as const)
            .catch(() => [id, null] as const),
        ),
      );
      if (alive) setStates(Object.fromEntries(res));
      if (!metrics.length)
        gateway
          .metrics()
          .then((r) => alive && setMetrics(r.items))
          .catch(() => undefined);
    };
    run();
    const id = setInterval(run, 3000);
    return () => {
      alive = false;
      clearInterval(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, members === null]);
  return { members, states, own, metrics };
}

// The demo writes its measurements in English (scripts); known scenarios are shown in the interface language.
const SCENARIOS: Record<string, { fr: [string, string]; ar: [string, string] }> = {
  "normal-consensus": {
    fr: ["Fonctionnement normal", "Un transfert de CHU A vers CHU B validé par 2 hôpitaux sur 3"],
    ar: ["تشغيل عادي", "تحويل من المستشفى أ إلى ب صادق عليه مستشفيان من ثلاثة"],
  },
  "department-outage": {
    fr: ["Cardiologie et pharmacie coupées du réseau de CHU A", "Urgences : admission, lit, demande d'analyse, résultat validé, transmission"],
    ar: ["فصل أمراض القلب والصيدلية عن شبكة المستشفى أ", "الاستعجالات: تسجيل، سرير، طلب تحليل، نتيجة مصادق عليها، تسليم"],
  },
  "hospital-crash": {
    fr: ["Passerelle de CHU A arrêtée (origine du dossier)", "CHU B lit le dossier de A avec les clés de B et C ; 2 hôpitaux sur 3 continuent"],
    ar: ["توقف بوابة المستشفى أ (مصدر الملف)", "المستشفى ب يقرأ ملف أ بمفاتيح ب وج؛ يستمر اثنان من ثلاثة"],
  },
  "hospital-isolation": {
    fr: ["CHU A coupé des autres hôpitaux (liaison WAN)", "Tous les services de CHU A ; le transfert attend et part au retour"],
    ar: ["فصل المستشفى أ عن المستشفيات الأخرى", "كل مصالح المستشفى أ؛ التحويل ينتظر وينطلق عند العودة"],
  },
  "disk-loss-restore": {
    fr: ["Perte du disque de CHU A (tous les services)", "Les autres hôpitaux continuent ; CHU A restauré depuis la sauvegarde"],
    ar: ["فقدان قرص المستشفى أ (كل المصالح)", "تستمر المستشفيات الأخرى؛ استعادة المستشفى أ من النسخة الاحتياطية"],
  },
};

function Fact({ label, value, tone }: { label: string; value: string; tone?: "warn" }) {
  return (
    <div className="bg-white px-4 py-3.5">
      <dt className="text-xs text-ink-soft">{label}</dt>
      <dd dir="ltr" className={`num mt-0.5 truncate text-start text-lg font-semibold ${tone === "warn" ? "text-amber-ink" : ""}`}>
        {value}
      </dd>
    </div>
  );
}

function Content() {
  const { t, lang } = useI18n();
  const fmt = useFormat();
  const { status: s, state } = useNodeStatus(2000);
  const { user } = useAuth();
  const technical = canUseTechnicalTools(user?.role);
  const parked = usePoll(technical ? (tok) => api.parked(tok) : null, [technical], 5000);
  const { members, states, own, metrics } = useHospitals(technical);

  const someDown = state === "connected" && !!s?.peers.some((p) => !peerReachable(p));
  const headline = state === "connected" ? (someDown ? t.status.connectedSome : t.status.connected) : t.status[state];
  const voting = Object.entries(members ?? {}).filter(([, m]) => m.voting);
  const learners = Object.entries(members ?? {}).filter(([, m]) => !m.voting);
  // the latest measurement of each scenario
  const latest = Object.values(Object.fromEntries(metrics.map((m) => [m.scenario, m])));

  return (
    <>
      <PageHeader
        title={t.net.title}
        aside={
          <p className="flex items-center gap-2 text-sm font-medium" aria-live="polite">
            <Lamp state={someDown ? "offline" : state} />
            {headline}
          </p>
        }
      />

      {!s && <LoadState error={state === "unreachable" ? new Error() : null} loading={state === "checking"} />}

      {s && (
        <Tabs label={t.net.title}>
          <Tab id="inside" label={t.net.inside} sheet={s.peers.length > 0}>
            {s.peers.length === 0 ? (
              <Empty>{t.net.noPeers}</Empty>
            ) : (
              <table aria-label={t.net.inside} className="w-full text-sm">
                <thead className="border-b border-line text-xs text-ink-soft">
                  <tr>
                    <th scope="col" className="px-4 py-3 text-start font-medium">
                      {t.poste.colDept}
                    </th>
                    <th scope="col" className="px-4 py-3 text-end font-medium">
                      {t.poste.colLast}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {s.peers.map((p) => {
                    const ok = !s.isolated && peerReachable(p);
                    const last = p.last_ok_s_ago;
                    return (
                      <tr key={p.dept}>
                        <th scope="row" className="px-4 py-3 text-start">
                          <span className="flex items-center gap-2">
                            <Lamp state={ok ? "connected" : "unreachable"} />
                            {deptName(p.dept, lang)}
                            {!ok && <span className="sr-only">{t.poste.down}</span>}
                          </span>
                        </th>
                        <td className={`num px-4 py-3 text-end ${last === null || last > STALE_AFTER_S ? "text-amber-ink" : "text-ink-soft"}`}>
                          {last == null ? t.poste.never : fmt.ago(Date.now() - last * 1000)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </Tab>
          {technical && (
            <Tab id="between" label={t.net.between}>
              {own === null && <p className="mb-4 rounded-md bg-amber-tint px-3 py-2.5 text-sm text-amber-ink">{t.net.gwDown}</p>}
              <ul className="divide-y divide-line rounded-lg bg-white shadow-panel">
                {voting.map(([id, m]) => {
                  const g = states[id];
                  const here = id === s.hospital;
                  const role = !g
                    ? t.net.unreachable
                    : g.raft.state === "leader"
                      ? t.net.leader
                      : g.raft.state === "candidate"
                        ? t.net.candidate
                        : t.net.follower;
                  return (
                    <DetailRow
                      key={id}
                      title={hospitalName(id, lang) === id ? m.name.replace(/\s*\(synthetic\)/, "") : hospitalName(id, lang)}
                      subtitle={here && t.net.thisPc}
                      summary={
                        <Tag tone={!g ? "alert" : g.isolated ? "warn" : g.raft.state === "leader" ? "brand" : "neutral"}>
                          {g?.isolated ? t.status.offline.split(".")[0] : role}
                        </Tag>
                      }
                    >
                      {g ? (
                        <dl className="grid grid-cols-2 gap-y-2 text-sm">
                          <dt className="text-ink-soft">{t.net.height}</dt>
                          <dd className="num text-end font-medium">{fill(t.net.entries, { n: g.height })}</dd>
                          <dt className="text-ink-soft">{t.net.outbox}</dt>
                          <dd className={`num text-end font-medium ${g.outbox_pending ? "text-amber-ink" : ""}`}>{g.outbox_pending}</dd>
                          <dd className={`col-span-2 mt-1 flex items-center gap-1.5 ${g.quorum ? "text-sign" : "font-semibold text-alert"}`}>
                            <span aria-hidden className={`size-1.5 rounded-full ${g.quorum ? "bg-lamp-ok" : "bg-lamp-stop"}`} />
                            {g.quorum ? t.net.quorum : t.net.noQuorum}
                          </dd>
                        </dl>
                      ) : (
                        <p className="mt-4 text-xs text-ink-soft">{t.net.gwDown.split(".")[0]}.</p>
                      )}
                    </DetailRow>
                  );
                })}
              </ul>
              {learners.length > 0 && (
                <p className="mt-3 text-xs text-ink-soft">
                  <span className="font-semibold text-ink">{t.net.learners} : </span>
                  {learners.map(([, m]) => m.name.replace(/\s*\(synthetic\)/, "")).join(t.listSep)}
                </p>
              )}
            </Tab>
          )}

          {technical && (
            <Tab id="diagnostics" label={t.net.diagnostics} count={s.held || undefined} tone="warn">
              <div className="max-w-2xl rounded-lg bg-white p-4 shadow-panel">
                <LanMap s={s} />
                {s.isolated && <p className="mt-2 rounded-md bg-amber-tint px-3 py-2 text-sm text-amber-ink">{t.poste.isolated}</p>}
                {s.recovered_in_s != null && <p className="mt-2 text-xs text-ink-soft">{fill(t.poste.rebuiltIn, { s: fmt.num(s.recovered_in_s) })}</p>}
              </div>
              <dl className="mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-lg bg-line shadow-panel lg:grid-cols-4">
                <Fact label={t.poste.events} value={fmt.num(s.events)} />
                <Fact label={t.poste.fingerprint} value={s.fingerprint ?? "—"} />
                <Fact label={t.poste.parked} value={fmt.num(s.parked ?? 0)} tone={s.parked ? "warn" : undefined} />
                <Fact label={t.poste.held} value={fmt.num(s.held ?? 0)} />
              </dl>
              {s.peers.length > 0 && (
                <dl className="mt-4 divide-y divide-line rounded-lg bg-white px-4 shadow-panel">
                  {s.peers.map((peer) => (
                    <div key={peer.dept} className="flex flex-wrap justify-between gap-2 py-3 text-sm">
                      <dt className="font-medium">{deptName(peer.dept, lang)}</dt>
                      <dd className="text-ink-soft">
                        {t.poste.colCopied} · <span className="num">{peer.cursor ?? 0}</span>
                        {peer.last_error && <> · {t.poste.errors[peer.last_error] ?? t.poste.errors.other}</>}
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
            </Tab>
          )}
          {technical && latest.length > 0 && (
            <Tab sheet id="proofs" label={t.net.proofs} count={latest.length}>
              <table className="w-full text-sm">
                <thead className="border-b border-line text-xs text-ink-soft">
                  <tr>
                    <th scope="col" className="px-4 py-2.5 text-start font-medium">
                      {t.net.colScenario}
                    </th>
                    <th scope="col" className="hidden px-3 py-2.5 text-start font-medium md:table-cell">
                      {t.net.colAvailable}
                    </th>
                    <th scope="col" className="px-4 py-2.5 text-end font-medium">
                      {t.net.colRecovery}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {latest.map((m) => (
                    <tr key={m.scenario} className="align-top">
                      <td className="px-4 py-2.5">
                        <p className="font-medium">{SCENARIOS[m.scenario]?.[lang][0] ?? m.failure}</p>
                      </td>
                      <td className="hidden px-3 py-2.5 text-ink-soft md:table-cell">{SCENARIOS[m.scenario]?.[lang][1] ?? m.available}</td>
                      <td className="num whitespace-nowrap px-4 py-2.5 text-end font-semibold">{fmt.num(m.recovery_s)} s</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Tab>
          )}

          {technical && parked.data && parked.data.items.length > 0 && (
            <Tab sheet id="parked" label={t.poste.parkedList} count={parked.data.items.length} tone="warn">
              <ul className="divide-y divide-line">
                {parked.data.items.map((ev, i) => (
                  <li key={ev.event_id ?? i} className="px-4 py-2.5 text-sm">
                    {ev.type ? opLabel(ev.type, lang) : t.poste.parked}
                  </li>
                ))}
              </ul>
            </Tab>
          )}
        </Tabs>
      )}
    </>
  );
}

export default function Poste() {
  return (
    <AppShell>
      <Content />
    </AppShell>
  );
}
