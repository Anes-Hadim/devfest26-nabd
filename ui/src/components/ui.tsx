"use client";

import type React from "react";
import type { ReactNode } from "react";
import Link from "next/link";
import { ApiError, Unreachable } from "@/api/client";
import type { Freshness, Order, Step } from "@/api/types";
import type { LinkState } from "@/api/useNodeStatus";
import { fill, useI18n } from "@/i18n";
import { useFormat } from "@/i18n/format";
import { orderKind, stepLabel, term } from "@/i18n/operations";
import { deptName } from "@/i18n/places";
import { IconCheck, IconChevron, IconClock, IconHistory } from "@/components/icons";
import { openAction, useNextAction } from "@/actions/open";
import { specOf } from "@/actions/specs";

const LAMP: Record<LinkState, string> = {
  checking: "bg-ink-faint/40",
  unreachable: "bg-transparent ring-2 ring-inset ring-alert",
  connected: "bg-lamp-ok shadow-[0_0_0_3px_color-mix(in_oklch,var(--color-lamp-ok)_22%,transparent)]",
  offline: "bg-lamp-warn shadow-[0_0_0_3px_color-mix(in_oklch,var(--color-lamp-warn)_28%,transparent)]",
  rebuilding: "bg-lamp-stop lamp-busy",
};

export function Lamp({ state, className = "" }: { state: LinkState; className?: string }) {
  return <span aria-hidden className={`lamp inline-block size-2.5 shrink-0 rounded-full ${LAMP[state]} ${className}`} />;
}

export function PageHeader({ title, intro, aside, eyebrow }: { title: string; intro?: string; aside?: ReactNode; eyebrow?: ReactNode }) {
  return (
    <header className="mb-7 flex flex-wrap items-end justify-between gap-x-8 gap-y-4 border-b border-line pb-5">
      <div className="min-w-0 max-w-[64ch]">
        {eyebrow && <p className="eyebrow mb-1.5">{eyebrow}</p>}
        <h1 className="text-2xl font-semibold tracking-[-0.012em]">{title}</h1>
        {intro && <p className="mt-1 text-base text-ink-soft">{intro}</p>}
      </div>
      {aside}
    </header>
  );
}

/** A titled block. `sheet` puts the content on a raised surface; lists use hairlines inside. */
export function Section({
  title,
  count,
  help,
  children,
  sheet = true,
  action,
  id,
  tone,
}: {
  title: string;
  count?: number;
  help?: string;
  children: ReactNode;
  sheet?: boolean;
  action?: ReactNode;
  id?: string;
  tone?: "alert" | "warn";
}) {
  const hid = id ? `${id}-title` : undefined;
  const pill =
    tone === "alert" && count ? "bg-alert text-white" : tone === "warn" && count ? "bg-amber-tint text-amber-ink" : "bg-line/70 text-ink-soft";
  return (
    <section aria-labelledby={hid} className="min-w-0">
      <div className="mb-2.5 flex min-h-7 items-center justify-between gap-4">
        <h2 id={hid} className="flex items-center gap-2 text-sm font-semibold text-ink">
          {title}
          {count !== undefined && (
            <span className={`num inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-xs font-semibold ${pill}`}>{count}</span>
          )}
        </h2>
        {action}
      </div>
      {help && <p className="-mt-1 mb-3 max-w-[68ch] text-sm text-ink-soft">{help}</p>}
      {/* an empty list is a quiet dashed line, not a white box with nothing in it */}
      {sheet && count !== 0 ? <div className="overflow-hidden rounded-lg bg-white shadow-panel">{children}</div> : children}
    </section>
  );
}

export function Empty({ children, icon }: { children: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex items-start gap-2.5 rounded-lg border border-dashed border-rule/60 px-4 py-3 text-sm text-ink-soft">
      {icon && <span className="mt-px text-ink-faint">{icon}</span>}
      <p className="max-w-[64ch]">{children}</p>
    </div>
  );
}

/** Loading, refused or unreachable, in plain words. */
export function LoadState({ error, loading, onRetry }: { error: unknown; loading: boolean; onRetry?: () => void }) {
  const { t } = useI18n();
  if (error) {
    const forbidden = error instanceof ApiError && error.status === 403;
    return (
      <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-alert-tint px-4 py-3 text-sm">
        <p className="text-alert">
          {forbidden ? t.common.forbidden : error instanceof Unreachable ? t.common.loadError : error instanceof ApiError ? error.detail : t.common.loadError}
        </p>
        {onRetry && !forbidden && (
          <Button variant="secondary" onClick={onRetry}>{t.common.retry}</Button>
        )}
      </div>
    );
  }
  if (loading) return <Skeleton />;
  return null;
}

export function Skeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div aria-busy className="overflow-hidden rounded-lg bg-white shadow-panel">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-4 border-b border-line px-4 py-4 last:border-0">
          <span className="h-3 w-40 animate-pulse rounded bg-line" />
          <span className="h-3 w-24 animate-pulse rounded bg-line/70" />
        </div>
      ))}
    </div>
  );
}

export function Button({
  children,
  variant = "primary",
  size = "md",
  className = "",
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "quiet" | "danger"; size?: "sm" | "md" }) {
  const v = {
    primary: "bg-sign text-white hover:bg-sign-deep shadow-[inset_0_1px_0_rgb(255_255_255/0.12)]",
    secondary: "bg-white text-ink shadow-panel hover:bg-hover",
    quiet: "text-ink-soft hover:bg-hover hover:text-ink",
    danger: "bg-alert text-white hover:brightness-95",
  }[variant];
  const sz = size === "sm" ? "h-8 px-2.5 text-sm" : "h-9 px-3.5 text-sm";
  return (
    <button
      type="button"
      {...rest}
      className={`inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md font-medium transition-[background-color,transform] duration-150 active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50 ${sz} ${v} ${className}`}
    >
      {children}
    </button>
  );
}

