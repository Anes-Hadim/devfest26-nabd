"use client";

import { useEffect, useState } from "react";
import { setDepartmentLabels } from "@/i18n/places";
import { api } from "./client";
import { nodeUrl } from "./nodes";
import { setRoleDepartments } from "./roles";
import type { Catalog } from "./types";

const cache = new Map<string, Promise<Catalog>>();

/** GET /catalog once per PC: what each role may read and do, and how this hospital is organised
 *  (its department names and where each role works), which the whole interface then follows. */
export function useCatalog() {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  useEffect(() => {
    const node = nodeUrl();
    let p = cache.get(node);
    if (!p) {
      p = api.catalog().then((c) => {
        setDepartmentLabels(c.labels);
        setRoleDepartments(c.role_departments);
        return c;
      });
      p.catch(() => cache.delete(node));
      cache.set(node, p);
    }
    p.then(setCatalog).catch(() => {});
  }, []);
  return catalog;
}

/** Resource types this role may read (READ_SCOPES). Reading anything else is refused and audited. */
export function readable(catalog: Catalog | null, role: string | undefined): Set<string> {
  return new Set(role && catalog ? catalog.read_scopes[role] ?? [] : []);
}
