"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, ApiError } from "@/api/client";
import type { User } from "@/api/types";

// sessionStorage: the session ends when the browser tab is closed, which is
// what a shared ward PC needs. The token itself expires after 12 h (one shift).
const TOKEN_KEY = "nabd.token";
const USER_KEY = "nabd.user";

interface Auth {
  user: User | null;
  token: string | null;
  /** false until the stored session has been checked on page load */
  ready: boolean;
  signIn: (token: string, user: User) => void;
  signOut: () => void;
}

const Ctx = createContext<Auth | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  const signOut = useCallback(() => {
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(USER_KEY);
    setToken(null);
    setUser(null);
  }, []);

  const signIn = useCallback((t: string, u: User) => {
    sessionStorage.setItem(TOKEN_KEY, t);
    sessionStorage.setItem(USER_KEY, JSON.stringify(u));
    setToken(t);
    setUser(u);
  }, []);

  // Restore the session after a reload: show the cached user at once, then ask
  // the node who the token belongs to. A 401 ends the session; an unreachable
  // node keeps the cached user (the token stays valid offline for 12 h).
  useEffect(() => {
    const t = sessionStorage.getItem(TOKEN_KEY);
    if (!t) {
      setReady(true);
      return;
    }
    try {
      const cached = sessionStorage.getItem(USER_KEY);
      if (cached) setUser(JSON.parse(cached));
    } catch {
      /* ignore a damaged cache */
    }
    setToken(t);
    api
      .me(t)
      .then((u) => {
        sessionStorage.setItem(USER_KEY, JSON.stringify(u));
        setUser(u);
      })
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) signOut();
      })
      .finally(() => setReady(true));
  }, [signOut]);

  const value = useMemo(() => ({ user, token, ready, signIn, signOut }), [user, token, ready, signIn, signOut]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): Auth {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth outside AuthProvider");
  return v;
}
