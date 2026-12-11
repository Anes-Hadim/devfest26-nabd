"use client";

import { api } from "@/api/client";
import { opLabel } from "@/i18n/operations";
import { peerReachable, STALE_AFTER_S, useNodeStatus } from "@/api/useNodeStatus";
import { usePoll } from "@/api/usePoll";
import AppShell from "@/components/AppShell";
import { Lamp, LoadState, PageHeader, Section } from "@/components/ui";
import { fill, useI18n } from "@/i18n";
import { useFormat } from "@/i18n/format";
import { deptName } from "@/i18n/places";

function Fact({ label, value, help, tone, small }: { label: string; value: string; help: string; tone?: "warn"; small?: boolean }) {
  return (
    <div className="px-5 py-5">
      <dt className="text-sm text-ink-soft">{label}</dt>
      <dd dir="ltr" className={`mt-1 break-all text-start font-bold tabular-nums tracking-[-0.01em] ${small ? "text-xl leading-9" : "text-2xl"} ${tone === "warn" ? "text-amber-ink" : ""}`}>{value}</dd>
      <dd className="mt-1 max-w-[34ch] text-sm text-ink-soft">{help}</dd>
    </div>
  );
}

function Content() {
  const { t, lang } = useI18n();
  const fmt = useFormat();
  const { status: s, state } = useNodeStatus(2000);
  const parked = usePoll((tok) => api.parked(tok), [], 5000);

  const someDown = state === "connected" && !!s?.peers.some((p) => !peerReachable(p));
  const headline = state === "connected" ? (someDown ? t.status.connectedSome : t.status.connected) : t.status[state];
  const help = state === "offline" ? t.status.offlineHelp : state === "rebuilding" ? t.status.rebuildingHelp : state === "unreachable" ? t.status.unreachableHelp : null;

  return (
    <>
      <PageHeader title={t.poste.title} intro={t.poste.intro} />

      {/* the state, as on the login sign but at page scale */}
      <div className="on-sign mb-10 rounded-lg bg-sign px-6 py-6 text-white">
        <p className="flex items-center gap-3 text-xl font-bold" aria-live="polite">
          <Lamp state={state} className="size-3.5" />
          {headline}
        </p>
        {help && <p className="mt-2 max-w-[60ch] text-base text-white/85">{help}</p>}
        {s?.isolated && <p className="mt-2 max-w-[60ch] text-base text-white/85">{t.poste.isolated}</p>}
        {state === "rebuilding" && !!s?.waiting_for?.length && (
          <p className="mt-2 text-base text-white/85">{fill(t.status.waitingFor, { list: s.waiting_for.map((d) => deptName(d, lang)).join(t.listSep) })}</p>
        )}
        {s?.recovered_in_s != null && <p className="mt-2 text-sm text-white/75">{fill(t.poste.rebuiltIn, { s: fmt.num(s.recovered_in_s) })}</p>}
      </div>

      {!s && state === "unreachable" && <LoadState error={new Error()} loading={false} />}

      {s && (
        <div className="flex flex-col gap-10">
          <dl className="grid divide-line rounded-lg border border-line bg-white sm:grid-cols-2 sm:divide-x lg:grid-cols-4 rtl:divide-x-reverse">
            <Fact label={t.poste.events} value={fmt.num(s.events)} help={t.poste.eventsHelp} />
            <Fact label={t.poste.fingerprint} value={s.fingerprint ?? "—"} help={t.poste.fingerprintHelp} small />
            <Fact label={t.poste.parked} value={fmt.num(s.parked ?? 0)} help={t.poste.parkedHelp} tone={s.parked ? "warn" : undefined} />
            <Fact label={t.poste.held} value={fmt.num(s.held ?? 0)} help={t.poste.heldHelp} />
          </dl>

          <Section id="peers" title={t.poste.peers} count={s.peers.length}>
            <table className="w-full text-base">
              <thead className="border-b border-line text-sm text-ink-soft">
                <tr>
                  <th scope="col" className="px-5 py-3 text-start font-normal">{t.poste.colDept}</th>
                  <th scope="col" className="px-3 py-3 text-start font-normal">{t.poste.colState}</th>
                  <th scope="col" className="px-3 py-3 text-start font-normal">{t.poste.colLast}</th>
                  <th scope="col" className="px-5 py-3 text-end font-normal">{t.poste.colCopied}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {s.peers.map((p) => {
                  const ok = !s.isolated && peerReachable(p);
                  const never = p.last_ok_s_ago == null;
                  const err = p.last_error ? t.poste.errors[p.last_error] ?? t.poste.errors.other : null;
                  return (
                    <tr key={p.dept}>
                      <th scope="row" className="px-5 py-3.5 text-start font-bold">{deptName(p.dept, lang)}</th>
                      <td className="px-3 py-3.5">
                        <span className={`inline-flex items-center gap-2 ${ok ? "" : "font-bold text-amber-ink"}`}>
                          <span aria-hidden className={`inline-block size-2.5 rounded-full ${ok ? "bg-sign" : "bg-lamp-warn"}`} />
                          {ok ? t.poste.ok : never ? t.poste.never : t.poste.down}
                        </span>
                        {!ok && err && <span className="block text-sm font-normal text-ink-soft">{err}</span>}
                      </td>
                      <td className={`px-3 py-3.5 tabular-nums ${!never && p.last_ok_s_ago! > STALE_AFTER_S ? "font-bold text-amber-ink" : "text-ink-soft"}`}>
                        {never ? "—" : fill(t.poste.ago, { t: fmt.ago(Date.now() - p.last_ok_s_ago! * 1000) })}
                      </td>
                      <td className="px-5 py-3.5 text-end tabular-nums">{p.cursor ?? 0}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Section>

          {parked.data && parked.data.items.length > 0 && (
            <Section id="parked" title={t.poste.parkedList} count={parked.data.items.length}>
              <ul className="divide-y divide-line">
                {parked.data.items.map((ev, i) => (
                  <li key={ev.event_id ?? i} className="px-5 py-3 text-base">
                    {ev.type ? opLabel(ev.type, lang) : ev.event_id}
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </div>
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
