"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { ROLE_DEPARTMENT } from "@/api/roles";
import { useNodeStatus } from "@/api/useNodeStatus";
import { useAuth } from "@/auth/AuthContext";
import DepartmentSign from "@/components/DepartmentSign";
import LanguageSwitch from "@/components/LanguageSwitch";
import { fill, useI18n } from "@/i18n";
import { deptName } from "@/i18n/places";

/** Placeholder home: proves the session works. Department screens come later. */
export default function Home() {
  const { t, lang } = useI18n();
  const { user, ready, signOut } = useAuth();
  const router = useRouter();
  const { status, state } = useNodeStatus(5000);

  useEffect(() => {
    if (ready && !user) router.replace("/login");
  }, [ready, user, router]);

  if (!user) {
    return <p className="p-10 text-lg text-ink-soft">{t.home.loading}</p>;
  }

  const firstName = user.name.replace(/\s*\(.*\)$/, "");
  const dept = ROLE_DEPARTMENT[user.role];

  return (
    <div className="min-h-dvh">
      <DepartmentSign status={status} state={state} compact />
      <main className="max-w-3xl px-6 py-12 sm:px-10">
        <div className="mb-10 flex items-center justify-between gap-4">
          <h1 className="text-2xl font-bold">{fill(t.home.hello, { name: firstName })}</h1>
          <LanguageSwitch />
        </div>

        <dl className="grid grid-cols-[max-content_1fr] gap-x-8 gap-y-3 text-lg">
          <dt className="text-ink-soft">{t.home.role}</dt>
          <dd className="font-bold">{t.roles[user.role] ?? user.role}</dd>
          {dept && dept !== "*" && dept !== "governance" && (
            <>
              <dt className="text-ink-soft">{t.home.department}</dt>
              <dd className="font-bold">{deptName(dept, lang)}</dd>
            </>
          )}
          <dt className="text-ink-soft">{t.home.id}</dt>
          <dd dir="ltr" className="text-start">{user.user_id}</dd>
        </dl>

        <p className="mt-10 text-base text-ink-soft">{t.home.placeholder}</p>

        <button
          type="button"
          onClick={() => {
            signOut();
            router.replace("/login");
          }}
          className="mt-8 h-12 rounded-md border-2 border-sign px-6 text-lg font-bold text-sign hover:bg-sign hover:text-white"
        >
          {t.home.logout}
        </button>
      </main>
    </div>
  );
}
