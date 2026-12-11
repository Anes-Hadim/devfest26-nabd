// Which department node this browser talks to.
//
// On a real department PC the node serves this UI itself, so the page's own
// address is the node. At build time NEXT_PUBLIC_API_URL can pin one node.
// For the demo (one laptop running every hospital), the login page can switch
// "PC": the choice is kept in this browser only.

import type { Department } from "./types";

export interface NodeRef { hospital: string; dept: Department; url: string }

const P = (h: string, dept: Department, port: number): NodeRef => ({ hospital: h, dept, url: `http://127.0.0.1:${port}` });

/** The synthetic network of config/H-*.json. */
export const NODES: NodeRef[] = [
  P("H-A", "admission", 8101), P("H-A", "ward", 8102), P("H-A", "lab", 8103), P("H-A", "pharmacy", 8104),
  P("H-A", "surgery", 8105), P("H-A", "radiology", 8106), P("H-A", "maternity", 8107),
  P("H-B", "admission", 8111), P("H-B", "ward", 8112), P("H-B", "lab", 8113), P("H-B", "surgery", 8114),
  P("H-C", "admission", 8121), P("H-C", "ward", 8122),
];
export const GATEWAYS: Record<string, string> = {
  "H-A": "http://127.0.0.1:8201",
  "H-B": "http://127.0.0.1:8202",
  "H-C": "http://127.0.0.1:8203",
};

const KEY = "nabd.node";
const PINNED = process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "");
const DEFAULT = "http://127.0.0.1:8101";

/** True when the page is served by a department node, or the build pins one: no switching. */
export function nodeIsFixed(): boolean {
  if (PINNED) return true;
  if (typeof window === "undefined") return false;
  return NODES.some((n) => n.url.endsWith(`:${window.location.port}`));
}

export function nodeUrl(): string {
  if (PINNED) return PINNED;
  if (typeof window === "undefined") return DEFAULT;
  if (nodeIsFixed()) return window.location.origin;
  return localStorage.getItem(KEY) || DEFAULT;
}

export function setNodeUrl(url: string) {
  localStorage.setItem(KEY, url);
  window.dispatchEvent(new Event("nabd:node"));
}

export const nodeRef = (url = nodeUrl()) => NODES.find((n) => n.url === url || url.endsWith(n.url.split(":").pop()!));

/** Address the BROWSER uses for a hospital's gateway. The network's own address (genesis
 *  `http`) may be a name only the hospitals resolve, e.g. gw-h-a:8201 under Docker. */
export function gatewayFor(org: string, advertised?: string | null): string {
  return GATEWAYS[org] ?? advertised ?? "";
}

export function gatewayUrl(): string {
  const pinned = process.env.NEXT_PUBLIC_GATEWAY_URL?.replace(/\/$/, "");
  if (pinned) return pinned;
  return GATEWAYS[nodeRef()?.hospital ?? "H-A"];
}
