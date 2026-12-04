"""UKDA Part 14 — Knowledge Evolution Tracking (EPIC-UKDA).

The canonical knowledge base is not a static archive. Knowledge evolves through
amendment, supersession, deprecation, and correction. This module provides the
single authoritative implementation of knowledge evolution: every change to a
canonical object produces a new version with an explicit evolution record that
links the old state to the new state, the reason for change, and the authority
that approved it.

Evolution is governed by the lifecycle transition graph (Part 12) and the
Constitutional Execution Law (UCOS-CEL-0001):
- CEL-11: Every cycle elevates — evolution must produce new knowledge
- CEL-05: No subject is its own authority — evolution requires external ratification
- CEL-04: Mutation occurs only through the gateway — evolution follows the
  proposal → evidence → validation → verification → certification → registration
  → truth update sequence

The evolution record is itself a canonical knowledge object (kind=EVIDENCE) so it
participates in the same integrity, validation, and governance as all knowledge.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass, replace
from datetime import datetime
from enum import Enum
from typing import Any

from engine.knowledge.cko import CanonicalKnowledgeObject
from engine.knowledge.errors import KnowledgeValidationError
from engine.knowledge.model import KnowledgeKind, Lifecycle
from engine.uckp.canonical import content_hash


class EvolutionType(str, Enum):
    """The canonical types of knowledge evolution."""

    AMENDMENT = "amendment"           # Statement/rationale refinement, same scope
    SUPERSESSION = "supersession"     # Replaced by a new object (supersedes link)
    DEPRECATION = "deprecation"       # Marked deprecated, no replacement yet
    CORRECTION = "correction"         # Factual/error correction
    EXPANSION = "expansion"           # Scope broadened, new dependencies
    CONTRACTION = "contraction"       # Scope narrowed, dependencies removed
    RECLASSIFICATION = "reclassification"  # Kind/authority/universe changed
    MERGER = "merger"                 # Multiple objects merged into one
    SPLIT = "split"                   # One object split into multiple
    REVOCATION = "revocation"         # Authority withdrawn, archived


@dataclass(frozen=True, slots=True)
class EvolutionRecord:
    """A single, immutable record of a knowledge evolution event."""

    evolution_id: str
    subject_cko_id: str
    evolution_type: EvolutionType
    from_version: str
    to_version: str
    reason: str
    authority: str
    rationale: str
    changed_fields: tuple[str, ...]
    evidence_links: tuple[str, ...] = ()
    created: str = ""

    @classmethod
    def create(
        cls,
        *,
        subject_cko_id: str,
        evolution_type: EvolutionType,
        from_version: str,
        to_version: str,
        reason: str,
        authority: str,
        rationale: str,
        changed_fields: tuple[str, ...],
        evidence_links: tuple[str, ...] = (),
        created: str | None = None,
    ) -> EvolutionRecord:
        """Build an evolution record and seal it with a content hash."""
        if created is None:
            created = datetime.utcnow().isoformat() + "Z"

        core = {
            "subject_cko_id": subject_cko_id,
            "evolution_type": evolution_type.value,
            "from_version": from_version,
            "to_version": to_version,
            "reason": reason,
            "authority": authority,
            "rationale": rationale,
            "changed_fields": list(changed_fields),
            "evidence_links": list(evidence_links),
            "created": created,
        }
        evolution_id = content_hash(core)[:16]

        return cls(
            evolution_id=evolution_id,
            subject_cko_id=subject_cko_id,
            evolution_type=evolution_type,
            from_version=from_version,
            to_version=to_version,
            reason=reason,
            authority=authority,
            rationale=rationale,
            changed_fields=changed_fields,
            evidence_links=evidence_links,
            created=created,
        )

    def to_dict(self) -> dict[str, Any]:
        return {
            "evolution_id": self.evolution_id,
            "subject_cko_id": self.subject_cko_id,
            "evolution_type": self.evolution_type.value,
            "from_version": self.from_version,
            "to_version": self.to_version,
            "reason": self.reason,
            "authority": self.authority,
            "rationale": self.rationale,
            "changed_fields": list(self.changed_fields),
            "evidence_links": list(self.evidence_links),
            "created": self.created,
        }

    @classmethod
    def from_dict(cls, record: Mapping[str, Any]) -> EvolutionRecord:
        if not isinstance(record, Mapping):
            raise KnowledgeValidationError("evolution record must be an object")
        return cls(
            evolution_id=_require(record, "evolution_id", at="evolution"),
            subject_cko_id=_require(record, "subject_cko_id", at="evolution"),
            evolution_type=EvolutionType(_require(record, "evolution_type", at="evolution")),
            from_version=_require(record, "from_version", at="evolution"),
            to_version=_require(record, "to_version", at="evolution"),
            reason=_require(record, "reason", at="evolution"),
            authority=_require(record, "authority", at="evolution"),
            rationale=_require(record, "rationale", at="evolution"),
            changed_fields=tuple(_require(record, "changed_fields", at="evolution")),
            evidence_links=tuple(record.get("evidence_links") or []),
            created=record.get("created", ""),
        )

    def to_cko(self, universe: str = "evolution") -> CanonicalKnowledgeObject:
        """Project this evolution record as a canonical knowledge object (EVIDENCE kind)."""
        from engine.knowledge.model import KnowledgeAuthority

        return CanonicalKnowledgeObject.create(
            cko_id=f"evo-{self.evolution_id}",
            kind=KnowledgeKind.EVIDENCE,
            title=f"Evolution: {self.evolution_type.value} of {self.subject_cko_id}",
            statement=(
                f"{self.evolution_type.value.capitalize()} of {self.subject_cko_id} "
                f"from v{self.from_version} to v{self.to_version}: {self.reason}"
            ),
            universe=universe,
            authority=KnowledgeAuthority.ARCHITECTURAL,
            owner=self.authority,
            lifecycle=Lifecycle.OPERATIONAL,
            version="1.0.0",
            rationale=self.rationale,
            evidence=list(self.evidence_links),
            tags=("evolution", self.evolution_type.value, self.subject_cko_id),
            knowledge_links=(self.subject_cko_id,),
        )


@dataclass(frozen=True, slots=True)
class KnowledgeEvolution:
    """The complete evolution history for a single canonical knowledge object."""

    subject_cko_id: str
    records: tuple[EvolutionRecord, ...] = ()

    def add_record(self, record: EvolutionRecord) -> KnowledgeEvolution:
        """Return a new evolution history with the record appended."""
        if record.subject_cko_id != self.subject_cko_id:
            raise KnowledgeValidationError(
                "evolution record subject mismatch",
                field="subject_cko_id",
                at=self.subject_cko_id,
            )
        return KnowledgeEvolution(
            subject_cko_id=self.subject_cko_id,
            records=(*self.records, record),
        )

    def get_record(self, evolution_id: str) -> EvolutionRecord | None:
        for record in self.records:
            if record.evolution_id == evolution_id:
                return record
        return None

    def records_by_type(self, evolution_type: EvolutionType) -> tuple[EvolutionRecord, ...]:
        return tuple(r for r in self.records if r.evolution_type is evolution_type)

    def latest_version(self) -> str | None:
        if not self.records:
            return None
        return self.records[-1].to_version

    def to_dict(self) -> dict[str, Any]:
        return {
            "subject_cko_id": self.subject_cko_id,
            "records": [r.to_dict() for r in self.records],
        }


def _require(record: Mapping[str, Any], key: str, *, at: str) -> Any:
    if key not in record or record[key] is None:
        raise KnowledgeValidationError("required field missing", field=key, at=at)
    return record[key]


def evolve_knowledge_object(
    current: CanonicalKnowledgeObject,
    *,
    evolution_type: EvolutionType,
    new_version: str,
    reason: str,
    authority: str,
    rationale: str,
    changed_fields: tuple[str, ...],
    evidence_links: tuple[str, ...] = (),
    **field_updates: Any,
) -> tuple[CanonicalKnowledgeObject, EvolutionRecord]:
    """Evolve a canonical knowledge object to a new version.

    Returns the new CKO and the evolution record. The new CKO is sealed with
    a fresh content hash. The evolution record is itself a CKO (EVIDENCE kind).
    """
    # Validate lifecycle transition
    if current.lifecycle is Lifecycle.OPERATIONAL:
        if evolution_type not in (
            EvolutionType.AMENDMENT,
            EvolutionType.SUPERSESSION,
            EvolutionType.DEPRECATION,
            EvolutionType.CORRECTION,
            EvolutionType.EXPANSION,
            EvolutionType.CONTRACTION,
            EvolutionType.RECLASSIFICATION,
        ):
            raise KnowledgeValidationError(
                f"evolution type {evolution_type.value} not allowed from OPERATIONAL lifecycle",
                field="evolution_type",
                at=current.cko_id,
            )

    # Create evolution record
    evolution_record = EvolutionRecord.create(
        subject_cko_id=current.cko_id,
        evolution_type=evolution_type,
        from_version=current.version,
        to_version=new_version,
        reason=reason,
        authority=authority,
        rationale=rationale,
        changed_fields=changed_fields,
        evidence_links=evidence_links,
    )

    # Build new CKO with updated fields
    updated_fields = {
        "version": new_version,
        "updated": evolution_record.created,
        "lifecycle": _lifecycle_for_evolution(current.lifecycle, evolution_type),
        "supersedes": current.supersedes,
        "superseded_by": current.superseded_by,
    }

    if evolution_type is EvolutionType.SUPERSESSION:
        # The old object is superseded by the new one
        updated_fields["superseded_by"] = f"{current.cko_id}-v{new_version}"
    elif evolution_type is EvolutionType.DEPRECATION:
        updated_fields["lifecycle"] = Lifecycle.DEPRECATED

    # Apply field updates
    updated_fields.update(field_updates)

    new_cko = replace(current, **updated_fields, content_sha256="").sealed()

    return new_cko, evolution_record


def _lifecycle_for_evolution(current: Lifecycle, evolution_type: EvolutionType) -> Lifecycle:
    """Determine the lifecycle after an evolution."""
    if evolution_type is EvolutionType.DEPRECATION:
        return Lifecycle.DEPRECATED
    if evolution_type is EvolutionType.SUPERSESSION:
        return Lifecycle.SUPERSEDED
    if evolution_type is EvolutionType.REVOCATION:
        return Lifecycle.ARCHIVED
    return current


__all__ = [
    "EvolutionType",
    "EvolutionRecord",
    "KnowledgeEvolution",
    "evolve_knowledge_object",
]