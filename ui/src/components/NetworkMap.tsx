"use client";

import type { Service } from "@/api/client";
import { useI18n } from "@/i18n";
import { deptName, hospitalName } from "@/i18n/places";

type L = { fr: string; ar: string };
const S = {
  wan: { fr: "Réseau entre hôpitaux", ar: "الشبكة بين المستشفيات" },
  lan: { fr: "réseau local", ar: "شبكة محلية" },
  agree: { fr: "{n} hôpitaux sur 3 d'accord · journal commun : {h} entrées", ar: "{n} مستشفيات من 3 متفقة · السجل المشترك: {h} مدخلا" },
  noMajority: { fr: "Pas de majorité : les partages attendent, les soins continuent", ar: "لا أغلبية: المشاركات تنتظر والعلاج مستمر" },
  leader: { fr: "meneur", ar: "قائد" },
  follower: { fr: "suiveur", ar: "تابع" },
  queue: { fr: "{n} en file", ar: "{n} في الانتظار" },
  events: { fr: "{n} év.", ar: "{n} حدث" },
  inSync: { fr: "à jour", ar: "متزامن" },
  behind: { fr: "en retard", ar: "متأخر" },
  rebuilding: { fr: "reconstruction", ar: "إعادة بناء" },
  otherConfig: { fr: "autre fichier d'organisation", ar: "ملف تنظيم مختلف" },
  isolated: { fr: "coupé", ar: "معزول" },
  frozen: { fr: "figé", ar: "مجمد" },
  stopped: { fr: "arrêté", ar: "متوقف" },
  gateway: { fr: "Passerelle", ar: "البوابة" },
} satisfies Record<string, L>;

type Status = {
  events?: number; fingerprint?: string; recovering?: boolean; isolated?: boolean; organisation?: string; label?: { fr?: string; ar?: string } | null;
  raft?: { state?: string }; quorum?: boolean; height?: number; outbox_pending?: number;
};

const fill = (state: string, extra?: boolean) =>
  state === "up" && !extra ? "fill-lamp-ok" : state === "isolated" || state === "frozen" || extra ? "fill-lamp-warn" : "fill-lamp-stop";
const tone = (state: string, extra?: boolean) =>
  state === "up" && !extra ? "bg-lamp-ok" : state === "isolated" || state === "frozen" || extra ? "bg-lamp-warn" : "bg-lamp-stop";

/**
 * Live view of the whole simulated network: three hospitals, each with its own LAN
 * of department PCs and one gateway; the gateways share the WAN and agree by Raft.
 * A department is "à jour" when its data fingerprint matches most of its hospital's.
 */
