"use client";

import { useState, type ReactNode } from "react";
import { IconChevron } from "./icons";
import DetailDialog from "./DetailDialog";

/** One compact list entry with details available through a single button. */
export default function DetailRow({
  title,
  label,
  subtitle,
  summary,
  action,
  wide,
  children,
}: {
  title: string;
  label?: ReactNode;
  subtitle?: ReactNode;
  summary?: ReactNode;
  action?: string;
  wide?: boolean;
  children: ReactNode | ((close: () => void) => ReactNode);
}) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <li className="min-w-0">
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className="flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-start text-sm hover:bg-hover focus-visible:-outline-offset-2 sm:px-5"
      >
        <span className="min-w-0 flex-1">
          <span className="block break-words font-semibold">{label ?? title}</span>
          {subtitle && <span className="mt-0.5 block text-xs text-ink-soft">{subtitle}</span>}
        </span>
        {summary}
        {action ? (
          <span className="shrink-0 font-medium text-sign underline underline-offset-4">{action}</span>
        ) : (
          <IconChevron size={15} className="shrink-0 text-ink-faint rtl:-scale-x-100" />
        )}
      </button>
      {open && (
        <DetailDialog title={title} wide={wide} onClose={close}>
          {typeof children === "function" ? children(close) : children}
        </DetailDialog>
      )}
    </li>
  );
}
