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
/** Gateway calls that need the session (same session as the department PCs). */
async function gwAuth<T>(token: string, path: string, init: RequestInit = {}, timeoutMs = 12000): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(`${gatewayUrl()}${path}`, {
      ...init, signal: ctrl.signal,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...init.headers },
    });
  } catch {
    throw new Unreachable(path);
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    let detail = res.statusText;
    try {
      const j = await res.json();
      if (typeof j?.detail === "string") detail = j.detail;
    } catch {
      /* not JSON */
    }
    throw new ApiError(res.status, detail);
  }
  return res.json() as Promise<T>;
}

export interface InboxItem {
  record_id: string; gpid: string; origin: string; version: number; summary: string | null; ts: string | null;
  accepted?: boolean; local_patient?: string | null;
}
export interface Accepted {
  status: string; record_id: string; origin: string; local_patient: string; encounter: string;
  key_shares_from: string[]; withheld_for_role: string[];
}
export interface AccessResult {
  granted: boolean; reason?: string; readable?: boolean; break_glass?: boolean; elapsed_ms?: number;
  document?: { entry: { resource: Resource }[] };
  withheld_for_role?: string[]; key_shares_from?: string[];
  provenance?: { record_id: string; version: number; origin: string; author: { user_id: string; role: string }; content_hash: string; published_at: string };
}
export interface BreakGlass {
  request_id: string; record_id: string; by_org: string; by_user: { user_id: string; role: string }; purpose: string; audit_height: number;
  review: null | { verdict: string; note: string; by: { user_id: string; role: string }; org: string };
}
export interface LogEntry { height: number; kind: string; org: string; author: { user_id: string; role: string } | null; status: string; reason: string | null; hash: string; target: string | null }

/** Two versions of one shared record, or one person registered twice while hospitals were cut off. */
export type Dispute =
  | { type: "record"; record_id: string; current: number; candidate: number }
  | { type: "identity"; gpids: string[]; by: string };
export interface Identity { gpid: string; records: { record_id: string; origin: string; version: number }[] }
export interface MemberFull extends Member { approvals?: string[] }

/** Admin calls on a gateway (the admin key, never a staff session). */
async function gwAdmin<T>(admin: string, path: string, body: unknown): Promise<T> {
  let r: Response;
  try {
    r = await fetch(`${gatewayUrl()}${path}`, {
      method: "POST", headers: { "Content-Type": "application/json", "X-Nabd-Admin": admin }, body: JSON.stringify(body),
    });
  } catch {
    throw new Unreachable(path);
  }
  if (!r.ok) throw new ApiError(r.status, (await r.json().catch(() => ({})))?.detail ?? r.statusText);
  return (await r.json()) as T;
}

export const network = {
  propose: (admin: string, m: { org: string; name: string; sign_pub: string; box_pub: string; http?: string | null; voting: false; scope: { put: string[] } }) =>
    gwAdmin<{ status: string; reason?: string }>(admin, "/members/propose", m),
  approve: (admin: string, org: string) => gwAdmin<{ status: string; reason?: string }>(admin, "/members/approve", { org }),
};

export const shared = {
  disputes: (tok: string) => gwAuth<{ items: Dispute[] }>(tok, "/index/disputes"),
  identity: (tok: string, gpid: string) => gwAuth<Identity>(tok, `/index/patients/${encodeURIComponent(gpid)}`),
  merge: (tok: string, keep: string, merge: string) =>
    gwAuth<{ status: string; reason?: string }>(tok, "/identity/merge", { method: "POST", body: JSON.stringify({ keep, merge }) }),
  resolve: (tok: string, record: string, version: number) =>
    gwAuth<{ status: string; reason?: string }>(tok, `/records/${encodeURIComponent(record)}/resolve`, { method: "POST", body: JSON.stringify({ version }) }),
  inbox: (tok: string) => gwAuth<{ items: InboxItem[] }>(tok, "/index/inbox"),
  accept: (tok: string, record: string) => gwAuth<Accepted>(tok, `/referrals/${encodeURIComponent(record)}/accept`, { method: "POST" }),
  access: (tok: string, record: string, purpose: string) =>
    gwAuth<AccessResult>(tok, "/access", { method: "POST", body: JSON.stringify({ record_id: record, purpose }) }),
  breakGlass: (tok: string, status = "all") => gwAuth<{ items: BreakGlass[] }>(tok, `/index/break-glass?status=${status}`),
  review: (tok: string, id: string, verdict: string, note: string) =>
    gwAuth<unknown>(tok, `/index/break-glass/${encodeURIComponent(id)}/review`, { method: "POST", body: JSON.stringify({ verdict, note }) }),
  log: (tok: string, limit = 60) => gwAuth<{ height: number; head: string; items: LogEntry[] }>(tok, `/index/log?limit=${limit}`),
  outbox: (tok: string) => gwAuth<{ items: { job_id: string; kind: string; status: string; attempts: number; last_error: string | null }[] }>(tok, "/outbox"),
};

export interface Activity {
  counts: Record<string, number>;
  patients_in_hospital: number;
  beds: { pool: string; owner: string; occupied: number; total: number }[];
  stock: { item: string; owner: string; in_store: number; reserved_in_departments: number }[];
  open_orders_by_department: Record<string, number>;
  declarations_overdue: number;
  stale_departments: string[];
}

// ---- mission control helper (scripts/control.py, demo machine only)
export const CONTROL_URL = "http://127.0.0.1:8300";
export interface Service { name: string; kind: "department" | "gateway"; hospital: string; state: string; status?: Record<string, unknown> | null }
export const control = {
  services: () => gw<{ items: Service[] }>(CONTROL_URL, "/services", 4000),
  act: async (admin: string, action: string, target: string) => {
    const r = await fetch(`${CONTROL_URL}/actions`, {
      method: "POST", headers: { "Content-Type": "application/json", "X-Nabd-Admin": admin }, body: JSON.stringify({ action, target }),
    });
    if (!r.ok) throw new ApiError(r.status, (await r.json().catch(() => ({})))?.detail ?? r.statusText);
    return (await r.json()) as { ok: boolean; output: string };
  },
  drill: async (admin: string, hospital: string) => {
    const r = await fetch(`${CONTROL_URL}/drill`, {
      method: "POST", headers: { "Content-Type": "application/json", "X-Nabd-Admin": admin }, body: JSON.stringify({ hospital }),
    });
    if (!r.ok) throw new ApiError(r.status, (await r.json().catch(() => ({})))?.detail ?? r.statusText);
    return (await r.json()) as { ok: boolean; output: string };
  },
};

export const gateway = {
  status: (base = gatewayUrl()) => gw<GatewayStatus>(base, "/status"),
  members: (base = gatewayUrl()) => gw<Record<string, Member>>(base, "/index/members"),
  metrics: (limit = 20) => gw<{ items: Metric[] }>(gatewayUrl(), `/metrics?limit=${limit}`),
};

/** Any department node's public status, by address (mission control reads all of them). */
export const nodeStatusAt = (url: string) => gw<NodeStatus>(url, "/status", 1800);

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
  duplicates: (token: string) => get<{ candidates: { key: string; patients: string[] }[] }>("/patients/duplicates", token),
  activity: (token: string, hours = 24) => get<Activity>(`/reports/activity${q({ hours })}`, token),
  audit: (token: string, limit = 200) =>
    get<{ items: AuditRow[]; verify: { ok: boolean; checked: number; head?: string; broken_at?: number } }>(
      `/audit${q({ limit })}`, token),
};