export default function NetworkMap({ items }: { items: Service[] }) {
  const { lang } = useI18n();
  const tr = (k: keyof typeof S, v: Record<string, string | number> = {}) => S[k][lang].replace(/\{(\w+)\}/g, (_, x) => String(v[x] ?? ""));
  const hospitals = ["H-A", "H-B", "H-C"];
  const gw = (h: string) => items.find((i) => i.kind === "gateway" && i.hospital === h);
  const st = (i?: Service) => (i?.status ?? {}) as Status;

  const upGws = hospitals.filter((h) => gw(h)?.state === "up");
  const height = Math.max(0, ...hospitals.map((h) => st(gw(h)).height ?? 0));
  const majority = upGws.length >= 2 && upGws.some((h) => st(gw(h)).quorum);
  // a hospital is linked when its gateway runs and is not cut off
  const linked = (h: string) => gw(h)?.state === "up" && !st(gw(h)).isolated;
  const node: Record<string, [number, number]> = { "H-A": [60, 86], "H-B": [300, 86], "H-C": [180, 30] };

  return (
    <div className="overflow-hidden rounded-lg bg-white shadow-panel">
      {/* WAN: the three gateways */}
      <div className="border-b border-line px-5 pb-2 pt-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="eyebrow">{tr("wan")}</p>
          <p className={`text-sm ${majority ? "text-ink-soft" : "font-semibold text-alert"}`}>
            {majority ? tr("agree", { n: upGws.length, h: height }) : tr("noMajority")}
          </p>
        </div>
        {/* the three gateways and the links between them: green when up, red and dashed when cut */}
        <svg viewBox="0 0 360 118" className="mx-auto mt-1 block h-28 w-full max-w-md" role="img" aria-label={tr("wan")}>
          {[["H-A", "H-B"], ["H-B", "H-C"], ["H-A", "H-C"]].map(([a, b]) => {
            const ok = linked(a) && linked(b);
            return (
              <line key={a + b} x1={node[a][0]} y1={node[a][1]} x2={node[b][0]} y2={node[b][1]} strokeWidth={2.5}
                className={ok ? "stroke-sign" : "stroke-alert"} strokeDasharray={ok ? undefined : "7 6"} />
            );
          })}
          {hospitals.map((h) => {
            const g = gw(h);
            const [x, y] = node[h];
            return (
              <g key={h}>
                <circle cx={x} cy={y} r={10} className={fill(g?.state ?? "stopped", st(g).isolated)} stroke="white" strokeWidth={3} />
                <text x={x} y={y + (y < 50 ? -18 : 30)} textAnchor="middle" className="fill-ink text-[13px] font-semibold">
                  {hospitalName(h, lang).split(/[,،]/)[0]}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* one LAN per hospital */}
      <div className="grid divide-y divide-line md:grid-cols-3 md:divide-x md:divide-y-0 rtl:md:divide-x-reverse">
        {hospitals.map((h) => {
          const g = gw(h);
          const gs = st(g);
          const depts = items.filter((i) => i.kind === "department" && i.hospital === h);
          const fps = depts.map((d) => st(d).fingerprint).filter(Boolean) as string[];
          const common = fps.sort((a, b) => fps.filter((x) => x === b).length - fps.filter((x) => x === a).length)[0];
          // every PC of a hospital must read the same organisation file (who may do what)
          const orgs = depts.map((d) => st(d).organisation).filter(Boolean) as string[];
          const orgCommon = orgs.sort((a, b) => orgs.filter((x) => x === b).length - orgs.filter((x) => x === a).length)[0];
          return (
            <section key={h} aria-label={hospitalName(h, lang)} className="min-w-0 px-4 py-4">
              <p className="text-sm font-semibold">{hospitalName(h, lang)} <span className="font-normal text-ink-faint">· {tr("lan")}</span></p>
              {g && (
                <div className="mt-2 flex items-center gap-2 rounded-md bg-hover px-2.5 py-2 text-sm">
                  <span aria-hidden className={`size-2.5 shrink-0 rounded-full ${tone(g.state, gs.isolated)}`} />
                  <span className="min-w-0 flex-1 truncate font-medium">{tr("gateway")}</span>
                  <span className="shrink-0 text-xs text-ink-soft">
                    {g.state === "up"
                      ? [gs.raft?.state === "leader" ? tr("leader") : tr("follower"), gs.outbox_pending ? tr("queue", { n: gs.outbox_pending }) : ""].filter(Boolean).join(" · ")
                      : tr(g.state === "frozen" ? "frozen" : "stopped")}
                  </span>
                </div>
              )}
              <ul className="mt-2 grid grid-cols-2 gap-1.5">
                {depts.map((d) => {
                  const s = st(d);
                  const dept = d.name.split("/")[1];
                  const label =
                    d.state !== "up" ? tr(d.state === "isolated" ? "isolated" : d.state === "frozen" ? "frozen" : "stopped")
                      : s.recovering ? tr("rebuilding")
                      : s.organisation && s.organisation !== orgCommon ? tr("otherConfig")
                        : s.fingerprint === common ? tr("inSync") : tr("behind");
                  const warn = d.state === "up" && (s.recovering || s.fingerprint !== common || (!!s.organisation && s.organisation !== orgCommon));
                  return (
                    <li key={d.name} className="min-w-0 rounded-md border border-line px-2 py-1.5" title={s.fingerprint}>
                      <p className="flex items-center gap-1.5 text-[13px] font-medium">
                        <span aria-hidden className={`size-2 shrink-0 rounded-full ${tone(d.state, warn)}`} />
                        <span className="truncate">{s.label?.[lang] ?? deptName(dept, lang)}</span>
                      </p>
                      <p className="num mt-0.5 truncate text-[11px] text-ink-soft">
                        {label}{d.state === "up" && s.events !== undefined ? ` · ${tr("events", { n: s.events })}` : ""}
                      </p>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
