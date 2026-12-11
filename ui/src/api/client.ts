import type {
  AuditRow, Catalog, Grant, HistoryEvent, Item, LoginResponse, NodeStatus, Order, Pool, Resource, User, Worklist,
} from "./types";

/** Base URL of this PC's department node. Set NEXT_PUBLIC_API_URL at build time. */
export const API_URL = (process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8101").replace(/\/$/, "");

/** The node answered with an error status. `detail` is the backend's plain sentence. */
export class ApiError extends Error {
  constructor(public status: number, public detail: string) {
    super(detail);
  }
}

/** The node could not be reached at all (process stopped, wrong port, timeout). */
export class Unreachable extends Error {}

/*
 * One request at a time to the node. The department node shares one SQLite
 * connection between threads, and its read methods (Store.search, Store.get)
 * do not take the store's lock: parallel reads can fail with a 500 (which has
 * no CORS header, so the browser reports it as a network error). Until that is
 * fixed in nabd/core/store.py, the UI queues its calls; each is a few ms.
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
    res = await fetch(`${API_URL}${path}`, {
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

export const api = {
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
