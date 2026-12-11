"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { DEMO } from "@/demo";
import { api, ApiError, Unreachable } from "@/api/client";
import { DEMO_PASSWORD, DEMO_USERS, ROLE_DEPARTMENT, homeFor, wrongDepartment } from "@/api/roles";
import { NODES, nodeIsFixed, nodeUrl, setNodeUrl } from "@/api/nodes";
import { useNodeStatus } from "@/api/useNodeStatus";
import { useAuth } from "@/auth/AuthContext";
import DemoAccounts from "@/components/DemoAccounts";
import DepartmentSign from "@/components/DepartmentSign";
import LanguageSwitch from "@/components/LanguageSwitch";
import { fill, useI18n } from "@/i18n";
import { useFormat } from "@/i18n/format";
import { deptName, hospitalName } from "@/i18n/places";

type Problem =
  | { kind: "missing" | "wrongPassword" | "unreachable" | "rebuilding" }
  | { kind: "locked"; until: number }
  | { kind: "wrongDept"; dept: string }
  | { kind: "other"; detail: string };

const SHOW_DEMO = DEMO;

/** The backend says "too many attempts; try again in 42 s". */
function lockSeconds(detail: string): number | null {
  const m = /try again in (\d+)\s*s/i.exec(detail);
  return m ? Number(m[1]) : null;
}

