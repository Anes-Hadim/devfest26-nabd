"use client";

import { useMemo } from "react";
import { api } from "./client";
import type { PatientRes } from "./fhir";
import type { Item } from "./types";
import { usePoll } from "./usePoll";

/** Every patient this PC knows, by id. Worklists carry ids only, so names come from here. */
export function usePatients(intervalMs = 30000) {
  const polled = usePoll((t) => api.resources<PatientRes>(t, "Patient"), [], intervalMs);
  const byId = useMemo(() => {
    const m = new Map<string, Item<PatientRes>>();
    for (const it of polled.data?.items ?? []) m.set(it.resource.id, it);
    return m;
  }, [polled.data]);
  return { ...polled, byId };
}
