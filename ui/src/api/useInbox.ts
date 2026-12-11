"use client";

import { useMemo } from "react";
import { useAuth } from "@/auth/AuthContext";
import { api, shared } from "./client";
import { displayName, identifier, refId } from "./fhir";
import type { Resource } from "./types";
import { readable, useCatalog } from "./useCatalog";
import { usePatients } from "./usePatients";
import { usePoll } from "./usePoll";

interface Referral extends Resource {
  for?: { reference?: string };
  output?: { type?: { text?: string }; valueString?: string }[];
}

/** Resolve names only from local records the current role may read.
 * An unopened incoming referral exposes metadata, not the encrypted patient. */
export function useInbox(interval: number) {
  const inbox = usePoll((token) => shared.inbox(token), [], interval);
  const { user } = useAuth();
  const catalog = useCatalog();
  const scope = readable(catalog, user?.role);
  const { byId } = usePatients();
  const mayReadTasks = scope.has("Task") && scope.has("Patient");
  const tasks = usePoll(mayReadTasks ? (token) => api.resources<Referral>(token, "Task") : null, [mayReadTasks], 10000);

  const localPatients = useMemo(() => {
    const sent = new Map<string, string>();
    for (const { resource } of tasks.data?.items ?? []) {
      const record = resource.output?.find((o) => o.type?.text === "shared record")?.valueString;
      if (record) sent.set(record, refId(resource.for?.reference));
    }
    const networkPatients = new Map<string, string>();
    for (const { resource } of byId.values()) {
      const gpid = identifier(resource, "urn:nabd:gpid");
      if (gpid && resource.active !== false) networkPatients.set(gpid, resource.id);
    }
    const result = new Map<string, { id: string; name: string }>();
    for (const it of inbox.data?.items ?? []) {
      const local = it.local_patient ?? sent.get(it.record_id) ?? networkPatients.get(it.gpid);
      const name = local && displayName(byId.get(local)?.resource);
      if (local && name) result.set(it.record_id, { id: local, name });
    }
    return result;
  }, [inbox.data, tasks.data, byId]);

  const names = useMemo(() => new Map(Array.from(localPatients, ([id, person]) => [id, person.name])), [localPatients]);
  return { ...inbox, names, localPatients };
}
