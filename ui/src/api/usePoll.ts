"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ApiError } from "./client";
import { useAuth } from "@/auth/AuthContext";

export interface Polled<T> {
  data: T | null;
  error: unknown;
  loading: boolean;
  /** time of the last successful read */
  at: number | null;
  reload: () => void;
}

/**
 * Read with the session token, then again every `intervalMs` (0 = once).
 * A 401 means the session ended: sign out and go back to the login page.
 * Keeps the last good data while a later read fails (the node may be busy).
 */
export function usePoll<T>(
  fetcher: ((token: string) => Promise<T>) | null,
  deps: unknown[],
  intervalMs = 0,
): Polled<T> {
  const { token, signOut } = useAuth();
  const router = useRouter();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [at, setAt] = useState<number | null>(null);
  const [tick, setTick] = useState(0);
  const fetchRef = useRef(fetcher);
  fetchRef.current = fetcher;

  useEffect(() => {
    const f = fetchRef.current;
    if (!token || !f) return;
    let alive = true;
    const run = async () => {
      try {
        const d = await f(token);
        if (!alive) return;
        setData(d);
        setError(null);
        setAt(Date.now());
      } catch (e) {
        if (!alive) return;
        if (e instanceof ApiError && e.status === 401) {
          signOut();
          router.replace("/login");
          return;
        }
        setError(e);
      } finally {
        if (alive) setLoading(false);
      }
    };
    setLoading(true);
    run();
    // every read is written to the department's audit log: do not poll a hidden tab
    const id = intervalMs > 0 ? setInterval(() => document.visibilityState === "visible" && run(), intervalMs) : undefined;
    const onShow = () => intervalMs > 0 && document.visibilityState === "visible" && run();
    document.addEventListener("visibilitychange", onShow);
    // something was just recorded on this PC: read again now, not at the next tick
    window.addEventListener("nabd:changed", run);
    return () => {
      alive = false;
      if (id) clearInterval(id);
      document.removeEventListener("visibilitychange", onShow);
      window.removeEventListener("nabd:changed", run);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, intervalMs, tick, ...deps]);

  const reload = useCallback(() => setTick((n) => n + 1), []);
  return { data, error, loading, at, reload };
}
