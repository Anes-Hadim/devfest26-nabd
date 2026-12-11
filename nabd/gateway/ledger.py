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

import os

from pysyncobj import SyncObj, SyncObjConf, replicated
from pysyncobj.syncobj import SyncObjException

from nabd.gateway.state import IndexState


class NoQuorum(Exception):
    pass


class IndexLedger(SyncObj):
    def __init__(self, self_addr: str, partners: list[str], genesis: dict, data_prefix: str,
                 compaction_entries: int = 5000):
        # The state must exist before SyncObj.__init__ (the journal is replayed
        # during it). PySyncObj snapshots only attributes it did not see at
        # init, so `state` is re-enabled for snapshots just after (see below).
        self.state = IndexState(genesis)
        conf = SyncObjConf(
            fullDumpFile=f"{data_prefix}.dump",   # snapshot, so a restarted hospital catches up fast
            journalFile=f"{data_prefix}.journal",  # committed log survives power loss
            dynamicMembershipChange=False,
            commandsWaitLeader=True,
            logCompactionMinEntries=compaction_entries,   # snapshot + trim the journal past this size
            useFork=False,   # forking a multi-threaded process can deadlock (macOS); the state is small
            connectionTimeout=3.0,
            raftMinTimeout=0.6, raftMaxTimeout=1.2,   # fast failover for LAN/WAN demo
            # Raft traffic between hospitals is encrypted and authenticated with a
            # cluster secret: a machine without it can neither read the index
            # metadata on the wire nor join the cluster. Change it per deployment.
            password=os.environ.get("NABD_RAFT_SECRET", "nabd-raft-dev"),
            # in containers the advertised name (gw-h-a:9201) differs from the interface to listen on
            bindAddress=os.environ.get("NABD_RAFT_BIND") or None,
        )
        super().__init__(self_addr, partners, conf)
        # Make the snapshot carry the index state (and nothing unpicklable).
        # Without this, snapshots either fail or silently omit the state, and a
        # hospital restarting after log compaction would rebuild a wrong index.
        # `__properies` (sic) is PySyncObj's private set of attributes excluded from
        # snapshots; it is not public API, so requirements.txt pins pysyncobj==0.3.17
        # and test_raft_snapshot_keeps_index_state fails if an upgrade changes it.
        self._SyncObj__properies.discard("state")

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
