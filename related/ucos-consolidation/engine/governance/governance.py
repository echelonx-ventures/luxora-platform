"""UCOS-CEL-0001 — Governance Principles Engine.

The 5 core governance principles distilled from the Constitutional Execution Law (21 clauses)
and the Universal Marketplace Governance Laws (15 principles). These are the invariant
principles that the governance engine enforces across all domains.

Each principle is a first-class, machine-enforceable rule with:
- A stable identifier (GP-01 through GP-05)
- A normative statement
- Measurable invariants
- Enforcement hooks
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Callable, Iterable

from engine.uckp.canonical import content_hash

#: The immutable identity of the governance principles set.
PRINCIPLES_ID = "UCOS-GOV-PRINCIPLES-001"
PRINCIPLES_VERSION = "1.0.0"

#: The supreme governance principle. Every principle below elaborates it.
SUPREMACY_PRINCIPLE = (
    "Governance is the execution of constitutional proof, never the delegation of "
    "authority to silence. No decision binds, no artifact executes, no mutation applies "
    "until the repository has derived — not been told — that every governance obligation "
    "bearing on it is closed. Where the proof is absent, the act is refused."
)


@dataclass(frozen=True, slots=True)
class GovernancePrinciple:
    """One governance principle with its measurable invariants."""

    principle_id: str
    name: str
    statement: str
    invariants: tuple[str, ...]  # Invariant IDs that measure this principle
    refuses: str
    realized_by: str
    clause_refs: tuple[str, ...]  # CEL clause IDs this principle derives from

    def to_dict(self) -> dict[str, Any]:
        return {
            "principle_id": self.principle_id,
            "name": self.name,
            "statement": self.statement,
            "invariants": list(self.invariants),
            "refuses": self.refuses,
            "realized_by": self.realized_by,
            "clause_refs": list(self.clause_refs),
        }


# --------------------------------------------------------------------------- #
# The 5 Core Governance Principles
# --------------------------------------------------------------------------- #

GOVERNANCE_PRINCIPLES: tuple[GovernancePrinciple, ...] = (
    GovernancePrinciple(
        principle_id="GP-01",
        name="Proof Before Execution",
        statement=(
            "Every execution, mutation, registration, and certification SHALL prove "
            "closure of all obligations — dependency, governance, authority, identity, "
            "registry, certification, verification, traceability, and evidence — before "
            "proceeding. There is no partial proof, no assumed proof, and no trust-based "
            "proof: an unproven obligation is a refused request."
        ),
        invariants=(
            "CEL-INV-02",  # unknown_referents
            "CEL-INV-03",  # dependency_cycles
            "CEL-INV-04",  # authority_cycles
            "CEL-INV-05",  # certification_cycles
            "CEL-INV-06",  # ownership_cycles
            "CEL-INV-07",  # self_attestations
            "CEL-INV-08",  # illegal_subjects
            "CEL-INV-09",  # unplaceable_subjects
        ),
        refuses="any execution over a subject with any unclosed obligation",
        realized_by="UCOS-CLE-000001",
        clause_refs=("CEL-01", "CEL-02", "CEL-03"),
    ),
    GovernancePrinciple(
        principle_id="GP-02",
        name="Canonical Authority & Provenance",
        statement=(
            "Every artifact, capability, domain, and decision SHALL declare its canonical "
            "owner, authorities, dependencies, constraints, inputs, outputs, registrations, "
            "certifications, and its validation, verification, replay, governance, evolution, "
            "lineage and traceability rules. Authority, certification and ownership relations "
            "SHALL be acyclic, and no subject SHALL certify, validate, verify or ratify itself. "
            "Actor, authority, source, time, reason, version and evidence are recorded for "
            "consequential changes and decisions."
        ),
        invariants=(
            "CEL-INV-01",  # artifacts_without_complete_metadata
            "CEL-INV-04",  # authority_cycles
            "CEL-INV-05",  # certification_cycles
            "CEL-INV-06",  # ownership_cycles
            "CEL-INV-07",  # self_attestations
            "CEL-INV-12",  # subjects_without_identifier
        ),
        refuses="a cycle in the authority, certification or ownership relation, any "
                 "self-attestation, or an artifact missing mandated metadata",
        realized_by="UCOS-CAG-000001 / UCOS-CMM-000001",
        clause_refs=("CEL-05", "CEL-09"),
    ),
    GovernancePrinciple(
        principle_id="GP-03",
        name="Reuse Before Creation",
        statement=(
            "Creation SHALL be permitted only after discovery, assimilation, search, reuse "
            "analysis and gap analysis prove that no canonical capability, owner, artifact or "
            "knowledge already covers the goal. Duplication is not inefficiency; it is a "
            "second truth. Duplicate capabilities, owners, and artifacts are detected and "
            "resolved through merge, delegation, retirement, or documented bounded "
            "specialization."
        ),
        invariants=(
            "CEL-INV-10",  # duplicate_capabilities
            "CEL-INV-11",  # duplicate_owners
            "CEL-INV-18",  # hand_written_generatable
        ),
        refuses="a creation where a canonical owner, capability, artifact or knowledge "
                 "already exists, or a hand-written artifact for which a generator exists",
        realized_by="UCOS-RTAG-000001 / UCOS-GEN-000001",
        clause_refs=("CEL-08", "CEL-17"),
    ),
    GovernancePrinciple(
        principle_id="GP-04",
        name="Configuration Over Code",
        statement=(
            "Behaviour SHALL be driven by metadata, ontologies, policies, rules, registries "
            "and configuration. Product-specific code that encodes business behaviour refuses "
            "execution. No executable artifact SHALL contain literal values for domain concepts "
            "— country, currency, calendar, locale, text direction, category, brand, tenant, "
            "organisation, person, marketplace, store, industry, service, product, offering, "
            "subscription, contract — that are not derived from the canonical registry. "
            "Launching, extending or changing the platform is configuration performable from "
            "the console or the API."
        ),
        invariants=(
            "CEL-INV-13",  # hard_coded_literals
            "CEL-INV-16",  # behaviour_in_code
        ),
        refuses="an artifact containing a literal domain concept not resolved from the "
                 "registry, or an artifact whose behaviour is encoded in product-specific "
                 "logic rather than declared configuration",
        realized_by="UCOS-HCG-000001 / UCOS-COC-000001",
        clause_refs=("CEL-12", "CEL-15"),
    ),
    GovernancePrinciple(
        principle_id="GP-05",
        name="Registry Is The Licence To Exist",
        statement=(
            "Every executable artifact SHALL be registered, describable and searchable. If it "
            "exists it is in the registry. An unregistered artifact refuses execution. "
            "Discovery, description and search are not optional capabilities. "
            "Extensibility is by registration, never redesign — every domain SHALL be complete "
            "from zero to infinite and assume no Earth, country, calendar, value unit, "
            "language or text direction. New kinds, places, categories and domains arrive by "
            "registration and configuration only. A concept that requires code change to exist "
            "refuses execution. Technology is an adapter, never a dependency."
        ),
        invariants=(
            "CEL-INV-19",  # unregistered_executables
            "CEL-INV-20",  # code_change_required
            "CEL-INV-21",  # vendor_dependencies_outside_adapter
        ),
        refuses="an executable artifact not present in the canonical registry, a domain or "
                 "concept that cannot be added solely through registration, or an artifact "
                 "outside the adapter layer naming a vendor, database or driver",
        realized_by="UCOS-REG-000001 / UCOS-EXT-000001 / UCOS-TAD-000001",
        clause_refs=("CEL-18", "CEL-19", "CEL-20"),
    ),
)


# --------------------------------------------------------------------------- #
# Invariant Registry
# --------------------------------------------------------------------------- #

@dataclass(frozen=True, slots=True)
class Invariant:
    """A measurable governance invariant from the Constitutional Execution Law."""

    invariant_id: str
    name: str
    statement: str
    principle_refs: tuple[str, ...]  # Principles this invariant measures
    clause_id: str = ""  # CEL clause this invariant derives from
    blocking: bool = True  # Whether failure blocks governance

    def to_dict(self) -> dict[str, Any]:
        return {
            "invariant_id": self.invariant_id,
            "name": self.name,
            "statement": self.statement,
            "principle_refs": list(self.principle_refs),
            "clause_id": self.clause_id,
            "blocking": self.blocking,
        }


INVARIANTS: dict[str, Invariant] = {
    "CEL-INV-01": Invariant(
        invariant_id="CEL-INV-01",
        name="Artifacts Without Complete Metadata",
        statement="Every artifact shall declare canonical owner, authorities, dependencies, constraints, inputs, outputs, registrations, certifications, and traceability rules.",
        principle_refs=("GP-02",),
        clause_id="CEL-05",
    ),
    "CEL-INV-02": Invariant(
        invariant_id="CEL-INV-02",
        name="Unknown Referents",
        statement="Every dependency reference shall resolve to a registered, canonical artifact.",
        principle_refs=("GP-01",),
        clause_id="CEL-02",
    ),
    "CEL-INV-03": Invariant(
        invariant_id="CEL-INV-03",
        name="Dependency Cycles",
        statement="The dependency graph shall be acyclic.",
        principle_refs=("GP-01",),
        clause_id="CEL-03",
    ),
    "CEL-INV-04": Invariant(
        invariant_id="CEL-INV-04",
        name="Authority Cycles",
        statement="The authority graph shall be acyclic.",
        principle_refs=("GP-01", "GP-02"),
        clause_id="CEL-09",
    ),
    "CEL-INV-05": Invariant(
        invariant_id="CEL-INV-05",
        name="Certification Cycles",
        statement="The certification graph shall be acyclic.",
        principle_refs=("GP-01", "GP-02"),
        clause_id="CEL-09",
    ),
    "CEL-INV-06": Invariant(
        invariant_id="CEL-INV-06",
        name="Ownership Cycles",
        statement="The ownership graph shall be acyclic.",
        principle_refs=("GP-01", "GP-02"),
        clause_id="CEL-09",
    ),
    "CEL-INV-07": Invariant(
        invariant_id="CEL-INV-07",
        name="Self-Attestations",
        statement="No subject shall certify, validate, verify, or ratify itself.",
        principle_refs=("GP-01", "GP-02"),
        clause_id="CEL-09",
    ),
    "CEL-INV-08": Invariant(
        invariant_id="CEL-INV-08",
        name="Illegal Subjects",
        statement="Every subject shall be placeable in the canonical ontology.",
        principle_refs=("GP-01",),
        clause_id="CEL-03",
    ),
    "CEL-INV-09": Invariant(
        invariant_id="CEL-INV-09",
        name="Unplaceable Subjects",
        statement="Every subject shall have a valid placement in the type system.",
        principle_refs=("GP-01",),
        clause_id="CEL-03",
    ),
    "CEL-INV-10": Invariant(
        invariant_id="CEL-INV-10",
        name="Duplicate Capabilities",
        statement="No two registered capabilities shall declare the same canonical capability.",
        principle_refs=("GP-03",),
        clause_id="CEL-08",
    ),
    "CEL-INV-11": Invariant(
        invariant_id="CEL-INV-11",
        name="Duplicate Owners",
        statement="No two registered owners shall declare the same canonical owner.",
        principle_refs=("GP-03",),
        clause_id="CEL-08",
    ),
    "CEL-INV-12": Invariant(
        invariant_id="CEL-INV-12",
        name="Subjects Without Identifier",
        statement="Every subject shall have a deterministic, content-addressed identifier.",
        principle_refs=("GP-02",),
        clause_id="CEL-05",
    ),
    "CEL-INV-13": Invariant(
        invariant_id="CEL-INV-13",
        name="Hard-Coded Literals",
        statement="No executable artifact shall contain literal values for domain concepts not derived from the canonical registry.",
        principle_refs=("GP-04",),
        clause_id="CEL-12",
    ),
    "CEL-INV-16": Invariant(
        invariant_id="CEL-INV-16",
        name="Behavior In Code",
        statement="No artifact shall encode business behavior in product-specific logic; all behavior shall be declared configuration.",
        principle_refs=("GP-04",),
        clause_id="CEL-15",
    ),
    "CEL-INV-18": Invariant(
        invariant_id="CEL-INV-18",
        name="Hand-Written Generatable Artifacts",
        statement="No artifact shall be hand-written where a canonical generator exists for its type.",
        principle_refs=("GP-03",),
        clause_id="CEL-17",
    ),
    "CEL-INV-19": Invariant(
        invariant_id="CEL-INV-19",
        name="Unregistered Executables",
        statement="Every executable artifact shall be present in the canonical registry.",
        principle_refs=("GP-05",),
        clause_id="CEL-18",
    ),
    "CEL-INV-20": Invariant(
        invariant_id="CEL-INV-20",
        name="Code Change Required",
        statement="No domain or concept shall require code change to be added; all extensibility is by registration.",
        principle_refs=("GP-05",),
    ),
    "CEL-INV-21": Invariant(
        invariant_id="CEL-INV-21",
        name="Vendor Dependencies Outside Adapter",
        statement="No artifact outside the adapter layer shall name a vendor, database, or driver.",
        principle_refs=("GP-05",),
    ),
}


def invariant(invariant_id: str) -> Invariant:
    """Look up an invariant by ID."""
    if invariant_id not in INVARIANTS:
        raise KeyError(f"Unknown invariant: {invariant_id}")
    return INVARIANTS[invariant_id]


# --------------------------------------------------------------------------- #
# Principle Evaluation
# --------------------------------------------------------------------------- #

@dataclass(frozen=True, slots=True)
class PrincipleEvaluation:
    """The result of evaluating one governance principle against the repository."""

    principle_id: str
    principle_name: str
    passed: bool
    invariant_results: dict[str, bool]  # invariant_id -> passed
    violations: tuple[str, ...]  # invariant_ids that failed
    evidence: dict[str, Any]

    def to_dict(self) -> dict[str, Any]:
        return {
            "principle_id": self.principle_id,
            "principle_name": self.principle_name,
            "passed": self.passed,
            "invariant_results": self.invariant_results,
            "violations": list(self.violations),
            "evidence": self.evidence,
        }


@dataclass(frozen=True, slots=True)
class GovernanceReport:
    """Complete governance evaluation report for the repository."""

    repository_id: str
    timestamp: str
    principles: tuple[PrincipleEvaluation, ...]
    overall_passed: bool
    total_violations: int
    report_sha256: str

    def to_dict(self) -> dict[str, Any]:
        return {
            "repository_id": self.repository_id,
            "timestamp": self.timestamp,
            "principles": [p.to_dict() for p in self.principles],
            "overall_passed": self.overall_passed,
            "total_violations": self.total_violations,
            "report_sha256": self.report_sha256,
        }


def evaluate_principle(
    principle: GovernancePrinciple,
    invariant_checker: Callable[[str], bool],
    evidence_collector: Callable[[str], Any] | None = None,
) -> PrincipleEvaluation:
    """Evaluate one governance principle by checking its invariants.

    Args:
        principle: The principle to evaluate
        invariant_checker: Function that returns True if invariant passes
        evidence_collector: Optional function to collect evidence per invariant
    """
    invariant_results: dict[str, bool] = {}
    violations: list[str] = []
    evidence: dict[str, Any] = {}

    for invariant_id in principle.invariants:
        passed = invariant_checker(invariant_id)
        invariant_results[invariant_id] = passed
        if not passed:
            violations.append(invariant_id)
        if evidence_collector:
            evidence[invariant_id] = evidence_collector(invariant_id)

    passed = len(violations) == 0

    return PrincipleEvaluation(
        principle_id=principle.principle_id,
        principle_name=principle.name,
        passed=passed,
        invariant_results=invariant_results,
        violations=tuple(violations),
        evidence=evidence,
    )


def evaluate_all_principles(
    repository_id: str,
    invariant_checker: Callable[[str], bool],
    evidence_collector: Callable[[str], Any] | None = None,
    *,
    timestamp: str | None = None,
) -> GovernanceReport:
    """Evaluate all 5 governance principles for a repository."""
    from datetime import datetime, timezone

    ts = timestamp or datetime.now(timezone.utc).isoformat()

    principles = tuple(
        evaluate_principle(p, invariant_checker, evidence_collector)
        for p in GOVERNANCE_PRINCIPLES
    )

    overall_passed = all(p.passed for p in principles)
    total_violations = sum(len(p.violations) for p in principles)

    report = GovernanceReport(
        repository_id=repository_id,
        timestamp=ts,
        principles=principles,
        overall_passed=overall_passed,
        total_violations=total_violations,
        report_sha256="",  # placeholder
    )

    # Compute content hash
    report_dict = report.to_dict()
    report_dict.pop("report_sha256", None)
    final_report = GovernanceReport(
        repository_id=repository_id,
        timestamp=ts,
        principles=principles,
        overall_passed=overall_passed,
        total_violations=total_violations,
        report_sha256=content_hash(report_dict),
    )

    return final_report


# --------------------------------------------------------------------------- #
# Principle Registry
# --------------------------------------------------------------------------- #

_PRINCIPLE_REGISTRY: dict[str, GovernancePrinciple] = {
    p.principle_id: p for p in GOVERNANCE_PRINCIPLES
}


def get_principle(principle_id: str) -> GovernancePrinciple:
    """Get a governance principle by ID, or fail closed."""
    if principle_id not in _PRINCIPLE_REGISTRY:
        from engine.constitution.errors import ConstitutionalError
        raise ConstitutionalError(
            "no such governance principle",
            principle_id=principle_id,
            allowed=list(_PRINCIPLE_REGISTRY.keys()),
        )
    return _PRINCIPLE_REGISTRY[principle_id]


def all_principles() -> tuple[GovernancePrinciple, ...]:
    """Return all governance principles in stable order."""
    return GOVERNANCE_PRINCIPLES


def principle_ids() -> tuple[str, ...]:
    """Return all principle IDs in stable order."""
    return tuple(p.principle_id for p in GOVERNANCE_PRINCIPLES)


def to_document() -> dict[str, Any]:
    """The governance principles as a deterministic, machine-readable document."""
    return {
        "schema": "ucos-governance-principles",
        "principles_id": PRINCIPLES_ID,
        "version": PRINCIPLES_VERSION,
        "supremacy_principle": SUPREMACY_PRINCIPLE,
        "principles": [p.to_dict() for p in GOVERNANCE_PRINCIPLES],
        "closed_set": False,
    }


def digest() -> str:
    """The content digest of the principles, computed with the one canonical primitive."""
    return content_hash(to_document())


__all__ = [
    "PRINCIPLES_ID",
    "PRINCIPLES_VERSION",
    "SUPREMACY_PRINCIPLE",
    "GovernancePrinciple",
    "GOVERNANCE_PRINCIPLES",
    "PrincipleEvaluation",
    "GovernanceReport",
    "evaluate_principle",
    "evaluate_all_principles",
    "get_principle",
    "all_principles",
    "principle_ids",
    "to_document",
    "digest",
]