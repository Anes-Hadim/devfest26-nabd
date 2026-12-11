"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { peerReachable, useNodeStatus } from "@/api/useNodeStatus";
import { useAuth } from "@/auth/AuthContext";
import ActionPanel from "@/components/ActionPanel";
import { useAllowedSpecs, type ActInit } from "@/actions/open";
import { DEMO } from "@/demo";
import {
  IconBed, IconGlobe, IconHelp, IconLog, IconLogout, IconNetwork, IconPatients, IconPlay, IconPlus, IconReport, IconShare, IconShield, IconTodo,
} from "@/components/icons";
import { Lamp } from "@/components/ui";
import { fill, useI18n } from "@/i18n";
import { deptName, hospitalName } from "@/i18n/places";

const CLINICAL = ["er_physician", "ward_physician", "surgeon", "obstetrician", "er_nurse", "ward_nurse", "midwife", "pharmacist"];
const WORKERS = [...CLINICAL, "admission_officer", "lab_technician", "lab_biologist", "or_coordinator", "radiographer", "radiologist"];
type NavKey = "worklist" | "patients" | "beds" | "shared" | "review" | "report" | "poste" | "audit" | "guide" | "demo";
const NAV: { href: string; key: NavKey; icon: typeof IconTodo; roles?: string[]; demo?: boolean }[] = [
  { href: "/home/", key: "worklist", icon: IconTodo, roles: WORKERS },
  { href: "/patients/", key: "patients", icon: IconPatients, roles: WORKERS },
  { href: "/beds/", key: "beds", icon: IconBed },
  { href: "/shared/", key: "shared", icon: IconShare, roles: ["admission_officer", ...CLINICAL] },
  { href: "/review/", key: "review", icon: IconShield, roles: ["privacy_officer"] },
  { href: "/report/", key: "report", icon: IconReport, roles: ["hospital_manager", "admission_officer"] },
  { href: "/poste/", key: "poste", icon: IconNetwork },
  { href: "/audit/", key: "audit", icon: IconLog },
  { href: "/guide/", key: "guide", icon: IconHelp },
  { href: "/demo/", key: "demo", icon: IconPlay, demo: true },
];

/**
 * Every signed-in page. A light rail on the start side: the department sign
 * (which PC this is, in French and Arabic), the one primary action, the
 * navigation, and the live state of this PC's link. When the PC is cut off
 * or rebuilding, a full-width band says so above every page.
 */
