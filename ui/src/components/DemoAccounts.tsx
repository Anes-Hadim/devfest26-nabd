"use client";

import { DEMO_USERS, ROLE_DEPARTMENT } from "@/api/roles";
import { fill, useI18n } from "@/i18n";

/** Dev-only helper for the jury: fill the form with a synthetic account. Folded away by default. */
export default function DemoAccounts({
  here,
  onPick,
}: {
  here: string | undefined;
  onPick: (username: string) => void;
}) {
  const { t } = useI18n();
  const users = [...DEMO_USERS].sort(
    (a, b) => Number(ROLE_DEPARTMENT[b.role] === here) - Number(ROLE_DEPARTMENT[a.role] === here),
  );
  return (
    <details className="group mt-6 rounded-xl border-2 border-dashed border-rule/50">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-5 py-4 text-base font-bold hover:bg-white/60 [&::-webkit-details-marker]:hidden">
        <span>
          {t.login.demoShow}
          <span className="block text-sm font-normal text-ink-soft">{t.demo.note}</span>
        </span>
        <svg aria-hidden width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" className="shrink-0 transition-transform group-open:rotate-180">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </summary>
      <ul className="grid grid-cols-1 gap-0.5 px-3 pb-3">
        {users.map((u) => {
          const isHere = ROLE_DEPARTMENT[u.role] === here;
          return (
            <li key={u.id}>
              <button
                type="button"
                onClick={() => onPick(u.id)}
                aria-label={fill(t.demo.fill, { name: u.name })}
                className="flex w-full items-baseline justify-between gap-2 rounded-md px-2 py-1.5 text-start text-sm hover:bg-white"
              >
                <span>
                  <span className="font-bold">{u.name}</span>{" "}
                  <span className="text-ink-soft">{t.roles[u.role] ?? u.role}</span>
                </span>
                {isHere && <span className="shrink-0 text-sm font-bold text-sign">{t.demo.here}</span>}
              </button>
            </li>
          );
        })}
      </ul>
    </details>
  );
}
