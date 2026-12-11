import type { LoginResponse, NodeStatus, User } from "./types";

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

async function request<T>(path: string, init: RequestInit = {}, timeoutMs = 5000): Promise<T> {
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

export const api = {
  login: (username: string, password: string) =>
    request<LoginResponse>("/auth/login", { method: "POST", body: JSON.stringify({ username, password }) }, 10000),
  me: (token: string) => request<User>("/auth/me", { headers: bearer(token) }),
  status: () => request<NodeStatus>("/status", {}, 2500),
};
