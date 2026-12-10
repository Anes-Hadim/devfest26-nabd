"""Hybrid Logical Clock (HLC).

Why: department PCs in an Algerian hospital have drifting clocks and no NTP
when the internet is cut. Wall-clock timestamps alone would order events
wrongly ("result released before the order existed"). An HLC stays close to
wall time but never goes backwards and always orders an event after every
event its node has already seen (causality), with no coordination.

Format (lexicographically sortable string):  <wall_ms:013d>.<counter:04d>.<node>
"""
from __future__ import annotations

import threading
import time


def _now_ms() -> int:
    return int(time.time() * 1000)


def parse(ts: str) -> tuple[int, int, str]:
    wall, counter, node = ts.split(".", 2)
    return int(wall), int(counter), node


def fmt(wall: int, counter: int, node: str) -> str:
    return f"{wall:013d}.{counter:04d}.{node}"


class HLC:
    def __init__(self, node: str, last: str | None = None):
        self.node = node
        self._lock = threading.Lock()
        self.wall, self.counter = (0, 0)
        if last:
            self.wall, self.counter, _ = parse(last)

    def now(self) -> str:
        """Timestamp for a local event."""
        with self._lock:
            pt = _now_ms()
            if pt > self.wall:
                self.wall, self.counter = pt, 0
            else:
                self.counter += 1
            return fmt(self.wall, self.counter, self.node)

    def observe(self, remote: str) -> None:
        """Merge a timestamp received from another node (on replication)."""
        rw, rc, _ = parse(remote)
        with self._lock:
            pt = _now_ms()
            new_wall = max(self.wall, rw, pt)
            if new_wall == self.wall == rw:
                self.counter = max(self.counter, rc) + 1
            elif new_wall == self.wall:
                self.counter += 1
            elif new_wall == rw:
                self.counter = rc + 1
            else:
                self.counter = 0
            self.wall = new_wall
