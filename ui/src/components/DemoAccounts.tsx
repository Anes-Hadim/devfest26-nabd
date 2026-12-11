"use client";

import { DEMO_USERS, ROLE_DEPARTMENT } from "@/api/roles";
import { fill, useI18n } from "@/i18n";

/** Dev-only helper for the jury: fill the form with a synthetic account. */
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
    <section aria-labelledby="demo-title" className="mt-12 rounded-md border-2 border-dashed border-rule/60 p-4">
      <h2 id="demo-title" className="text-base font-bold">{t.demo.title}</h2>
      <p className="mb-3 text-sm text-ink-soft">{t.demo.note}</p>
      <ul className="grid grid-cols-1 gap-0.5">
        {users.map((u) => {
          const isHere = ROLE_DEPARTMENT[u.role] === here;
          return (
            <li key={u.id}>
              <button
                type="button"
                onClick={() => onPick(u.id)}
                aria-label={fill(t.demo.fill, { name: u.name })}
                className="flex w-full items-baseline justify-between gap-2 rounded px-2 py-1.5 text-start text-sm hover:bg-white"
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
    </section>
  );
}
