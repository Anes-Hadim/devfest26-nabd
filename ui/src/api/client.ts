import type {
  AuditRow, Catalog, Grant, HistoryEvent, Item, LoginResponse, NodeStatus, Order, Pool, Resource, User, Worklist,
} from "./types";

import { gatewayUrl, nodeUrl } from "./nodes";

export class ApiError extends Error {
  constructor(public status: number, public detail: string) {
    super(detail);
  }
}

/** The node could not be reached at all (process stopped, wrong port, timeout). */
export class Unreachable extends Error {}

/*
 * One request at a time to the node. This was a workaround for a backend race
 * (parallel reads on one SQLite connection), fixed in nabd/core/store.py
 * (_LockedDB). It is kept because it also stops a slow department PC from
 * being flooded by polling screens; each call takes a few ms.
 */
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(job: () => Promise<T>): Promise<T> {
  const run = queue.then(job, job);
  queue = run.catch(() => undefined);
  return run;
}

async function request<T>(path: string, init: RequestInit = {}, timeoutMs = 5000): Promise<T> {
  const read = !init.method || init.method === "GET";
  try {
    return await serial(() => once<T>(path, init, timeoutMs));
  } catch (e) {
    // a read that hit the backend race (or a busy node) is retried once
    if (read && (e instanceof Unreachable || (e instanceof ApiError && e.status >= 500))) {
      await new Promise((r) => setTimeout(r, 150));
      return serial(() => once<T>(path, init, timeoutMs));
    }
    throw e;
  }
}

async function once<T>(path: string, init: RequestInit, timeoutMs: number): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(`${nodeUrl()}${path}`, {
      ...init,
      signal: ctrl.signal,
      headers: { "Content-Type": "application/json", ...init.headers },
    });
  } catch {
    throw new Unreachable(path);
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    let detail = res.statusText;
    try {
      const body = await res.json();
      if (typeof body?.detail === "string") detail = body.detail;
    } catch {
      /* not JSON */
    }
    throw new ApiError(res.status, detail);
  }
  return res.json() as Promise<T>;
}

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const get = <T,>(path: string, token: string) => request<T>(path, { headers: bearer(token) });
const q = (params: Record<string, string | number | boolean | undefined>) => {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined) s.set(k, String(v));
  const str = s.toString();
  return str ? `?${str}` : "";
};

export interface CommandResult {
  status: "committed" | "held" | string;
  event_id: string;
  resource: { resourceType: string; id: string };
}

export interface GatewayStatus {
  org: string;
  isolated: boolean;
  raft: { leader: string | null; self: string; state: string; commit_idx: number; partners_connected: number };
  quorum: boolean;
  height: number;
  head: string;
  records: number;
  outbox_pending: number;
}
export interface Member { name: string; voting: boolean; status: string; http: string | null; scope: { put?: string[] } | null }
export interface Metric { run: string; scenario: string; failure: string; available: string; held: string; recovery_s: number; note?: string }

/** Gateway reads: public status endpoints, any hospital's gateway (`base`). */
async function gw<T>(base: string, path: string, timeoutMs = 2500): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(`${base}${path}`, { signal: ctrl.signal });
    if (!r.ok) throw new ApiError(r.status, r.statusText);
    return (await r.json()) as T;
  } catch (e) {
    throw e instanceof ApiError ? e : new Unreachable(path);
  } finally {
    clearTimeout(timer);
  }
}
export const gateway = {
  status: (base = gatewayUrl()) => gw<GatewayStatus>(base, "/status"),
  members: () => gw<Record<string, Member>>(gatewayUrl(), "/index/members"),
  metrics: (limit = 20) => gw<{ items: Metric[] }>(gatewayUrl(), `/metrics?limit=${limit}`),
};

export const api = {
  /** One endpoint for every operation (docs/API.md). `command_id` makes a double click safe. */
  command: (token: string, type: string, resource: Record<string, unknown>, body: Record<string, unknown> = {}, command_id?: string) =>
    request<CommandResult>("/commands", {
      method: "POST",
      headers: bearer(token),
      body: JSON.stringify({ type, resource, body, command_id }),
    }, 10000),

  login: (username: string, password: string) =>
    request<LoginResponse>("/auth/login", { method: "POST", body: JSON.stringify({ username, password }) }, 10000),
  me: (token: string) => request<User>("/auth/me", { headers: bearer(token) }),
  status: () => request<NodeStatus>("/status", {}, 2500),
  catalog: () => request<Catalog>("/catalog"),

  // Everything below needs a session token. Every read is written to the
  // department's audit log, so the UI only asks for what the role may read.
  worklist: (token: string, includeDone = false) =>
    get<Worklist>(`/worklist${q({ include_done: includeDone || undefined })}`, token),
  resources: <R extends Resource = Resource>(token: string, type: string, patient?: string) =>
    get<{ items: Item<R>[] }>(`/resources/${type}${q({ patient })}`, token),
  resource: <R extends Resource = Resource>(token: string, type: string, id: string) =>
    get<Item<R>>(`/resources/${type}/${encodeURIComponent(id)}`, token),
  history: (token: string, type: string, id: string) =>
    get<{ items: HistoryEvent[] }>(`/resources/${type}/${encodeURIComponent(id)}/history`, token),
  orders: (token: string, patient: string) =>
    get<{ patient: string; items: Order[]; stale_departments: string[] }>(`/orders/status${q({ patient })}`, token),
  escrow: (token: string) => get<{ pools: Pool[]; grants: Grant[] }>("/escrow", token),
  parked: (token: string) => get<{ items: { event_id?: string; type?: string; [k: string]: unknown }[] }>("/parked", token),
  audit: (token: string, limit = 200) =>
    get<{ items: AuditRow[]; verify: { ok: boolean; checked: number; head?: string; broken_at?: number } }>(
      `/audit${q({ limit })}`, token),
};
