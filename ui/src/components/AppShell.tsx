"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { shared } from "@/api/client";
import { usePoll } from "@/api/usePoll";
import { peerReachable, useNodeStatus } from "@/api/useNodeStatus";
import { useAuth } from "@/auth/AuthContext";
import ActionPanel from "@/components/ActionPanel";
import { useAllowedSpecs, type ActInit } from "@/actions/open";
import { readable, useCatalog } from "@/api/useCatalog";
import { DEMO } from "@/demo";
import {
  IconBed, IconBuildings, IconGlobe, IconHelp, IconLog, IconLogout, IconMerge, IconNetwork, IconPatients, IconPlay, IconPlus, IconRadar, IconReport,
  IconSearch, IconShare, IconShield, IconTablet, IconTodo,
} from "@/components/icons";
import { Lamp } from "@/components/ui";
import { fill, useI18n } from "@/i18n";
import { canUseTechnicalTools } from "@/api/roles";
import { deptName, hospitalName } from "@/i18n/places";

const CLINICAL = ["er_physician", "ward_physician", "surgeon", "obstetrician", "er_nurse", "ward_nurse", "midwife", "pharmacist"];
const WORKERS = [...CLINICAL, "admission_officer", "lab_technician", "lab_biologist", "or_coordinator", "radiographer", "radiologist"];
const BEDSIDE = ["er_nurse", "ward_nurse", "midwife", "er_physician", "ward_physician", "obstetrician"];
type NavKey = "worklist" | "patients" | "bedside" | "beds" | "shared" | "lookup" | "conflicts" | "review" | "report" | "poste" | "mission" | "members" | "audit" | "guide" | "demo";
type GroupKey = "groupService" | "groupNetwork" | "groupManage" | "groupPc";
interface NavItem { href: string; key: NavKey; icon: typeof IconTodo; roles?: string[]; reads?: string; demo?: boolean; technical?: boolean }

/*
 * The rail is grouped by where the work happens: in this department, with the
 * other hospitals, at the direction, and on this PC. A group with nothing the
 * role may open is not shown. Help and the demo controls sit by the footer.
 */