export default function AppShell({ children }: { children: ReactNode }) {
  const { t, lang, toggle } = useI18n();
  const { user, ready, signOut } = useAuth();
  const router = useRouter();
  const path = usePathname();
  const { status, state } = useNodeStatus(4000);
  const [acting, setActing] = useState<ActInit | null>(null);
  const allowed = useAllowedSpecs();

  // a worklist row or a patient file asks for a specific form
  useEffect(() => {
    const onAct = (e: Event) => setActing((e as CustomEvent<ActInit>).detail ?? {});
    window.addEventListener("nabd:act", onAct);
    return () => window.removeEventListener("nabd:act", onAct);
  }, []);

  useEffect(() => {
    if (ready && !user) router.replace("/login");
  }, [ready, user, router]);

  // "N" opens the action panel from anywhere, as on a desk PC.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (e.key.toLowerCase() === "n" && !e.metaKey && !e.ctrlKey && !e.altKey && tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "SELECT") {
        e.preventDefault();
        setActing((a) => a ?? {});
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!user) return <p className="p-10 text-base text-ink-soft">{t.home.loading}</p>;

  const peersDown = status?.peers.filter((p) => !peerReachable(p)) ?? [];
  const someDown = state === "connected" && peersDown.length > 0;
  const headline = state === "connected" ? (someDown ? t.status.connectedSome : t.status.connected) : t.status[state];
  const active = (href: string) => path === href || path === href.replace(/\/$/, "") || (href === "/patients/" && path.startsWith("/patient"));
  const logout = () => {
    signOut();
    router.replace("/login");
  };
  const person = user.name.replace(/\s*\(.*\)$/, "");
  const initials = person.replace(/^(Dr|Pr|Mme|M\.)\s+/i, "").split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();

  const band =
    state === "offline"
      ? { tone: "bg-amber-tint text-amber-ink", title: t.status.offline, help: t.status.offlineHelp }
      : state === "rebuilding"
        ? {
            tone: "bg-alert-tint text-alert",
            title: t.status.rebuilding,
            help: status?.waiting_for?.length
              ? fill(t.status.waitingFor, { list: status.waiting_for.map((d) => deptName(d, lang)).join(t.listSep) })
              : t.status.rebuildingHelp,
          }
        : state === "unreachable"
          ? { tone: "bg-alert-tint text-alert", title: t.status.unreachable, help: t.status.unreachableHelp }
          : null;

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[15.5rem_minmax(0,1fr)]">
      <a href="#main" className="sr-only z-50 rounded bg-white px-3 py-2 text-sign focus:not-sr-only focus:fixed focus:start-3 focus:top-3">
        {t.nav.skip}
      </a>

      <aside className="border-line bg-tile lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col lg:border-e">
        {/* brand + department sign */}
        <div className="flex items-start justify-between gap-3 px-4 pt-4 lg:block lg:px-5 lg:pt-5">
          <div className="min-w-0">
            <p className="flex items-center gap-2 text-sm font-semibold">
              <span aria-hidden className="grid size-6 place-items-center rounded-md bg-sign text-white">
                <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 10.5h3.5l2-5 3 9 2-6 1.2 2H18" /></svg>
              </span>
              <span lang="fr" dir="ltr">Nabd</span>
              <span lang="ar" dir="rtl" className="font-arabic font-normal text-ink-soft">نبض</span>
            </p>
            {status && (
              <div className="mt-4 hidden lg:block">
                <p className="eyebrow">{hospitalName(status.hospital, lang)}</p>
                <p lang="fr" dir="ltr" className={`mt-1 text-lg font-semibold leading-tight tracking-[-0.01em] ${lang === "ar" ? "text-right" : ""}`}>
                  {deptName(status.department, "fr")}
                </p>
                <p lang="ar" dir="rtl" className={`font-arabic text-base text-ink-soft ${lang === "ar" ? "" : "text-left"}`}>
                  {deptName(status.department, "ar")}
                </p>
              </div>
            )}
          </div>
          <div className="flex items-center gap-1 lg:hidden">
            <button type="button" onClick={toggle} lang={lang === "fr" ? "ar" : "fr"} className="h-9 rounded-md px-2.5 text-sm font-medium hover:bg-hover">
              {t.switchTo}
            </button>
            <button type="button" onClick={logout} aria-label={t.home.logout} className="grid size-9 place-items-center rounded-md text-ink-soft hover:bg-hover">
              <IconLogout />
            </button>
          </div>
        </div>

        {status && (
          <p className="px-4 pt-1 text-sm font-semibold lg:hidden">
            {deptName(status.department, lang)} <span className="font-normal text-ink-soft">· {hospitalName(status.hospital, lang)}</span>
          </p>
        )}

        {allowed.length > 0 && (
        <div className="px-4 pt-4 lg:px-3 lg:pt-5">
            <button
              type="button"
              onClick={() => setActing({})}
              className="group flex h-10 w-full items-center gap-2 rounded-md bg-sign px-3 text-sm font-medium text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.12)] transition-[background-color,transform] duration-150 hover:bg-sign-deep active:scale-[0.98]"
            >
              <IconPlus size={18} />
              <span className="flex-1 text-start">{t.ui.newAction}</span>
              <kbd className="hidden rounded border border-white/25 px-1.5 font-sans text-xs text-white/80 lg:inline">N</kbd>
            </button>
          </div>
        )}

        <nav aria-label={t.nav.main} className="overflow-x-auto px-4 py-3 lg:px-3 lg:pt-4">
          <ul className="flex gap-1 lg:flex-col lg:gap-0.5">
            {NAV.filter((n) => (!n.roles || n.roles.includes(user.role)) && (!n.demo || DEMO)).map((n) => {
              const on = active(n.href);
              const Icon = n.icon;
              return (
                <li key={n.key} className="shrink-0">
                  <Link
                    href={n.href}
                    aria-current={on ? "page" : undefined}
                    className={`flex h-9 items-center gap-2.5 rounded-md px-2.5 text-sm transition-colors ${
                      on ? "bg-white font-semibold text-sign shadow-panel" : "text-ink-soft hover:bg-hover hover:text-ink"
                    }`}
                  >
                    <Icon size={18} className={on ? "text-sign" : "text-ink-faint"} />
                    {t.nav[n.key]}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="hidden lg:mt-auto lg:block">
          {/* live link state of this PC */}
          <Link href="/poste/" className="mx-3 mb-3 block rounded-md px-2.5 py-2.5 hover:bg-hover" aria-live="polite">
            <p className="flex items-center gap-2 text-sm font-medium leading-snug">
              <Lamp state={someDown ? "offline" : state} />
              <span className="min-w-0">{headline}</span>
            </p>
            {status && status.peers.length > 0 && (
              <ul className="mt-2 flex flex-wrap gap-1" aria-label={t.status.reachable}>
                {status.peers.map((p) => {
                  const ok = !status.isolated && peerReachable(p);
                  return (
                    <li key={p.dept} title={`${deptName(p.dept, lang)} : ${ok ? t.status.peerOk : t.status.peerDown}`}
                      className={`h-1.5 w-5 rounded-full ${ok ? "bg-lamp-ok/80" : "bg-lamp-stop"}`}>
                      <span className="sr-only">{deptName(p.dept, lang)} : {ok ? t.status.peerOk : t.status.peerDown}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </Link>

          <div className="flex items-center gap-2.5 border-t border-line px-4 py-3">
            <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-sign-tint text-xs font-semibold text-sign">{initials}</span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold leading-tight">{person}</p>
              <p className="truncate text-xs text-ink-soft">{t.roles[user.role] ?? user.role}</p>
            </div>
            <button type="button" onClick={toggle} lang={lang === "fr" ? "ar" : "fr"} aria-label={t.switchLabel} title={t.switchLabel}
              className="grid size-8 place-items-center rounded-md text-ink-soft hover:bg-hover hover:text-ink">
              <IconGlobe size={18} />
            </button>
            <button type="button" onClick={logout} aria-label={t.home.logout} title={t.home.logout}
              className="grid size-8 place-items-center rounded-md text-ink-soft hover:bg-hover hover:text-ink">
              <IconLogout size={18} className="rtl:-scale-x-100" />
            </button>
          </div>
        </div>
      </aside>

      <div className="min-w-0">
        {band && (
          <div role="status" className={`sticky top-0 z-20 flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-5 py-2.5 text-sm sm:px-8 lg:px-10 ${band.tone}`}>
            <Lamp state={state} className="self-center" />
            <span className="font-semibold">{band.title}</span>
            <span className="opacity-90">{band.help}</span>
          </div>
        )}
        <main id="main" className="px-5 py-6 sm:px-8 lg:px-10 lg:py-8">
          <div className="mx-auto max-w-[80rem]">{children}</div>
        </main>
      </div>

      {acting && allowed.length > 0 && <ActionPanel key={JSON.stringify(acting)} init={acting} onClose={() => setActing(null)} />}
    </div>
  );
}