export default function Login() {
  const { t, lang } = useI18n();
  const { user, ready, signIn } = useAuth();
  const router = useRouter();
  const { status, state, refresh } = useNodeStatus();

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [reveal, setReveal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [caps, setCaps] = useState(false);
  const [clock, setClock] = useState<number | null>(null);
  const fmt = useFormat();
  // demo only: which PC this browser plays (a real department PC serves its own UI)
  const [fixed, setFixed] = useState(true);
  const [node, setNode] = useState("");
  useEffect(() => {
    setFixed(nodeIsFixed());
    setNode(nodeUrl());
    // sent here from another department's PC with a demo account already chosen
    const u = new URLSearchParams(window.location.search).get("u");
    if (DEMO && u && DEMO_USERS.some((x) => x.id === u)) {
      setUsername(u);
      setPassword(DEMO_PASSWORD);
    }
  }, []);
  const userRef = useRef<HTMLInputElement>(null);
  const passRef = useRef<HTMLInputElement>(null);

  // Already signed in (e.g. back button): go home.
  useEffect(() => {
    if (ready && user) router.replace(homeFor(user.role));
  }, [ready, user, router]);

  useEffect(() => userRef.current?.focus(), []);

  // The time of day, for staff on shift (set after load so the static HTML stays neutral).
  useEffect(() => {
    setClock(Date.now());
    const id = setInterval(() => setClock(Date.now()), 15000);
    return () => clearInterval(id);
  }, []);

  // Tick the lock countdown.
  const lockedLeft = problem?.kind === "locked" ? Math.max(0, Math.ceil((problem.until - now) / 1000)) : 0;
  useEffect(() => {
    if (problem?.kind !== "locked") return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [problem]);

  const rebuilding = state === "rebuilding";
  const locked = lockedLeft > 0;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || locked) return;
    if (!username.trim() || !password) {
      setProblem({ kind: "missing" });
      (username.trim() ? passRef : userRef).current?.focus();
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      // Read the state fresh: logins wait while this PC rebuilds its data.
      const live = (await refresh()) ?? status;
      if (live?.recovering) {
        setProblem({ kind: "rebuilding" });
        return;
      }
      const out = await api.login(username.trim(), password);
      const elsewhere = live ? wrongDepartment(out.user.role, live.department) : null;
      if (elsewhere) {
        // The token would work, but this role's screens live on another PC.
        setProblem({ kind: "wrongDept", dept: elsewhere });
        setPassword("");
        return;
      }
      signIn(out.token, out.user);
      router.replace(homeFor(out.user.role));
    } catch (err) {
      if (err instanceof Unreachable) setProblem({ kind: "unreachable" });
      else if (err instanceof ApiError && err.status === 401) {
        const s = lockSeconds(err.detail);
        if (s !== null) {
          setNow(Date.now());
          setProblem({ kind: "locked", until: Date.now() + s * 1000 });
        } else if (/wrong user name or password/i.test(err.detail)) {
          setProblem({ kind: "wrongPassword" });
        } else setProblem({ kind: "other", detail: err.detail });
        setPassword("");
        passRef.current?.focus();
      } else if (err instanceof ApiError) setProblem({ kind: "other", detail: err.detail });
      else setProblem({ kind: "unreachable" });
    } finally {
      setBusy(false);
    }
  }

  function message(p: Problem): string {
    switch (p.kind) {
      case "locked":
        return lockedLeft > 0 ? fill(t.errors.locked, { s: lockedLeft }) : t.errors.lockedOver;
      case "wrongDept":
        return fill(t.errors.wrongDept, { dept: deptName(p.dept, lang) });
      case "other":
        return fill(t.errors.other, { detail: p.detail });
      default:
        return t.errors[p.kind];
    }
  }

  const showProblem = problem ?? (rebuilding ? ({ kind: "rebuilding" } as Problem) : null);
  const isWarning = showProblem?.kind === "rebuilding" || (showProblem?.kind === "locked" && !locked);

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex items-center justify-between gap-4 px-6 py-4 sm:px-10">
        <p className="flex items-center gap-2 text-sm font-semibold">
          <span aria-hidden className="grid size-6 place-items-center rounded-md bg-sign text-white">
            <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 10.5h3.5l2-5 3 9 2-6 1.2 2H18" /></svg>
          </span>
          <span lang="fr" dir="ltr">Nabd</span>
          <span lang="ar" dir="rtl" className="font-arabic font-normal text-ink-soft">نبض</span>
        </p>
        <div className="flex items-center gap-4">
          <p className="hidden text-sm text-ink-soft sm:block" suppressHydrationWarning>
            {clock && (
              <>
                <span className="inline-block first-letter:uppercase">{fmt.longDate(clock)}</span>
                <span className="num ms-2 font-semibold text-ink">{fmt.hm(clock)}</span>
              </>
            )}
          </p>
          {SHOW_DEMO && !fixed && (
            <label className="flex items-center gap-2 text-xs text-ink-soft">
              <span className="hidden md:inline">{t.demo.pc}</span>
              <select
                value={node}
                onChange={(e) => { setNodeUrl(e.target.value); setNode(e.target.value); setProblem(null); }}
                className="h-8 rounded-md bg-white px-2 text-sm text-ink shadow-panel outline-none focus:shadow-[0_0_0_3px_color-mix(in_oklch,var(--color-sign)_18%,transparent)]"
              >
                {NODES.map((n) => (
                  <option key={n.url} value={n.url}>{hospitalName(n.hospital, lang)} · {deptName(n.dept, lang)}</option>
                ))}
              </select>
            </label>
          )}
          <LanguageSwitch />
        </div>
      </header>

      <main className="mx-auto grid w-full max-w-[64rem] flex-1 items-center gap-12 px-6 pb-12 pt-4 sm:px-10 lg:grid-cols-[minmax(0,1fr)_25rem] lg:gap-20">
        <DepartmentSign status={status} state={state} />

        <div className="w-full">
          <div className="rounded-xl bg-white px-6 py-7 shadow-panel sm:px-8">
            <h1 className="text-xl font-semibold tracking-[-0.01em]">{t.form.title}</h1>
            <p className="mt-1 mb-6 text-sm text-ink-soft">{t.form.intro}</p>

            <form onSubmit={submit} noValidate className="flex flex-col gap-5">
              <div>
                <label htmlFor="username" className="mb-1.5 block text-sm font-medium">
                  {t.form.username}
                </label>
                <div dir="ltr" className="relative">
                  <FieldIcon kind="user" />
                  <input
                    ref={userRef}
                    id="username"
                    name="username"
                    autoComplete="username"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    aria-describedby="username-hint"
                    aria-invalid={problem?.kind === "wrongPassword" || undefined}
                    className="h-11 w-full rounded-md border border-rule bg-white pe-3 ps-10 text-base text-ink outline-none transition-[border-color,box-shadow] placeholder:text-ink-faint hover:border-ink-soft focus:border-sign focus:shadow-[0_0_0_3px_color-mix(in_oklch,var(--color-sign)_18%,transparent)] aria-[invalid]:border-alert"
                    placeholder="H-A-…"
                  />
                </div>
                <p id="username-hint" className="mt-1 text-xs text-ink-soft">
                  {t.form.usernameHint}
                </p>
              </div>

              <div>
                <label htmlFor="password" className="mb-1.5 block text-sm font-medium">
                  {t.form.password}
                </label>
                <div dir="ltr" className="relative">
                  <FieldIcon kind="lock" />
                  <input
                    ref={passRef}
                    id="password"
                    name="password"
                    type={reveal ? "text" : "password"}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    onKeyDown={(e) => setCaps(e.getModifierState("CapsLock"))}
                    onKeyUp={(e) => setCaps(e.getModifierState("CapsLock"))}
                    onBlur={() => setCaps(false)}
                    aria-describedby={caps ? "caps" : undefined}
                    aria-invalid={problem?.kind === "wrongPassword" || undefined}
                    className="h-11 w-full rounded-md border border-rule bg-white pe-12 ps-10 text-base text-ink outline-none transition-[border-color,box-shadow] hover:border-ink-soft focus:border-sign focus:shadow-[0_0_0_3px_color-mix(in_oklch,var(--color-sign)_18%,transparent)] aria-[invalid]:border-alert"
                  />
                  <button
                    type="button"
                    onClick={() => setReveal((r) => !r)}
                    aria-label={reveal ? t.form.hide : t.form.show}
                    aria-pressed={reveal}
                    aria-controls="password"
                    className="absolute inset-y-1 end-1 flex w-9 items-center justify-center rounded text-ink-soft hover:bg-hover hover:text-ink"
                  >
                    <EyeIcon open={!reveal} />
                  </button>
                </div>
                {caps && (
                  <p id="caps" role="status" className="mt-1.5 flex items-center gap-1.5 text-xs font-semibold text-amber-ink">
                    <svg aria-hidden width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="m12 4 7 8h-4v6H9v-6H5z" /></svg>
                    {t.login.capsLock}
                  </p>
                )}
              </div>

              {showProblem && (
                <div
                  role={isWarning ? "status" : "alert"}
                  className={`num rounded-md px-3 py-2.5 text-sm leading-snug ${isWarning ? "bg-amber-tint text-amber-ink" : "bg-alert-tint text-alert"}`}
                >
                  {message(showProblem)}
                </div>
              )}

              <button
                type="submit"
                disabled={busy || locked || rebuilding}
                className="flex h-11 items-center justify-center gap-2.5 rounded-md bg-sign px-4 text-base font-medium text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.12)] transition-[background-color,transform] duration-150 hover:bg-sign-deep active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-rule"
              >
                {busy && <span aria-hidden className="spin size-4 rounded-full border-2 border-white/40 border-t-white" />}
                {busy ? t.form.submitting : rebuilding ? t.form.blockedRebuild : t.form.submit}
              </button>
            </form>

            <div className="mt-6 border-t border-line pt-4 text-xs leading-relaxed text-ink-soft">
              <p>{t.login.forgot}</p>
              <p className="mt-1">{t.login.session}</p>
            </div>
          </div>

          {SHOW_DEMO && (
            <DemoAccounts
              here={status?.department}
              onPick={(id) => {
                // a demo account from another department: go to that department's PC
                const role = DEMO_USERS.find((u) => u.id === id)?.role ?? "";
                const target = NODES.find((n) => id.startsWith(`${n.hospital}-`) && n.dept === ROLE_DEPARTMENT[role]);
                if (target && target.url !== node) {
                  if (fixed && !process.env.NEXT_PUBLIC_API_URL) {
                    // this page is served by one department's PC: open the right PC instead
                    window.location.href = `${target.url}/login/?u=${encodeURIComponent(id)}`;
                    return;
                  }
                  if (!fixed) {
                    setNodeUrl(target.url);
                    setNode(target.url);
                  }
                }
                setUsername(id);
                setPassword(DEMO_PASSWORD);
                setProblem(null);
                passRef.current?.focus();
              }}
            />
          )}
        </div>
      </main>
    </div>
  );
}

function FieldIcon({ kind }: { kind: "user" | "lock" }) {
  return (
    <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"
      className="pointer-events-none absolute inset-y-0 left-3 my-auto text-ink-faint">
      {kind === "user" ? (
        <>
          <circle cx="12" cy="8" r="4" />
          <path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" />
        </>
      ) : (
        <>
          <rect x="4.5" y="10.5" width="15" height="10" rx="2" />
          <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
        </>
      )}
    </svg>
  );
}

function EyeIcon({ open }: { open: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
      {!open && <path d="M4 4l16 16" />}
    </svg>
  );
}
