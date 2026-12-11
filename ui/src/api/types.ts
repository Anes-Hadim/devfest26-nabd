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
  peers: Peer[];
}
