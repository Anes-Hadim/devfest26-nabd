"use client";

import { useEffect, useState } from "react";
import { api } from "./client";
import type { Catalog } from "./types";

let cached: Promise<Catalog> | null = null;

/** GET /catalog once per page load: what each role may read and do. */
export function useCatalog() {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  useEffect(() => {
    cached ??= api.catalog().catch((e) => {
      cached = null;
      throw e;
    });
    cached.then(setCatalog).catch(() => {});
  }, []);
  return catalog;
}

/** Resource types this role may read (READ_SCOPES). Reading anything else is refused and audited. */
export function readable(catalog: Catalog | null, role: string | undefined): Set<string> {
  return new Set(role && catalog ? catalog.read_scopes[role] ?? [] : []);
}
