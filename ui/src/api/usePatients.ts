"use client";

import { useMemo } from "react";
import { api } from "./client";
import type { PatientRes } from "./fhir";
import type { Item } from "./types";
import { usePoll } from "./usePoll";
import { readable, useCatalog } from "./useCatalog";
import { useAuth } from "@/auth/AuthContext";

/** Every patient this PC knows, by id. Worklists carry ids only, so names come from here. */
export function usePatients(intervalMs = 30000) {
  const catalog = useCatalog();
  const { user } = useAuth();
  // governance roles may not read patients: do not ask (the refusal would be audited)
  const can = !!catalog && readable(catalog, user?.role).has("Patient");
  const polled = usePoll(can ? (t) => api.resources<PatientRes>(t, "Patient") : null, [can], intervalMs);
  const byId = useMemo(() => {
    const m = new Map<string, Item<PatientRes>>();
    for (const it of polled.data?.items ?? []) m.set(it.resource.id, it);
    return m;
  }, [polled.data]);
  return { ...polled, byId };
}