/** A small status label. Colour always means the same thing (see globals.css). */
export function Tag({ tone = "neutral", children, className = "" }: { tone?: "neutral" | "ok" | "warn" | "alert" | "brand"; children: ReactNode; className?: string }) {
  const c = {
    neutral: "bg-line/60 text-ink-soft",
    ok: "bg-sign-tint text-sign",
    warn: "bg-amber-tint text-amber-ink",
    alert: "bg-alert-tint text-alert",
    brand: "bg-sign text-white",
  }[tone];
  return <span className={`inline-flex h-5 items-center gap-1 whitespace-nowrap rounded px-1.5 text-xs font-semibold ${c} ${className}`}>{children}</span>;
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
    <span className={`inline-flex flex-wrap items-center gap-x-2 text-xs ${f.stale ? "font-semibold text-amber-ink" : "text-ink-soft"}`}>
      <span aria-hidden className={`inline-block size-1.5 rounded-full ${f.stale ? "bg-lamp-warn" : f.authoritative ? "bg-sign" : "bg-ink-faint"}`} />
      <span>{text}</span>
      {onHistory && (
        <button type="button" onClick={onHistory} className="inline-flex items-center gap-1 rounded px-1 font-medium text-sign hover:bg-sign-tint">
          <IconHistory size={14} />
          {t.prov.history}
        </button>
      )}
    </span>
  );
}

/** The steps of an order, in order. Done steps are filled; the next one is amber; a refusal is red. */
export function OrderTrack({ steps }: { steps: Step[] }) {
  const { lang, t } = useI18n();
  const nextIdx = steps.findIndex((s) => !s.done);
  return (
    <ol className="flex gap-1" aria-label={t.file.orders}>
      {steps.map((s, i) => {
        const refused = s.decision === "deny";
        const isNext = i === nextIdx;
        return (
          <li key={i} className="min-w-0 flex-1" title={stepLabel(s.step, lang)}>
            <span
              aria-hidden
              className={`block h-1 rounded-full ${refused ? "bg-alert" : s.done ? "bg-sign" : isNext ? "bg-lamp-warn" : "bg-line"}`}
            />
            <span className={`mt-1 block truncate text-xs ${refused ? "font-semibold text-alert" : s.done ? "text-ink-soft" : isNext ? "font-semibold text-ink" : "text-ink-faint"}`}>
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
  const refused = o.progress.some((s) => s.decision === "deny");
  const marker = o.done ? "bg-sign" : o.overdue || refused ? "bg-alert" : o.due_by ? "bg-lamp-warn" : "bg-line";
  const isPatient = o.order.ref === `Patient/${o.order.patient}`;
  const href = o.order.patient ? `/patient/?id=${encodeURIComponent(o.order.patient)}` : null;
  const action = useNextAction()(o.done ? null : o.next_step);
  return (
    <div className="arrive relative grid gap-x-8 gap-y-2.5 py-3.5 pe-4 ps-5 transition-colors hover:bg-hover/60 md:grid-cols-[minmax(0,1fr)_minmax(13rem,20rem)]">
      <span aria-hidden className={`absolute inset-y-3 start-0 w-[3px] rounded-e ${marker}`} />
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-soft">
          <span className="font-semibold uppercase tracking-[0.04em] text-ink-soft rtl:normal-case rtl:tracking-normal">{orderKind(o.order.type, lang)}</span>
          <span aria-hidden>·</span>
          <span>{who}</span>
          {ordered ? <span className="num">· {fmt.ago(ordered)}</span> : null}
        </p>
        <p className="mt-0.5 truncate text-base font-semibold leading-snug">
          {isPatient && href ? (
            <Link href={href} className="hover:text-sign hover:underline hover:underline-offset-4">{patientName ?? term(o.order.what, lang)}</Link>
          ) : (
            term(o.order.what, lang) || "—"
          )}
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          {patientName && href && !isPatient && (
            <Link href={href} className="text-sm font-medium text-ink underline decoration-line underline-offset-4 hover:decoration-sign">
              {patientName}
            </Link>
          )}
          {o.due_by && !o.done && (
            <Tag tone={o.overdue ? "alert" : "warn"}>
              <IconClock size={12} />
              {fill(o.overdue ? t.work.overdue : t.work.dueBy, { date: fmt.dateTime(o.due_by * 1000) })}
            </Tag>
          )}
          {refused && <Tag tone="alert">{stepLabel("consent signed", lang)} ✕</Tag>}
        </div>
      </div>
      <div className="self-center">
        <OrderTrack steps={o.progress} />
        <p className="mt-1.5 text-xs">
          {o.done ? (
            <span className="inline-flex items-center gap-1 font-semibold text-sign"><IconCheck size={13} /> {t.work.done}</span>
          ) : (
            o.next_step && <span className="text-ink-soft">{fill(t.work.next, { step: stepLabel(o.next_step, lang) })}</span>
          )}
        </p>
        {action && (
          <button type="button" onClick={() => openAction({ type: action, patient: o.order.patient, order: o.order.ref })}
            className="mt-2 inline-flex h-8 items-center gap-1.5 rounded-md bg-sign px-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-sign-deep">
            {specOf(action)?.label[lang]}
            <IconChevron size={14} className="rtl:-scale-x-100" />
          </button>
        )}
      </div>
    </div>
  );
}
