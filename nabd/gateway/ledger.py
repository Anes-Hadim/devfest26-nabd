"""Raft replication of the IndexState, using PySyncObj (MIT, pure Python).

Why Raft: hospitals are accountable public institutions, so we protect
against crashes and network partitions (Raft, crash-fault tolerant) and make
misbehaviour *detectable* (signed entries + hash chain) rather than paying
for full Byzantine consensus. Upgrade path: CometBFT if the threat model
changes. Why a library: writing Raft in a 40-hour hackathon is how demos die.

Final = committed by a majority of voting hospitals (2 of 3). The leader is
elected, changes on failure, and has no special power: it cannot forge
entries (they are signed by their proposer) and every node re-checks them.
"""
from __future__ import annotations

import threading

from pysyncobj import SyncObj, SyncObjConf, replicated
from pysyncobj.syncobj import SyncObjException

from nabd.gateway.state import IndexState


class NoQuorum(Exception):
    pass


class IndexLedger(SyncObj):
    def __init__(self, self_addr: str, partners: list[str], genesis: dict, data_prefix: str):
        # Attributes set BEFORE SyncObj.__init__ are what PySyncObj snapshots.
        self.state = IndexState(genesis)
        conf = SyncObjConf(
            fullDumpFile=f"{data_prefix}.dump",   # snapshot, so a restarted hospital catches up fast
            journalFile=f"{data_prefix}.journal",  # committed log survives power loss
            dynamicMembershipChange=False,
            commandsWaitLeader=True,
            connectionTimeout=3.0,
            raftMinTimeout=0.6, raftMaxTimeout=1.2,   # fast failover for LAN/WAN demo
        )
        super().__init__(self_addr, partners, conf)
        self._read_lock = threading.Lock()

    @replicated
    def _apply_entry(self, entry: dict) -> dict:
        return self.state.apply(entry)

    def propose(self, entry: dict, timeout: float = 5.0) -> dict:
        """Blocks until the entry is committed by a majority, or raises NoQuorum."""
        try:
            result = self._apply_entry(entry, sync=True, timeout=timeout)
        except SyncObjException as e:
            raise NoQuorum(str(e)) from e
        if result is None:
            raise NoQuorum("no result (leader lost?)")
        return result

    def has_quorum(self) -> bool:
        return self._getLeader() is not None

    def raft_status(self) -> dict:
        s = self.getStatus()
        return {"leader": str(s.get("leader")) if s.get("leader") else None, "self": str(s.get("self")),
                "state": {0: "follower", 1: "candidate", 2: "leader"}.get(s.get("state"), s.get("state")),
                "commit_idx": s.get("commit_idx"), "log_len": s.get("log_len"),
                "partners_connected": sum(1 for k, v in s.items() if k.startswith("partner_node_status") and v == 2)}
