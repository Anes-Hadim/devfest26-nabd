"use client";

import { useEffect, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { peerReachable, useNodeStatus } from "@/api/useNodeStatus";
import { useAuth } from "@/auth/AuthContext";
import LanguageSwitch from "@/components/LanguageSwitch";
import { useI18n } from "@/i18n";
import { deptName, hospitalName } from "@/i18n/places";
import { Lamp } from "@/components/ui";

const NAV = [
  { href: "/home/", key: "worklist" },
  { href: "/patients/", key: "patients" },
  { href: "/beds/", key: "beds" },
  { href: "/poste/", key: "poste" },
  { href: "/audit/", key: "audit" },
] as const;

/**
 * Every signed-in page: the green rail keeps the department sign in view
 * (which PC this is, and whether it is connected), with the navigation and
 * the signed-in person. Pages without a session go back to the login page.
 */
export default function AppShell({ children }: { children: ReactNode }) {
  const { t, lang } = useI18n();
  const { user, ready, signOut } = useAuth();
  const router = useRouter();
  const path = usePathname();
  const { status, state } = useNodeStatus(4000);

  useEffect(() => {
    if (ready && !user) router.replace("/login");
  }, [ready, user, router]);

  if (!user) return <p className="p-10 text-lg text-ink-soft">{t.home.loading}</p>;

  const someDown = state === "connected" && !!status?.peers.some((p) => !peerReachable(p));
  const headline = state === "connected" ? (someDown ? t.status.connectedSome : t.status.connected) : t.status[state];
  const active = (href: string) => path === href || path === href.replace(/\/$/, "") || (href === "/patients/" && path.startsWith("/patient"));
  const logout = () => {
    signOut();
    router.replace("/login");
  };

  const nav = (
    <ul className="flex gap-1 lg:flex-col">
      {NAV.map((n) => {
        const on = active(n.href);
        return (
          <li key={n.key} className="shrink-0">
            <Link
              href={n.href}
              aria-current={on ? "page" : undefined}
              className={`flex h-11 items-center rounded-md px-3 text-base lg:px-4 ${
                on ? "bg-white font-bold text-sign" : "text-white/90 hover:bg-white/10 hover:text-white"
              }`}
            >
              {t.nav[n.key]}
            </Link>
          </li>
        );
      })}
    </ul>
  );

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[17rem_minmax(0,1fr)]">
      <a href="#main" className="sr-only z-50 rounded bg-white px-3 py-2 text-sign focus:not-sr-only focus:fixed focus:start-3 focus:top-3">
        {t.nav.skip}
      </a>

      <header className="on-sign bg-sign text-white lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col lg:overflow-y-auto">
        <div className="flex items-start justify-between gap-4 px-5 pt-5 lg:block lg:px-6 lg:pt-7">
          <div>
            <p className="text-base font-bold">
              <span lang="fr" dir="ltr">Nabd</span>{" "}
              <span lang="ar" dir="rtl" className="font-arabic font-normal text-white/80">نبض</span>
            </p>
            {status && <p className="text-sm text-white/75">{hospitalName(status.hospital, lang)}</p>}
          </div>
          <div className="flex items-center gap-2 lg:hidden">
            <LanguageSwitch onSign />
            <button type="button" onClick={logout} className="h-10 rounded-md px-3 text-base font-bold text-white hover:bg-white/10">
              {t.home.logout}
            </button>
          </div>
        </div>

        {/* the department sign, small */}
        <div className="px-5 pt-4 lg:px-6 lg:pt-8">
          {status && (
            <>
              <p lang="fr" dir="ltr" className={`${lang === "ar" ? "text-right" : "text-left"} text-xl font-bold leading-tight tracking-[-0.01em]`}>
                {deptName(status.department, "fr")}
              </p>
              <p lang="ar" dir="rtl" className={`${lang === "ar" ? "text-right" : "text-left"} font-arabic text-lg leading-relaxed text-white/90`}>
                {deptName(status.department, "ar")}
              </p>
            </>
          )}
          <p className="mt-3 flex items-start gap-2.5 text-sm font-bold leading-snug" aria-live="polite">
            <Lamp state={state} className="mt-[0.3em]" />
            <span>{headline}</span>
          </p>
        </div>

        <nav aria-label={t.nav.main} className="overflow-x-auto px-3 py-4 lg:mt-6 lg:px-3 lg:py-0">
          {nav}
        </nav>

        <div className="hidden border-t border-white/20 px-6 py-5 lg:mt-auto lg:block">
          <p className="text-base font-bold leading-tight">{user.name.replace(/\s*\(.*\)$/, "")}</p>
          <p className="text-sm text-white/75">{t.roles[user.role] ?? user.role}</p>
          <div className="mt-4 flex flex-col gap-2">
            <LanguageSwitch onSign className="w-full" />
            <button type="button" onClick={logout} className="h-10 w-full rounded-md bg-white px-3 text-base font-bold text-sign hover:bg-white/90">
              {t.home.logout}
            </button>
          </div>
        </div>
      </header>

      <main id="main" className="min-w-0 px-5 py-8 sm:px-8 lg:px-12 lg:py-10">
        <div className="mx-auto max-w-[76rem]">{children}</div>
      </main>
    </div>
  );
}
