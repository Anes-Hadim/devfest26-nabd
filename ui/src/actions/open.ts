"use client";

import { useMemo } from "react";
import { useCatalog } from "@/api/useCatalog";
import { useAuth } from "@/auth/AuthContext";
import { NEXT_STEP, SPECS } from "./specs";

export interface ActInit {
  type?: string;
  patient?: string | null;
  order?: string;
}

/** Open the action panel from anywhere (a worklist row, a patient file). AppShell listens. */
export const openAction = (init: ActInit = {}) => window.dispatchEvent(new CustomEvent<ActInit>("nabd:act", { detail: init }));

/** The operation that completes a worklist step, if this user may do it here and it has a form. */
export function useNextAction() {
  const catalog = useCatalog();
  const { user } = useAuth();
  return useMemo(() => {
    const mine = new Set(catalog?.operations.filter((o) => user && o.roles.includes(user.role)).map((o) => o.type));
    return (step: string | null | undefined): string | null => {
      const type = step ? NEXT_STEP[step] : undefined;
      return type && mine.has(type) && SPECS.some((s) => s.type === type) ? type : null;
    };
  }, [catalog, user]);
}

/** Every operation with a form that this user may do. */
export function useAllowedSpecs() {
  const catalog = useCatalog();
  const { user } = useAuth();
  return useMemo(() => {
    const mine = new Set(catalog?.operations.filter((o) => user && o.roles.includes(user.role)).map((o) => o.type));
    return SPECS.filter((s) => mine.has(s.type));
  }, [catalog, user]);
}