const GROUPS: { key: GroupKey; items: NavItem[] }[] = [
  {
    key: "groupService",
    items: [
      { href: "/home/", key: "worklist", icon: IconTodo, roles: WORKERS },
      { href: "/patients/", key: "patients", icon: IconPatients, roles: WORKERS },
      { href: "/bedside/", key: "bedside", icon: IconTablet, roles: BEDSIDE },
      { href: "/beds/", key: "beds", icon: IconBed, reads: "nabd:Pool" },
    ],
  },
  {
    key: "groupNetwork",
    items: [
      { href: "/shared/", key: "shared", icon: IconShare, roles: ["admission_officer", ...CLINICAL] },
      { href: "/lookup/", key: "lookup", icon: IconSearch, roles: ["admission_officer", ...CLINICAL] },
      { href: "/conflicts/", key: "conflicts", icon: IconMerge, roles: ["admission_officer", "hospital_manager", "er_physician", "ward_physician", "surgeon"] },
      { href: "/review/", key: "review", icon: IconShield, roles: ["privacy_officer"] },
    ],
  },
  {
    key: "groupManage",
    items: [
      { href: "/report/", key: "report", icon: IconReport, roles: ["hospital_manager", "admission_officer"] },
      { href: "/mission/", key: "mission", icon: IconRadar, technical: true },
      { href: "/members/", key: "members", icon: IconBuildings, technical: true },
    ],
  },
  {
    key: "groupPc",
    items: [
      { href: "/poste/", key: "poste", icon: IconNetwork },
      { href: "/audit/", key: "audit", icon: IconLog, technical: true },
    ],
  },
];
const EXTRA: NavItem[] = [
  { href: "/guide/", key: "guide", icon: IconHelp },
  { href: "/demo/", key: "demo", icon: IconPlay, demo: true, technical: true },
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
  const [menuOpen, setMenuOpen] = useState(false);
  const catalog = useCatalog();
  const scopes = readable(catalog, user?.role);
  // a page whose data this role may not read is not offered (the node would refuse it, and audit the refusal)
  const may = (n: NavItem) => !!user && (!n.roles || n.roles.includes(user.role)) && (!n.reads || scopes.has(n.reads))
    && (!n.technical || canUseTechnicalTools(user.role)) && (!n.demo || DEMO);
  const groups = GROUPS.map((g) => ({ ...g, items: g.items.filter(may) })).filter((g) => g.items.length > 0);
  const extra = EXTRA.filter(may);
  const sees = (k: NavKey) => groups.some((g) => g.items.some((n) => n.key === k));

  // what waits for a decision, next to the page where it is taken (gateway reads, not patient data)
  const seesConflicts = sees("conflicts");
  const seesReview = sees("review");
  const disputes = usePoll(seesConflicts ? (tok) => shared.disputes(tok) : null, [seesConflicts], 20000);
  const reviews = usePoll(seesReview ? (tok) => shared.breakGlass(tok, "pending") : null, [seesReview], 20000);
  const counts: Partial<Record<NavKey, { n: number; tone: "warn" | "alert" }>> = {
    conflicts: { n: disputes.data?.items.length ?? 0, tone: "warn" },
    review: { n: reviews.data?.items.length ?? 0, tone: "alert" },
  };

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
        {/* tablet: brand, language and logout on one line */}
        <div className="flex items-start justify-between gap-3 px-4 pt-4 lg:hidden">
          <p className="flex items-center gap-2 text-sm font-semibold">
            <Logo />
            <span lang="fr" dir="ltr">Nabd</span>
            <span lang="ar" dir="rtl" className="font-arabic font-normal text-ink-soft">نبض</span>
          </p>
          <div className="flex items-center gap-1">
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

        {/* desktop: the department sign, compact: which PC this is, in both languages */}
        <div className="hidden shrink-0 items-center gap-2.5 px-4 pt-4 lg:flex" title="Nabd · نبض">
          <Logo big />
          <span className="sr-only">Nabd</span>
          {status && (
            <div className="min-w-0" title={`${deptName(status.department, lang)} · ${hospitalName(status.hospital, lang)}`}>
              <p lang="fr" dir="ltr" className={`truncate text-[0.9375rem] font-semibold leading-tight tracking-[-0.01em] ${lang === "ar" ? "text-right" : ""}`}>
                {deptName(status.department, "fr")}
              </p>
              <p className="truncate text-xs leading-snug text-ink-soft">
                <span lang="ar" dir="rtl" className="font-arabic">{deptName(status.department, "ar")}</span>
                <span aria-hidden> · </span>
                {hospitalName(status.hospital, lang)}
              </p>
            </div>
          )}
        </div>

        <div className={`flex shrink-0 items-center gap-2 px-4 pt-3 lg:px-3 ${allowed.length ? "" : "lg:hidden"}`}>
          <button type="button" aria-expanded={menuOpen} aria-controls="main-nav" onClick={() => setMenuOpen(!menuOpen)}
            className="inline-flex h-11 items-center gap-2 rounded-md bg-white px-3 text-sm font-medium shadow-panel lg:hidden">
            <svg aria-hidden width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
              <path d={menuOpen ? "M4 4l12 12M4 16L16 4" : "M2 4h16M2 10h16M2 16h16"} />
            </svg>
            {lang === "fr" ? "Menu" : "القائمة"}
          </button>
          {allowed.length > 0 && (
            <button
              type="button"
              onClick={() => setActing({})}
              className="group flex h-11 min-w-0 flex-1 items-center gap-2 rounded-md bg-sign px-3 text-sm font-medium text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.12)] transition-[background-color,transform] duration-150 hover:bg-sign-deep active:scale-[0.98] lg:h-9"
            >
              <IconPlus size={18} />
              <span className="flex-1 text-start">{t.ui.newAction}</span>
              <kbd className="hidden rounded border border-white/25 px-1.5 font-sans text-xs text-white/80 lg:inline">N</kbd>
            </button>
          )}
        </div>

        <nav id="main-nav" aria-label={t.nav.main} className={`${menuOpen ? "block" : "hidden"} min-h-0 overflow-y-auto px-4 py-3 lg:block lg:flex-1 lg:px-3 lg:py-2.5`}>
          <div className="grid gap-3 sm:grid-cols-2 lg:block lg:space-y-2.5 [@media(max-height:710px)]:lg:space-y-1.5">
            {groups.map((g) => (
              <div key={g.key} role="group" aria-labelledby={`nav-${g.key}`}>
                <p id={`nav-${g.key}`} className="mb-0.5 px-2.5 text-xs font-medium leading-5 text-ink-faint [@media(max-height:710px)]:lg:sr-only">{t.nav[g.key]}</p>
                <ul>
                  {g.items.map((n) => (
                    <li key={n.key}>
                      <NavLink n={n} on={active(n.href)} label={t.nav[n.key]} count={counts[n.key]} />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            <ul className="mt-1 flex gap-2 border-t border-line pt-2 sm:col-span-2 lg:hidden">
              {extra.map((n) => (
                <li key={n.key}>
                  <NavLink n={n} on={active(n.href)} label={t.nav[n.key]} />
                </li>
              ))}
            </ul>
          </div>
        </nav>

        <div className="hidden shrink-0 border-t border-line lg:block">
          <div className="flex items-center gap-1 px-3 pt-1">
            {extra.map((n) => {
              const Icon = n.icon;
              const on = active(n.href);
              return (
                <Link key={n.key} href={n.href} aria-label={t.nav[n.key]} title={t.nav[n.key]} aria-current={on ? "page" : undefined}
                  className={`flex h-9 flex-1 items-center justify-center gap-2 rounded-md text-sm font-medium ${on ? "bg-white text-sign shadow-panel" : "text-ink-soft hover:bg-hover hover:text-ink"}`}>
                  <Icon size={16} /> {n.key === "demo" ? (lang === "fr" ? "Démo" : "العرض") : t.nav[n.key]}
                </Link>
              );
            })}
          </div>
          {/* live link state of this PC, on one line; the full sentence is the tooltip and the PC page */}
          <Link href="/poste/" title={headline} aria-live="polite"
            className="flex h-9 items-center gap-2 px-5 text-xs font-medium hover:bg-hover">
            <Lamp state={someDown ? "offline" : state} />
            <span className="min-w-0 flex-1 truncate">{t.nav[SHORT[someDown ? "connectedSome" : state]]}</span>
            {status && status.peers.length > 0 && (
              <span className="flex shrink-0 gap-0.5" aria-label={t.status.reachable} role="img">
                {status.peers.map((p) => {
                  const ok = !status.isolated && peerReachable(p);
                  return (
                    <span key={p.dept} title={`${deptName(p.dept, lang)} : ${ok ? t.status.peerOk : t.status.peerDown}`}
                      className={`h-3 w-1 rounded-full ${ok ? "bg-lamp-ok/80" : "bg-lamp-stop"}`} />
                  );
                })}
              </span>
            )}
          </Link>

          <div className="flex items-center gap-2 border-t border-line px-3 py-2">
            <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-full bg-sign-tint text-xs font-semibold text-sign">{initials}</span>
            <div className="min-w-0 flex-1" title={`${person} · ${t.roles[user.role] ?? user.role}`}>
              <p className="truncate text-sm font-semibold leading-tight">{person}</p>
              <p className="truncate text-xs leading-tight text-ink-soft">{t.roles[user.role] ?? user.role}</p>
            </div>
            <button type="button" onClick={toggle} lang={lang === "fr" ? "ar" : "fr"} aria-label={t.switchLabel} title={t.switchLabel}
              className="grid size-8 shrink-0 place-items-center rounded-md text-ink-soft hover:bg-hover hover:text-ink">
              <IconGlobe size={17} />
            </button>
            <button type="button" onClick={logout} aria-label={t.home.logout} title={t.home.logout}
              className="grid size-8 shrink-0 place-items-center rounded-md text-ink-soft hover:bg-hover hover:text-ink">
              <IconLogout size={17} className="rtl:-scale-x-100" />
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

const SHORT = {
  checking: "stChecking", connected: "stConnected", connectedSome: "stSome", offline: "stOffline", rebuilding: "stRebuilding", unreachable: "stUnreachable",
} as const;

function Logo({ big }: { big?: boolean }) {
  return (
    <span aria-hidden className={`grid shrink-0 place-items-center rounded-md bg-sign text-white ${big ? "size-8" : "size-6"}`}>
      <svg width={big ? 17 : 14} height={big ? 17 : 14} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 10.5h3.5l2-5 3 9 2-6 1.2 2H18" /></svg>
    </span>
  );
}

/** One rail entry. The current page is a raised tile with the brand edge; a count says something waits there. */
function NavLink({ n, on, label, count }: { n: NavItem; on: boolean; label: string; count?: { n: number; tone: "warn" | "alert" } }) {
  const Icon = n.icon;
  return (
    <Link
      href={n.href}
      aria-current={on ? "page" : undefined}
      className={`relative flex h-11 items-center gap-2.5 rounded-md px-2.5 text-sm transition-colors lg:h-[1.875rem] [@media(max-height:680px)]:lg:h-7 ${
        on ? "bg-white font-semibold text-sign shadow-panel" : "text-ink-soft hover:bg-hover hover:text-ink"
      }`}
    >
      {on && <span aria-hidden className="absolute inset-y-2 start-0 hidden w-[3px] rounded-e bg-sign lg:block" />}
      <Icon size={18} className={on ? "text-sign" : "text-ink-faint"} />
      <span className="min-w-0 flex-1 truncate whitespace-nowrap">{label}</span>
      {count && count.n > 0 && (
        <span className={`num inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-xs font-semibold ${count.tone === "alert" ? "bg-alert text-white" : "bg-amber-tint text-amber-ink"}`}>
          {count.n}
        </span>
      )}
    </Link>
  );
}
