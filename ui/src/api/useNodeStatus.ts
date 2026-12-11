"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./client";
import type { NodeStatus } from "./types";

export type LinkState = "checking" | "unreachable" | "connected" | "offline" | "rebuilding";

/** A peer counts as reachable if we copied from it in the last 20 s (stale_after_seconds). */
export const STALE_AFTER_S = 20;
export const peerReachable = (p: NodeStatus["peers"][number]) =>
  p.last_error === null && p.last_ok_s_ago !== null && p.last_ok_s_ago <= STALE_AFTER_S;

export function linkState(s: NodeStatus | null, failed: boolean): LinkState {
  if (failed) return "unreachable";
  if (!s) return "checking";
  if (s.recovering) return "rebuilding";
  if (s.isolated || (s.peers.length > 0 && !s.peers.some(peerReachable))) return "offline";
  return "connected";
}

/** Poll GET /status so the page always shows the live state of this PC. */
export function useNodeStatus(intervalMs = 3000) {
  const [status, setStatus] = useState<NodeStatus | null>(null);
  const [failed, setFailed] = useState(false);
  const alive = useRef(true);

  const refresh = useCallback(async () => {
    try {
      const s = await api.status();
      if (!alive.current) return null;
      setStatus(s);
      setFailed(false);
      return s;
    } catch {
      if (alive.current) setFailed(true);
      return null;
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    refresh();
    const id = setInterval(refresh, intervalMs);
    // the demo switched PC: forget the old one's state
    const onNode = () => {
      setStatus(null);
      refresh();
    };
    window.addEventListener("nabd:node", onNode);
    return () => {
      alive.current = false;
      clearInterval(id);
      window.removeEventListener("nabd:node", onNode);
    };
  }, [refresh, intervalMs]);

  return { status, state: linkState(status, failed), refresh };
}
