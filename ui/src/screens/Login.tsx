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
  const userRef = useRef<HTMLInputElement>(null);
  const passRef = useRef<HTMLInputElement>(null);

  // Already signed in (e.g. back button): go home.
  useEffect(() => {
    if (ready && user) router.replace("/home");
  }, [ready, user, router]);

  useEffect(() => userRef.current?.focus(), []);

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

      <main className="flex flex-col px-6 py-6 sm:px-10 lg:px-16 lg:py-12">
        <div className="flex justify-end">
          <LanguageSwitch />
        </div>

        <div className="my-auto w-full max-w-[28rem] py-10">
          <h1 className="text-2xl font-bold leading-tight">{t.form.title}</h1>
          <p className="mt-2 mb-8 text-lg text-ink-soft">{t.form.intro}</p>

          <form onSubmit={submit} noValidate className="flex flex-col gap-5">
            <div>
              <label htmlFor="username" className="mb-1.5 block text-base font-bold">
                {t.form.username}
              </label>
              <input
                ref={userRef}
                id="username"
                name="username"
                dir="ltr"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                aria-describedby="username-hint"
                aria-invalid={problem?.kind === "wrongPassword" || undefined}
                className="h-13 w-full rounded-md border-2 border-rule bg-white px-3.5 text-lg text-ink placeholder:text-ink-soft/70 focus:border-sign"
                placeholder="H-A-…"
              />
              <p id="username-hint" className="mt-1 text-sm text-ink-soft">
                {t.form.usernameHint}
              </p>
            </div>

            <div>
              <label htmlFor="password" className="mb-1.5 block text-base font-bold">
                {t.form.password}
              </label>
              <div className="relative">
                <input
                  ref={passRef}
                  id="password"
                  name="password"
                  dir="ltr"
                  type={reveal ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  aria-invalid={problem?.kind === "wrongPassword" || undefined}
                  className="h-13 w-full rounded-md border-2 border-rule bg-white pe-14 ps-3.5 text-lg text-ink focus:border-sign"
                />
                <button
                  type="button"
                  onClick={() => setReveal((r) => !r)}
                  aria-label={reveal ? t.form.hide : t.form.show}
                  aria-pressed={reveal}
                  aria-controls="password"
                  className="absolute inset-y-1 end-1 flex w-11 items-center justify-center rounded text-ink-soft hover:text-sign"
                >
                  <EyeIcon open={!reveal} />
                </button>
              </div>
            </div>

            {showProblem && (
              <div
                role={isWarning ? "status" : "alert"}
                className={`border-s-4 bg-white px-4 py-3 text-base leading-snug tabular-nums ${
                  isWarning ? "border-lamp-warn text-amber-ink" : "border-alert text-alert"
                }`}
              >
                {message(showProblem)}
              </div>
            )}

            <button
              type="submit"
              disabled={busy || locked || rebuilding}
              className="mt-1 flex h-13 items-center justify-center gap-3 rounded-md bg-sign px-5 text-lg font-bold text-white hover:bg-sign-deep disabled:cursor-not-allowed disabled:bg-rule"
            >
              {busy && <span aria-hidden className="spin size-4 rounded-full border-2 border-white/40 border-t-white" />}
              {busy ? t.form.submitting : rebuilding ? t.form.blockedRebuild : t.form.submit}
            </button>
          </form>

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

function EyeIcon({ open }: { open: boolean }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
      {!open && <path d="M4 4l16 16" />}
    </svg>
  );
}
