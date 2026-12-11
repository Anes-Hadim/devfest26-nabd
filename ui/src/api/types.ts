// Shapes from docs/API.md ("POST /auth/login", "GET /auth/me", "GET /status").

export type Department =
  | "admission" | "ward" | "lab" | "pharmacy" | "surgery" | "radiology" | "maternity";

export interface User {
  user_id: string;
  name: string;
  role: string;
  hospital: string;
}

export interface LoginResponse {
  token: string;
  expires_in: number;
  user: User;
}

export interface Peer {
  dept: string;
  cursor: number | null;
  last_error: string | null;
  last_ok_s_ago: number | null;
}

export interface NodeStatus {
  hospital: string;
  department: Department;
  isolated: boolean;
  recovering: boolean;
  recovered_in_s?: number | null;
  waiting_for?: string[];
  events: number;
  fingerprint?: string;
  parked?: number;
  held?: number;
  peers: Peer[];
}

// ---- records and reads (docs/API.md, nabd/core/app.py, nabd/core/worklist.py)

export interface Freshness {
  owner: string;
  authoritative: boolean;
  last_heard_from_owner_s?: number | null;
  stale: boolean;
}

/** A FHIR resource as Nabd stores it. Only the fields the UI reads are typed. */
export interface Resource {
  resourceType: string;
  id: string;
  status?: string;
  meta?: { versionId?: string; lastUpdated?: string; source?: string; tag?: { system: string; code: string }[] };
  subject?: { reference: string };
  [key: string]: unknown;
}

export interface Item<R extends Resource = Resource> {
  resource: R;
  version: number;
  freshness: Freshness;
}

export interface Step {
  step: string;
  done: boolean;
  items?: { ref: string; status: string | null; by: string }[];
  decision?: "permit" | "deny";
  emergency?: boolean;
}

export interface Order {
  order: {
    type: string;
    ref: string;
    what: string | null;
    patient: string | null;
    status: string | null;
    ordered_by: string;
    ordered_at: string | null;
  };
  performed_by: string;
  progress: Step[];
  next_step: string | null;
  done: boolean;
  due_by?: number;
  overdue?: boolean;
}

export interface Worklist {
  department: string;
  to_do: Order[];
  my_orders: Order[];
  patients_here: { encounter: string; patient: string | null; status: string | null; since: string | null }[];
  held: { ref: string; what: string | null }[];
  isolated: boolean;
  stale_departments: string[];
}

export interface HistoryEvent {
  event_id: string;
  type: string;
  hlc: string;
  origin: { hospital: string; department: string };
  author: { user_id: string; role: string };
  resource: Resource;
  base_version: string | null;
  status: string;
  _applied: boolean;
}

export interface Pool {
  pool_id: string;
  owner: string;
  kind: "units" | "count";
  label: string | null;
  units: Record<string, { state: string; holder: string | null; patient: string | null }>;
  quantity: number;
}

export interface Grant {
  grant_id: string;
  pool_id: string;
  granter: string;
  holder: string;
  units?: string[];
  remaining: number;
  status: string;
}

export interface AuditRow {
  seq: number;
  ts: number;
  user_id: string;
  role: string;
  action: string;
  target: string;
  outcome: string;
  prev_hash: string;
  hash: string;
}

export interface Catalog {
  departments: Record<string, string>;
  /** this hospital's own names for its departments */
  labels?: Record<string, { fr?: string; ar?: string }>;
  /** where each role works in this hospital */
  role_departments?: Record<string, string>;
  operations: { type: string; resource: string; op: string; safety: string; roles: string[]; description: string; locked?: boolean }[];
  read_scopes: Record<string, string[]>;
  fingerprint?: string;
}
