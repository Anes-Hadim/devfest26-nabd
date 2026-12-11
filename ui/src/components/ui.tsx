"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { ApiError, Unreachable } from "@/api/client";
import type { Freshness, Order, Step } from "@/api/types";
import type { LinkState } from "@/api/useNodeStatus";
import { fill, useI18n } from "@/i18n";
import { useFormat } from "@/i18n/format";
import { orderKind, stepLabel } from "@/i18n/operations";
import { deptName } from "@/i18n/places";

const LAMP: Record<LinkState, string> = {
  checking: "bg-white/30",
  unreachable: "bg-transparent ring-2 ring-inset ring-white/70",
  connected: "bg-lamp-ok shadow-[0_0_0_4px_rgb(63_191_127/0.22)]",
  offline: "bg-lamp-warn shadow-[0_0_0_4px_rgb(224_165_38/0.25)]",
  rebuilding: "bg-lamp-stop shadow-[0_0_0_4px_rgb(240_113_103/0.25)] lamp-busy",
};

export function Lamp({ state, className = "" }: { state: LinkState; className?: string }) {
  return <span aria-hidden className={`lamp inline-block size-3 shrink-0 rounded-full ${LAMP[state]} ${className}`} />;
}

export function PageHeader({ title, intro, aside }: { title: string; intro?: string; aside?: ReactNode }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
      <div className="max-w-[62ch]">
        <h1 className="text-2xl font-bold leading-tight tracking-[-0.015em]">{title}</h1>
        {intro && <p className="mt-2 text-lg text-ink-soft">{intro}</p>}
      </div>
      {aside}
    </div>
  );
}

