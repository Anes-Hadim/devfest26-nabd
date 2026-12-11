"use client";

import type { NodeStatus } from "@/api/types";
import { peerReachable, type LinkState } from "@/api/useNodeStatus";
import { Lamp } from "@/components/ui";
import { fill, useI18n } from "@/i18n";
import { deptName, hospitalName } from "@/i18n/places";

/**
 * The bilingual department sign, drawn like the plaques outside each service
 * in an Algerian hospital: French and Arabic together, whatever the interface
 * language. Its first job is to stop people signing in on the wrong PC. Under
 * it, the live state of this PC and of the departments it copies from.
 */
export default function DepartmentSign({ status, state }: { status: NodeStatus | null; state: LinkState }) {
  const { t, lang } = useI18n();
  const dept = status?.department;
  const someDown = state === "connected" && !!status?.peers.some((p) => !peerReachable(p));
  const headline = state === "connected" ? (someDown ? t.status.connectedSome : t.status.connected) : t.status[state];
  const help =
    state === "offline" ? t.status.offlineHelp : state === "rebuilding" ? t.status.rebuildingHelp : state === "unreachable" ? t.status.unreachableHelp : null;

  return (
    <div className="flex flex-col gap-8">
      <div>
        <p className="eyebrow mb-3">{t.pcOf}{status ? ` · ${hospitalName(status.hospital, lang)}` : ""}</p>
        {/* the plaque */}
        <div className="relative overflow-hidden rounded-xl bg-sign px-7 py-7 text-white shadow-[0_1px_0_rgb(255_255_255/0.15)_inset,0_18px_40px_-18px_color-mix(in_oklch,var(--color-sign)_70%,transparent)]">
          <span aria-hidden className="absolute start-4 top-4 size-1.5 rounded-full bg-white/35" />
          <span aria-hidden className="absolute end-4 top-4 size-1.5 rounded-full bg-white/35" />
          <span aria-hidden className="absolute bottom-4 start-4 size-1.5 rounded-full bg-white/35" />
          <span aria-hidden className="absolute bottom-4 end-4 size-1.5 rounded-full bg-white/35" />
          {dept ? (
            <>
              <p lang="fr" dir="ltr" className="text-left font-sans text-[2rem] font-semibold leading-[1.08] tracking-[-0.02em]">
                {deptName(dept, "fr")}
              </p>
              <div className="my-4 h-px bg-white/25" aria-hidden />
              <p lang="ar" dir="rtl" className="text-right font-arabic text-[1.75rem] font-semibold leading-[1.5]">
                {deptName(dept, "ar")}
              </p>
            </>
          ) : (
            <p className="h-[8.5rem] text-2xl font-semibold text-white/50">…</p>
          )}
        </div>
      </div>

      <div aria-live="polite">
        <p className="flex items-center gap-2.5 text-sm font-semibold">
          <Lamp state={someDown ? "offline" : state} />
          {headline}
        </p>
        {help && <p className="mt-1 max-w-[40ch] text-sm text-ink-soft">{help}</p>}
        {state === "rebuilding" && !!status?.waiting_for?.length && (
          <p className="mt-1 text-sm text-ink-soft">
            {fill(t.status.waitingFor, { list: status.waiting_for.map((d) => deptName(d, lang)).join(t.listSep) })}
          </p>
        )}
        {status && status.peers.length > 0 && state !== "unreachable" && (
          <ul className="mt-4 grid grid-cols-2 gap-x-6 gap-y-1.5" aria-label={t.status.reachable}>
            {status.peers.map((p) => {
              const ok = !status.isolated && peerReachable(p);
              return (
                <li key={p.dept} className={`flex items-center gap-2 text-xs ${ok ? "text-ink-soft" : "font-semibold text-alert"}`}>
                  <span aria-hidden className={`size-1.5 rounded-full ${ok ? "bg-lamp-ok" : "bg-lamp-stop"}`} />
                  {deptName(p.dept, lang)}
                  <span className="sr-only">: {ok ? t.status.peerOk : t.status.peerDown}</span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
