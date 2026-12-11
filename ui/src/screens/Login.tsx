"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { api, ApiError, Unreachable } from "@/api/client";
import { DEMO_PASSWORD, wrongDepartment } from "@/api/roles";
import { useNodeStatus } from "@/api/useNodeStatus";
import { useAuth } from "@/auth/AuthContext";
import DemoAccounts from "@/components/DemoAccounts";
import DepartmentSign from "@/components/DepartmentSign";
import LanguageSwitch from "@/components/LanguageSwitch";
import { fill, useI18n } from "@/i18n";
import { useFormat } from "@/i18n/format";
import { deptName } from "@/i18n/places";

type Problem =
  | { kind: "missing" | "wrongPassword" | "unreachable" | "rebuilding" }
  | { kind: "locked"; until: number }
  | { kind: "wrongDept"; dept: string }
  | { kind: "other"; detail: string };

const SHOW_DEMO = process.env.NODE_ENV === "development";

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
  const userRef = useRef<HTMLInputElement>(null);
  const passRef = useRef<HTMLInputElement>(null);

  // Already signed in (e.g. back button): go home.
  useEffect(() => {
    if (ready && user) router.replace("/home");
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
      router.replace("/home");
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
    <div className="grid min-h-dvh grid-cols-1 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-start">
      <DepartmentSign status={status} state={state} />

      <main className="flex min-h-dvh flex-col px-6 py-6 sm:px-10 lg:px-16 lg:py-10">
        <div className="flex items-center justify-between gap-4">
          <p className="text-base text-ink-soft" suppressHydrationWarning>
            {clock && (
              <>
                <span className="first-letter:uppercase inline-block">{fmt.longDate(clock)}</span>
                <span className="ms-3 font-bold tabular-nums text-ink">{fmt.hm(clock)}</span>
              </>
            )}
          </p>
          <LanguageSwitch />
        </div>

        <div className="my-auto w-full max-w-[30rem] py-10">
          <div className="rounded-xl border border-line bg-white px-6 py-8 sm:px-10 sm:py-10">
            <h1 className="text-2xl font-bold leading-tight tracking-[-0.015em]">{t.form.title}</h1>
            <p className="mt-2 mb-8 text-lg text-ink-soft">{t.form.intro}</p>

            <form onSubmit={submit} noValidate className="flex flex-col gap-6">
              <div>
                <label htmlFor="username" className="mb-2 block text-base font-bold">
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
                    className="h-14 w-full rounded-lg border-2 border-rule bg-white pe-4 ps-12 text-lg text-ink placeholder:text-ink-soft/60 hover:border-ink-soft focus:border-sign aria-[invalid]:border-alert"
                    placeholder="H-A-…"
                  />
                </div>
                <p id="username-hint" className="mt-1.5 text-sm text-ink-soft">
                  {t.form.usernameHint}
                </p>
              </div>

              <div>
                <label htmlFor="password" className="mb-2 block text-base font-bold">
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
                    className="h-14 w-full rounded-lg border-2 border-rule bg-white pe-14 ps-12 text-lg text-ink hover:border-ink-soft focus:border-sign aria-[invalid]:border-alert"
                  />
                  <button
                    type="button"
                    onClick={() => setReveal((r) => !r)}
                    aria-label={reveal ? t.form.hide : t.form.show}
                    aria-pressed={reveal}
                    aria-controls="password"
                    className="absolute inset-y-1.5 end-1.5 flex w-11 items-center justify-center rounded-md text-ink-soft hover:bg-tile hover:text-sign"
                  >
                    <EyeIcon open={!reveal} />
                  </button>
                </div>
                {caps && (
                  <p id="caps" role="status" className="mt-1.5 flex items-center gap-1.5 text-sm font-bold text-amber-ink">
                    <svg aria-hidden width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="m12 4 7 8h-4v6H9v-6H5z" /></svg>
                    {t.login.capsLock}
                  </p>
                )}
              </div>

              {showProblem && (
                <div
                  role={isWarning ? "status" : "alert"}
                  className={`rounded-md border-s-4 px-4 py-3 text-base leading-snug tabular-nums ${
                    isWarning ? "border-lamp-warn bg-[#fbf1dc] text-amber-ink" : "border-alert bg-[#fbeceb] text-alert"
                  }`}
                >
                  {message(showProblem)}
                </div>
              )}

              <button
                type="submit"
                disabled={busy || locked || rebuilding}
                className="flex h-14 items-center justify-center gap-3 rounded-lg bg-sign px-5 text-lg font-bold text-white hover:bg-sign-deep active:translate-y-px disabled:cursor-not-allowed disabled:bg-rule"
              >
                {busy && <span aria-hidden className="spin size-4 rounded-full border-2 border-white/40 border-t-white" />}
                {busy ? t.form.submitting : rebuilding ? t.form.blockedRebuild : t.form.submit}
              </button>
            </form>

            <div className="mt-8 border-t border-line pt-5 text-sm leading-relaxed text-ink-soft">
              <p>{t.login.forgot}</p>
              <p className="mt-1">{t.login.session}</p>
            </div>
          </div>

          {SHOW_DEMO && (
            <DemoAccounts
              here={status?.department}
              onPick={(id) => {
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
    <svg aria-hidden width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
      className="pointer-events-none absolute inset-y-0 left-4 my-auto text-ink-soft">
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
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
      {!open && <path d="M4 4l16 16" />}
    </svg>
  );
}
