"use client";

import type { NodeStatus } from "@/api/types";
import { peerReachable, type LinkState } from "@/api/useNodeStatus";
import { fill, useI18n } from "@/i18n";
import { deptName, hospitalName } from "@/i18n/places";

const LAMP: Record<LinkState, string> = {
  checking: "bg-white/30",
  unreachable: "bg-transparent ring-2 ring-inset ring-white/70",
  connected: "bg-lamp-ok shadow-[0_0_0_5px_rgb(63_191_127/0.22)]",
  offline: "bg-lamp-warn shadow-[0_0_0_5px_rgb(224_165_38/0.25)]",
  rebuilding: "bg-lamp-stop shadow-[0_0_0_5px_rgb(240_113_103/0.25)] lamp-busy",
};

/**
 * The bilingual department sign, like the ones outside each service in an
 * Algerian hospital: always French and Arabic together, whatever the UI
 * language. Its first job is to stop people signing in on the wrong PC.
 */
export default function DepartmentSign({
  status,
  state,
  compact = false,
}: {
  status: NodeStatus | null;
  state: LinkState;
  compact?: boolean;
}) {
  const { t, lang } = useI18n();
  const align = lang === "ar" ? "text-right" : "text-left";
  const dept = status?.department;
  const someDown = state === "connected" && !!status?.peers.some((p) => !peerReachable(p));

  const headline =
    state === "connected" ? (someDown ? t.status.connectedSome : t.status.connected) : t.status[state];
  const help =
    state === "offline"
      ? t.status.offlineHelp
      : state === "rebuilding"
        ? t.status.rebuildingHelp
        : state === "unreachable"
          ? t.status.unreachableHelp
          : null;

  return (
    <aside
      className={`on-sign flex flex-col bg-sign text-white ${
        compact ? "gap-6 px-6 py-6 sm:px-10" : "gap-10 px-6 py-8 sm:px-10 lg:sticky lg:top-0 lg:h-dvh lg:overflow-y-auto lg:px-12 lg:py-12"
      }`}
    >
      {/* Who runs this PC */}
      <div className="flex items-baseline justify-between gap-4">
        <p className="text-lg font-bold">
          <span lang="fr" dir="ltr">Nabd</span>{" "}
          <span lang="ar" dir="rtl" className="font-arabic font-normal text-white/80">نبض</span>
        </p>
        {status && (
          <p className="text-base text-white/85">{hospitalName(status.hospital, lang)}</p>
        )}
      </div>

      {/* The sign itself */}
      <div className={compact ? "" : "lg:mt-auto"}>
        <p className="mb-3 text-base text-white/80">{t.pcOf}</p>
        {dept ? (
          <>
            <p
              lang="fr"
              dir="ltr"
              className={`${align} font-sans font-bold leading-[1.05] tracking-[-0.025em] ${
                compact ? "text-2xl" : "text-2xl sm:text-[2.75rem] xl:text-3xl"
              }`}
            >
              {deptName(dept, "fr")}
            </p>
            <div className={`my-4 h-px bg-white/35 ${compact ? "hidden" : ""}`} aria-hidden />
            <p
              lang="ar"
              dir="rtl"
              className={`${align} font-arabic font-semibold leading-[1.5] ${
                compact ? "mt-1 text-xl" : "text-xl sm:text-2xl xl:text-[2.75rem]"
              }`}
            >
              {deptName(dept, "ar")}
            </p>
          </>
        ) : (
          <p className="text-2xl font-bold text-white/60">…</p>
        )}
      </div>

      {/* Live state of this PC */}
      <div className={compact ? "" : "border-t border-white/25 pt-6"}>
        <div className="flex items-start gap-3" aria-live="polite">
          <span className={`lamp mt-[0.4em] inline-block size-3.5 shrink-0 rounded-full ${LAMP[state]}`} aria-hidden />
          <div>
            <p className="text-lg font-bold leading-snug">{headline}</p>
            {help && !compact && <p className="mt-1 max-w-[36ch] text-base text-white/85">{help}</p>}
            {state === "rebuilding" && !!status?.waiting_for?.length && (
              <p className="mt-1 text-base text-white/85">
                {fill(t.status.waitingFor, {
                  list: status.waiting_for.map((d) => deptName(d, lang)).join(t.listSep),
                })}
              </p>
            )}
          </div>
        </div>

        {!compact && status && status.peers.length > 0 && state !== "unreachable" && (
          <div className="mt-5">
            <p className="mb-2 text-sm text-white/75">{t.status.reachable}</p>
            <ul className="flex flex-wrap gap-x-4 gap-y-1.5">
              {status.peers.map((p) => {
                const ok = !status.isolated && peerReachable(p);
                return (
                  <li key={p.dept} className={`flex items-center gap-1.5 text-sm ${ok ? "" : "text-white/60"}`}>
                    <span
                      aria-hidden
                      className={`inline-block size-2 rounded-full ${ok ? "bg-white" : "ring-1 ring-inset ring-white/60"}`}
                    />
                    {deptName(p.dept, lang)}
                    <span className="sr-only">: {ok ? t.status.peerOk : t.status.peerDown}</span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    </aside>
  );
}
