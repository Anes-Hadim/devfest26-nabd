"use client";

import { Children, isValidElement, useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from "react";
import { useI18n } from "@/i18n";

interface TabProps {
  id: string;
  label: string;
  count?: number;
  tone?: "alert" | "warn";
  sheet?: boolean;
  children: ReactNode;
}

export function Tab({ children, sheet }: TabProps) {
  return sheet ? <div className="overflow-hidden rounded-lg bg-white shadow-panel">{children}</div> : children;
}

/** Keep panels mounted so switching views never discards a draft or a pending action. */
export function Tabs({
  label,
  children,
  value,
  onChange,
  initial,
}: {
  label: string;
  children: ReactNode;
  value?: string;
  onChange?: (id: string) => void;
  initial?: string;
}) {
  const { lang } = useI18n();
  const prefix = useId();
  const strip = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState(initial);
  // During Fast Refresh, existing elements can still refer to the previous Tab function.
  const tabs = Children.toArray(children).filter((child): child is ReactElement<TabProps> =>
    isValidElement<TabProps>(child) && typeof child.props.id === "string" && typeof child.props.label === "string"
  );
  const active = tabs.find((tab) => tab.props.id === (value ?? selected)) ?? tabs[0];
  const lastId = useRef(active?.props.id);
  const activeId = active?.props.id;
  useEffect(() => {
    // A shortcut inside a panel (such as the bed overview) can switch tabs too.
    if (lastId.current !== activeId) {
      lastId.current = activeId;
      const button = strip.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]');
      button?.focus({ preventScroll: true });
      button?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }, [activeId]);
  if (!active) return null;
  function select(index: number) {
    const id = tabs[index].props.id;
    setSelected(id);
    onChange?.(id);
  }

  return (
    <div className="min-w-0">
      {tabs.length > 1 ? (
        <div ref={strip} role="tablist" aria-label={label} className="mb-5 flex gap-x-5 overflow-x-auto border-b border-line [scrollbar-width:thin] sm:gap-x-7">
          {tabs.map((tab, index) => {
            const { id, label, count, tone } = tab.props;
            const current = active === tab;
            const badge =
              count && tone === "alert"
                ? "bg-alert-tint text-alert"
                : count && tone === "warn"
                  ? "bg-amber-tint text-amber-ink"
                  : current
                    ? "bg-sign-tint text-sign"
                    : "bg-line/60 text-ink-soft";
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={current}
                tabIndex={current ? 0 : -1}
                id={prefix + "-tab-" + id}
                aria-controls={prefix + "-panel-" + id}
                onClick={() => select(index)}
                onKeyDown={(e) => {
                  const step = lang === "ar" ? -1 : 1;
                  const target = { ArrowRight: index + step, ArrowLeft: index - step, Home: 0, End: tabs.length - 1 };
                  if (!Object.hasOwn(target, e.key)) return;
                  e.preventDefault();
                  select((target[e.key as keyof typeof target] + tabs.length) % tabs.length);
                }}
                className={`inline-flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-0.5 text-sm font-medium focus-visible:-outline-offset-2 ${current ? "border-sign font-semibold text-sign" : "border-transparent text-ink-soft hover:border-rule hover:text-ink"}`}
              >
                {label}
                {count !== undefined && <span className={`num min-w-5 rounded-full px-1.5 text-xs font-semibold leading-5 ${badge}`}>{count}</span>}
              </button>
            );
          })}
        </div>
      ) : (
        <h2 id={prefix + "-tab-" + active.props.id} className={active.props.label === label ? "sr-only" : "mb-3 text-sm font-semibold"}>
          {active.props.label}
        </h2>
      )}
      {tabs.map((tab) => (
        <div
          key={tab.props.id}
          role={tabs.length > 1 ? "tabpanel" : "region"}
          id={prefix + "-panel-" + tab.props.id}
          aria-labelledby={prefix + "-tab-" + tab.props.id}
          hidden={tab !== active}
          tabIndex={0}
          className="min-w-0 rounded-lg"
        >
          {tab}
        </div>
      ))}
    </div>
  );
}
