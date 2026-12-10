"""The event envelope: the single format every department writes and replicates.

An event is immutable. The department log is append-only; the current state
of each resource is a *projection* rebuilt from events. That gives, for free:
  * idempotent replication (event_id is the dedup key -> no duplicates after
    an outage, whatever path an event took),
  * a complete history for audit and for "which version can I rely on?",
  * provenance on every change (origin hospital/department, author, version).

{
  "event_id":   "ev-018f...",          # idempotency key, minted offline
  "type":       "lab.result.verified", # key in catalog.CATALOG
  "hlc":        "0001733851200000.0003.H-A/lab",
  "origin":     {"hospital": "H-A", "department": "lab"},
  "author":     {"user_id": "u-bio-1", "role": "lab_biologist"},
  "resource":   { FHIR R4 resource, with id and meta.versionId },
  "base_version": "1" | null,          # version this update was made against
  "body":       { extra command data, e.g. {"to_department": "ward"} },
  "status":     "committed" | "held"
}
"""
from __future__ import annotations

from typing import Any

from pydantic import BaseModel, Field


class Origin(BaseModel):
    hospital: str
    department: str


class Author(BaseModel):
    user_id: str
    role: str


class Event(BaseModel):
    event_id: str
    type: str
    hlc: str
    origin: Origin
    author: Author
    resource: dict[str, Any]
    base_version: str | None = None
    body: dict[str, Any] = Field(default_factory=dict)
    status: str = "committed"


class Command(BaseModel):
    """What a user (UI) sends to its department node."""
    type: str
    resource: dict[str, Any] = Field(default_factory=dict)
    body: dict[str, Any] = Field(default_factory=dict)
    # Optional client-generated id: lets a UI retry a click safely.
    command_id: str | None = None