/** A titled block. `sheet` puts the content on white paper; lists use row rules inside. */
export function Section({
  title,
  count,
  help,
  children,
  sheet = true,
  action,
  id,
}: {
  title: string;
  count?: number;
  help?: string;
  children: ReactNode;
  sheet?: boolean;
  action?: ReactNode;
  id?: string;
}) {
  const hid = id ? `${id}-title` : undefined;
  return (
    <section aria-labelledby={hid} className="min-w-0">
      <div className="mb-3 flex items-baseline justify-between gap-4">
        <h2 id={hid} className="text-lg font-bold">
          {title}
          {count !== undefined && <span className="ms-2 font-normal text-ink-soft tabular-nums">{count}</span>}
        </h2>
        {action}
      </div>
      {help && <p className="-mt-2 mb-3 max-w-[68ch] text-base text-ink-soft">{help}</p>}
      {sheet ? <div className="rounded-lg border border-line bg-white">{children}</div> : children}
    </section>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="px-5 py-6 text-base text-ink-soft">{children}</p>;
}

/** Loading, refused or unreachable, in plain words. */
export function LoadState({ error, loading, onRetry }: { error: unknown; loading: boolean; onRetry?: () => void }) {
  const { t } = useI18n();
  if (error) {
    const forbidden = error instanceof ApiError && error.status === 403;
    return (
      <div role="alert" className="rounded-lg border-s-4 border-alert bg-white px-5 py-4 text-base">
        <p className="text-alert">
          {forbidden ? t.common.forbidden : error instanceof Unreachable ? t.common.loadError : error instanceof ApiError ? error.detail : t.common.loadError}
        </p>
        {onRetry && !forbidden && (
          <button type="button" onClick={onRetry} className="mt-3 h-10 rounded-md border-2 border-sign px-4 font-bold text-sign hover:bg-sign hover:text-white">
            {t.common.retry}
          </button>
        )}
      </div>
    );
  }
  if (loading) return <p className="py-6 text-base text-ink-soft">{t.common.loading}</p>;
  return null;
}

/**
 * Who owns this item and how fresh this PC's copy is. The system's core
 * promise made visible: nothing pretends to be live when it is not.
 */
export function Provenance({ f, onHistory }: { f: Freshness; onHistory?: () => void }) {
  const { t, lang } = useI18n();
  const fmt = useFormat();
  const dept = deptName(f.owner, lang);
  const age = f.last_heard_from_owner_s;
  const text = f.authoritative
    ? t.prov.here
    : age == null
      ? fill(t.prov.never, { dept })
      : fill(f.stale ? t.prov.stale : t.prov.copy, { dept, t: f.stale ? fmt.duration(age) : fmt.ago(Date.now() - age * 1000) });
  return (
    <span className={`inline-flex flex-wrap items-center gap-x-2 text-sm ${f.stale ? "font-bold text-amber-ink" : "text-ink-soft"}`}>
      {f.stale && <span aria-hidden className="inline-block size-2 rounded-full bg-lamp-warn" />}
      <span>{text}</span>
      {onHistory && (
        <button type="button" onClick={onHistory} className="rounded px-1 font-bold text-sign underline decoration-sign/30 underline-offset-2 hover:decoration-sign">
          {t.prov.history}
        </button>
      )}
    </span>
  );
}

/** The steps of an order, in order. Done steps are filled; the next one is outlined. */
export function OrderTrack({ steps }: { steps: Step[] }) {
  const { lang, t } = useI18n();
  const nextIdx = steps.findIndex((s) => !s.done);
  return (
    <ol className="flex gap-1.5" aria-label={t.file.orders}>
      {steps.map((s, i) => {
        const refused = s.decision === "deny";
        const isNext = i === nextIdx;
        return (
          <li key={i} className="min-w-0 flex-1">
            <span
              aria-hidden
              className={`block h-1.5 rounded-full ${
                refused ? "bg-alert" : s.done ? "bg-sign" : isNext ? "bg-lamp-warn" : "bg-line"
              }`}
            />
            <span className={`mt-1.5 block truncate text-sm ${s.done ? "text-ink" : isNext ? "font-bold text-ink" : "text-ink-soft"}`}>
              <span className="sr-only">{s.done ? "✓ " : isNext ? "→ " : ""}</span>
              {stepLabel(s.step, lang)}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** One order as a row: what, for whom, who asked, who does it, progress, deadline. */
export function OrderRow({
  o,
  patientName,
  perspective,
}: {
  o: Order;
  patientName?: string;
  /** "performer": the row sits in "to do"; "requester": in "orders sent" */
  perspective: "performer" | "requester" | "patient";
}) {
  const { t, lang } = useI18n();
  const fmt = useFormat();
  const ordered = o.order.ordered_at ? Number(o.order.ordered_at.split(".")[0]) : null;
  const who =
    perspective === "performer"
      ? fill(t.work.orderedBy, { dept: deptName(o.order.ordered_by, lang) })
      : fill(t.work.performedBy, { dept: deptName(o.performed_by, lang) });
  return (
    <div className="grid gap-x-8 gap-y-3 px-5 py-4 md:grid-cols-[minmax(0,1fr)_minmax(12rem,19rem)]">
      <div className="min-w-0">
        <p className="text-sm text-ink-soft">{orderKind(o.order.type, lang)}</p>
        {o.order.ref === `Patient/${o.order.patient}` ? (
          <Link href={`/patient/?id=${encodeURIComponent(o.order.patient!)}`} className="text-lg font-bold leading-snug underline decoration-line underline-offset-4 hover:decoration-sign">
            {patientName ?? o.order.what}
          </Link>
        ) : (
          <p className="text-lg font-bold leading-snug">{o.order.what ?? "—"}</p>
        )}
        <p className="mt-0.5 flex flex-wrap gap-x-3 text-base text-ink-soft">
          {patientName && o.order.patient && o.order.ref !== `Patient/${o.order.patient}` && (
            <Link href={`/patient/?id=${encodeURIComponent(o.order.patient)}`} className="font-bold text-ink underline decoration-line underline-offset-4 hover:decoration-sign">
              {patientName}
            </Link>
          )}
          <span>
            {who}
            {ordered ? `${t.listSep}${fmt.ago(ordered)}` : ""}
          </span>
        </p>
        {o.due_by && !o.done && (
          <p className={`mt-2 inline-block rounded px-2 py-0.5 text-sm font-bold ${o.overdue ? "bg-alert text-white" : "bg-[#fbf1dc] text-amber-ink"}`}>
            {fill(o.overdue ? t.work.overdue : t.work.dueBy, { date: fmt.dateTime(o.due_by * 1000) })}
          </p>
        )}
      </div>
      <div className="self-center">
        <OrderTrack steps={o.progress} />
        <p className="mt-2 text-sm">
          {o.done ? (
            <span className="font-bold text-sign">✓ {t.work.done}</span>
          ) : (
            o.next_step && <span className="text-ink-soft">{fill(t.work.next, { step: stepLabel(o.next_step, lang) })}</span>
          )}
        </p>
      </div>
    </div>
  );
}
