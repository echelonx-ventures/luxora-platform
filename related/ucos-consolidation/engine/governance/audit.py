"""UCOS-CEL-0001 — Governance Audit Trail Engine.

The governance audit trail provides an immutable, tamper-evident record of all
governance events, decisions, and state transitions. It implements CEL-04 (Mutation
occurs only through the gateway) and CEL-07 (Dirty state is not measurable) by
ensuring every governance action is recorded before it takes effect.

Key properties:
- **Immutable**: Once written, audit records cannot be modified
- **Content-addressed**: Each record is identified by its content hash
- **Chained**: Records form a hash chain for tamper evidence
- **Queryable**: Supports time-range, actor, action, and outcome queries
- **Exportable**: Can produce deterministic audit reports for external review
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from datetime import datetime, timezone
from enum import Enum
from typing import Any, Callable

from engine.uckp.canonical import content_hash
from engine.governance.decision_tree import DecisionTree, DecisionOutcome


class AuditAction(str, Enum):
    """Types of governance actions that generate audit records."""

    PRINCIPLE_EVALUATED = "principle_evaluated"
    INVARIANT_CHECKED = "invariant_checked"
    GATE_EVALUATED = "gate_evaluated"
    DECISION_RENDERED = "decision_rendered"
    FREEZE_REQUESTED = "freeze_requested"
    FREEZE_APPLIED = "freeze_applied"
    FREEZE_REJECTED = "freeze_rejected"
    REPOSITORY_GOVERNED = "repository_governed"
    REPOSITORY_NOT_GOVERNED = "repository_not_governed"
    EVIDENCE_SUBMITTED = "evidence_submitted"
    EVIDENCE_VERIFIED = "evidence_verified"
    POLICY_CHANGED = "policy_changed"
    REGISTRY_MUTATED = "registry_mutated"
    CERTIFICATION_ISSUED = "certification_issued"
    CERTIFICATION_REVOKED = "certification_revoked"


class AuditSeverity(str, Enum):
    """Severity levels for audit records."""

    INFO = "info"
    WARNING = "warning"
    CRITICAL = "critical"


@dataclass(frozen=True, slots=True)
class AuditRecord:
    """An immutable, content-addressed governance audit record.

    Each record captures a single governance event with full provenance:
    who, what, when, why, and with what evidence.
    """

    record_id: str  # Content hash of the record core
    timestamp: str  # ISO 8601 UTC
    action: AuditAction
    actor: str  # Identity of the actor (human, service, or system)
    subject: str  # What was acted upon (repository, unit, principle, etc.)
    outcome: DecisionOutcome
    severity: AuditSeverity
    description: str
    evidence_refs: tuple[str, ...] = ()  # Content hashes of supporting evidence
    metadata: Mapping[str, Any] = field(default_factory=dict)
    previous_hash: str = ""  # Hash of previous record in chain

    def __post_init__(self) -> None:
        # Verify record_id matches content hash
        core = self.core_dict()
        expected = content_hash(core)
        if self.record_id != expected:
            raise ValueError(f"Audit record_id {self.record_id} does not match content hash {expected}")

    def core_dict(self) -> dict[str, Any]:
        """The hashable core of the record (excludes record_id itself)."""
        return {
            "timestamp": self.timestamp,
            "action": self.action.value,
            "actor": self.actor,
            "subject": self.subject,
            "outcome": self.outcome.value,
            "severity": self.severity.value,
            "description": self.description,
            "evidence_refs": list(self.evidence_refs),
            "metadata": dict(self.metadata),
            "previous_hash": self.previous_hash,
        }

    def to_dict(self) -> dict[str, Any]:
        """Full record including record_id."""
        d = self.core_dict()
        d["record_id"] = self.record_id
        return d

    @classmethod
    def create(
        cls,
        *,
        action: AuditAction,
        actor: str,
        subject: str,
        outcome: DecisionOutcome,
        severity: AuditSeverity,
        description: str,
        evidence_refs: Iterable[str] = (),
        metadata: Mapping[str, Any] | None = None,
        previous_hash: str = "",
        timestamp: str | None = None,
    ) -> AuditRecord:
        """Create a new audit record with auto-computed content hash."""
        ts = timestamp or datetime.now(timezone.utc).isoformat()
        core = {
            "timestamp": ts,
            "action": action.value,
            "actor": actor,
            "subject": subject,
            "outcome": outcome.value,
            "severity": severity.value,
            "description": description,
            "evidence_refs": list(evidence_refs),
            "metadata": dict(metadata or {}),
            "previous_hash": previous_hash,
        }
        record_id = content_hash(core)
        return cls(
            record_id=record_id,
            timestamp=ts,
            action=action,
            actor=actor,
            subject=subject,
            outcome=outcome,
            severity=severity,
            description=description,
            evidence_refs=tuple(evidence_refs),
            metadata=metadata or {},
            previous_hash=previous_hash,
        )


@dataclass(frozen=True, slots=True)
class AuditTrail:
    """An immutable, append-only chain of audit records."""

    repository_id: str
    records: tuple[AuditRecord, ...]
    head_hash: str  # Hash of the last record
    trail_sha256: str  # Hash of the entire trail
    created_at: str = field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    closed: bool = False

    def to_dict(self) -> dict[str, Any]:
        return {
            "repository_id": self.repository_id,
            "records": [r.to_dict() for r in self.records],
            "head_hash": self.head_hash,
            "trail_sha256": self.trail_sha256,
            "created_at": self.created_at,
            "closed": self.closed,
            "record_count": len(self.records),
        }

    def is_valid_chain(self) -> bool:
        """Verify the hash chain integrity."""
        if not self.records:
            return True

        prev_hash = ""
        for record in self.records:
            if record.previous_hash != prev_hash:
                return False
            prev_hash = record.record_id

        return prev_hash == self.head_hash

    def verify_integrity(self) -> bool:
        """Verify complete trail integrity (chain + content hashes)."""
        if not self.is_valid_chain():
            return False

        for record in self.records:
            if record.record_id != content_hash(record.core_dict()):
                return False

        # Verify trail hash
        trail_data = {
            "repository_id": self.repository_id,
            "records": [r.core_dict() for r in self.records],
            "head_hash": self.head_hash,
            "created_at": self.created_at,
            "closed": self.closed,
        }
        return content_hash(trail_data) == self.trail_sha256


# --------------------------------------------------------------------------- #
# Audit Trail Builder
# --------------------------------------------------------------------------- #

class AuditTrailBuilder:
    """Mutable builder for constructing an audit trail."""

    def __init__(self, repository_id: str) -> None:
        self.repository_id = repository_id
        self._records: list[AuditRecord] = []
        self._head_hash = ""
        self._closed = False

    def add_record(
        self,
        *,
        action: AuditAction,
        actor: str,
        subject: str,
        outcome: DecisionOutcome,
        severity: AuditSeverity,
        description: str,
        evidence_refs: Iterable[str] = (),
        metadata: Mapping[str, Any] | None = None,
        timestamp: str | None = None,
    ) -> AuditRecord:
        """Add a record to the trail."""
        if self._closed:
            raise RuntimeError("Cannot add records to a closed audit trail")

        record = AuditRecord.create(
            action=action,
            actor=actor,
            subject=subject,
            outcome=outcome,
            severity=severity,
            description=description,
            evidence_refs=evidence_refs,
            metadata=metadata,
            previous_hash=self._head_hash,
            timestamp=timestamp,
        )

        self._records.append(record)
        self._head_hash = record.record_id
        return record

    def record_principle_evaluation(
        self,
        principle_id: str,
        principle_name: str,
        passed: bool,
        actor: str,
        evidence_refs: Iterable[str] = (),
    ) -> AuditRecord:
        """Record a governance principle evaluation."""
        return self.add_record(
            action=AuditAction.PRINCIPLE_EVALUATED,
            actor=actor,
            subject=f"principle:{principle_id}",
            outcome=DecisionOutcome.PASS if passed else DecisionOutcome.FAIL,
            severity=AuditSeverity.INFO if passed else AuditSeverity.CRITICAL,
            description=f"Principle {principle_name} ({principle_id}) {'passed' if passed else 'failed'}",
            evidence_refs=evidence_refs,
            metadata={"principle_id": principle_id, "principle_name": principle_name},
        )

    def record_invariant_check(
        self,
        invariant_id: str,
        invariant_name: str,
        passed: bool,
        actor: str,
        evidence_refs: Iterable[str] = (),
    ) -> AuditRecord:
        """Record an invariant check."""
        return self.add_record(
            action=AuditAction.INVARIANT_CHECKED,
            actor=actor,
            subject=f"invariant:{invariant_id}",
            outcome=DecisionOutcome.PASS if passed else DecisionOutcome.FAIL,
            severity=AuditSeverity.INFO if passed else AuditSeverity.CRITICAL,
            description=f"Invariant {invariant_name} ({invariant_id}) {'passed' if passed else 'failed'}",
            evidence_refs=evidence_refs,
            metadata={"invariant_id": invariant_id, "invariant_name": invariant_name},
        )

    def record_gate_evaluation(
        self,
        gate_name: str,
        passed: bool,
        actor: str,
        evidence_refs: Iterable[str] = (),
    ) -> AuditRecord:
        """Record a governance gate evaluation."""
        return self.add_record(
            action=AuditAction.GATE_EVALUATED,
            actor=actor,
            subject=f"gate:{gate_name}",
            outcome=DecisionOutcome.PASS if passed else DecisionOutcome.FAIL,
            severity=AuditSeverity.WARNING if not passed else AuditSeverity.INFO,
            description=f"{gate_name.title()} gate {'passed' if passed else 'failed'}",
            evidence_refs=evidence_refs,
            metadata={"gate": gate_name},
        )

    def record_decision(
        self,
        decision_tree: DecisionTree,
        actor: str,
    ) -> AuditRecord:
        """Record the final governance decision."""
        governed = decision_tree.is_governed()
        return self.add_record(
            action=AuditAction.REPOSITORY_GOVERNED if governed else AuditAction.REPOSITORY_NOT_GOVERNED,
            actor=actor,
            subject=f"repository:{self.repository_id}",
            outcome=DecisionOutcome.PASS if governed else DecisionOutcome.FAIL,
            severity=AuditSeverity.INFO if governed else AuditSeverity.CRITICAL,
            description=f"Repository {'governed' if governed else 'not governed'}",
            evidence_refs=(decision_tree.tree_sha256,),
            metadata={
                "tree_sha256": decision_tree.tree_sha256,
                "principles_passed": decision_tree.principles_passed,
                "principles_evaluated": decision_tree.principles_evaluated,
            },
        )

    def close(self) -> AuditTrail:
        """Seal the audit trail and produce the immutable AuditTrail."""
        if self._closed:
            raise RuntimeError("Audit trail already closed")

        self._closed = True

        records = tuple(self._records)
        created_at = datetime.now(timezone.utc).isoformat()

        # Compute trail hash
        trail_data = {
            "repository_id": self.repository_id,
            "records": [r.core_dict() for r in records],
            "head_hash": self._head_hash,
            "created_at": created_at,
            "closed": True,
        }
        trail_sha256 = content_hash(trail_data)

        return AuditTrail(
            repository_id=self.repository_id,
            records=records,
            head_hash=self._head_hash,
            trail_sha256=trail_sha256,
            created_at=created_at,
            closed=True,
        )


# --------------------------------------------------------------------------- #
# Audit Trail Store
# --------------------------------------------------------------------------- #

class AuditTrailStore:
    """Persistent store for audit trails (in-memory for now, can be backed by DB)."""

    def __init__(self) -> None:
        self._trails: dict[str, AuditTrail] = {}  # repository_id -> AuditTrail
        self._builders: dict[str, AuditTrailBuilder] = {}  # repository_id -> builder

    def get_builder(self, repository_id: str) -> AuditTrailBuilder:
        """Get or create a builder for a repository."""
        if repository_id not in self._builders:
            self._builders[repository_id] = AuditTrailBuilder(repository_id)
        return self._builders[repository_id]

    def save(self, trail: AuditTrail) -> None:
        """Save a closed audit trail."""
        if not trail.closed:
            raise ValueError("Only closed trails can be saved")
        if not trail.verify_integrity():
            raise ValueError("Trail integrity verification failed")
        self._trails[trail.repository_id] = trail

    def get(self, repository_id: str) -> AuditTrail | None:
        """Retrieve a saved audit trail."""
        return self._trails.get(repository_id)

    def query(
        self,
        repository_id: str,
        *,
        action: AuditAction | None = None,
        actor: str | None = None,
        subject: str | None = None,
        outcome: DecisionOutcome | None = None,
        severity: AuditSeverity | None = None,
        start_time: str | None = None,
        end_time: str | None = None,
    ) -> list[AuditRecord]:
        """Query audit records with filters."""
        trail = self._trails.get(repository_id)
        if not trail:
            return []

        results = []
        for record in trail.records:
            if action and record.action != action:
                continue
            if actor and record.actor != actor:
                continue
            if subject and record.subject != subject:
                continue
            if outcome and record.outcome != outcome:
                continue
            if severity and record.severity != severity:
                continue
            if start_time and record.timestamp < start_time:
                continue
            if end_time and record.timestamp > end_time:
                continue
            results.append(record)

        return results

    def export_report(self, repository_id: str) -> dict[str, Any]:
        """Export a deterministic audit report for a repository."""
        trail = self._trails.get(repository_id)
        if not trail:
            raise KeyError(f"No audit trail for repository {repository_id}")

        return {
            "repository_id": repository_id,
            "exported_at": datetime.now(timezone.utc).isoformat(),
            "trail": trail.to_dict(),
            "summary": {
                "total_records": len(trail.records),
                "by_action": self._count_by_action(trail.records),
                "by_outcome": self._count_by_outcome(trail.records),
                "by_severity": self._count_by_severity(trail.records),
                "unique_actors": len(set(r.actor for r in trail.records)),
                "integrity_verified": trail.verify_integrity(),
            },
        }

    @staticmethod
    def _count_by_action(records: Iterable[AuditRecord]) -> dict[str, int]:
        counts: dict[str, int] = {}
        for r in records:
            counts[r.action.value] = counts.get(r.action.value, 0) + 1
        return counts

    @staticmethod
    def _count_by_outcome(records: Iterable[AuditRecord]) -> dict[str, int]:
        counts: dict[str, int] = {}
        for r in records:
            counts[r.outcome.value] = counts.get(r.outcome.value, 0) + 1
        return counts

    @staticmethod
    def _count_by_severity(records: Iterable[AuditRecord]) -> dict[str, int]:
        counts: dict[str, int] = {}
        for r in records:
            counts[r.severity.value] = counts.get(r.severity.value, 0) + 1
        return counts


# --------------------------------------------------------------------------- #
# Global Store Instance
# --------------------------------------------------------------------------- #

_global_store: AuditTrailStore | None = None


def get_audit_store() -> AuditTrailStore:
    """Get the global audit trail store."""
    global _global_store
    if _global_store is None:
        _global_store = AuditTrailStore()
    return _global_store


def reset_audit_store() -> None:
    """Reset the global audit trail store (for testing)."""
    global _global_store
    _global_store = None


__all__ = [
    "AuditAction",
    "AuditSeverity",
    "AuditRecord",
    "AuditTrail",
    "AuditTrailBuilder",
    "AuditTrailStore",
    "get_audit_store",
    "reset_audit_store",
]