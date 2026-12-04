"""UCOS-CEL-0001 Part 01 — the Constitutional Execution Law (Requirement 010).

Repository truth before this module existed
-------------------------------------------
The repository *contained* constitutional rules: ``00-CEP`` declares the execution,
validation, certification and ratification constitutions; ``00-CMG`` declares the
meta-governance constitution; ``engine.nucleus.law`` enforces one of them (ownership).
What no module supplied was the clause set that makes **execution itself** unlawful when
its preconditions are unproven. Ownership was enforced; sequencing, dependency closure,
authority closure, mutation discipline and state cleanliness were *followed*.

That difference is the whole of this package. A rule a human follows is a rule that can
be skipped in a hurry; a rule the repository enforces cannot be. This module supplies the
missing clauses and the invariants that measure them, and nothing else: it creates no
second ordering mechanism (that remains
:mod:`engine.foundation.composition.ordering`), no second identifier scheme (that remains
:mod:`engine.registry.universal.identity`), no second hash primitive (that remains
:mod:`engine.uckp.canonical`) and no second lifecycle (that remains
:mod:`engine.nucleus.lifecycle`, ``UCL-000001``).

Openness
--------
Clauses, invariants and acceptance criteria are **tuples of data**. A new constitutional
rule is one appended entry, not an edit to a function: no function in this package
branches on a specific clause id, subject, capability, owner or domain. That is what lets
the law grow without any prior determination changing meaning.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from engine.uckp.canonical import content_hash

#: The immutable identity of the constitutional execution law.
LAW_ID = "UCOS-CEL-0001"

#: Versioned so the law can be *extended* without any prior determination changing.
LAW_VERSION = "1.0.0"

#: The supreme clause. Every clause below elaborates it.
SUPREMACY_CLAUSE = (
    "Execution is a privilege granted by proof, never a default granted by silence. "
    "No artifact executes, mutates, registers or certifies until the repository has "
    "derived — not been told — that every dependency, authority, governance, identity, "
    "registration, certification, verification, traceability and evidence obligation "
    "bearing on it is closed. Where the proof is absent, the act is refused."
)


@dataclass(frozen=True, slots=True)
class Clause:
    """One clause of the constitutional execution law."""

    clause_id: str
    title: str
    statement: str
    refuses: str = ""
    realized_by: str = ""

    def to_dict(self) -> dict[str, Any]:
        return {
            "clause_id": self.clause_id,
            "title": self.title,
            "statement": self.statement,
            "refuses": self.refuses,
            "realized_by": self.realized_by,
        }


@dataclass(frozen=True, slots=True)
class Invariant:
    """A property an implementation must *prove* by measurement, not assert."""

    invariant_id: str
    name: str
    statement: str
    clause_id: str
    blocking: bool = True

    def to_dict(self) -> dict[str, Any]:
        return {
            "invariant_id": self.invariant_id,
            "name": self.name,
            "statement": self.statement,
            "clause_id": self.clause_id,
            "blocking": self.blocking,
        }


@dataclass(frozen=True, slots=True)
class AcceptanceCriterion:
    """One statement that must measure true before the system is complete.

    Held as data beside the law rather than in a checklist, so the question "is the
    constitutional execution system finished?" is answered by running a gate over the
    repository instead of by reading a document and agreeing with it.
    """

    criterion_id: str
    statement: str
    invariant_id: str

    def to_dict(self) -> dict[str, Any]:
        return {
            "criterion_id": self.criterion_id,
            "statement": self.statement,
            "invariant_id": self.invariant_id,
        }


#: The clauses of the constitutional execution law (DATA — extend by appending).
EXECUTION_CLAUSES: tuple[Clause, ...] = (
    Clause(
        "CEL-01",
        "Dependencies are discovered, never declared as an order",
        "Every executable artifact, capability, engine, registry, authority, governance "
        "object, knowledge object and constitutional object SHALL declare what it "
        "requires, and the repository SHALL derive the dependency graph from those "
        "declarations. A declared execution sequence is not a dependency and confers no "
        "execution right.",
        refuses="an execution whose dependency graph names an unregistered referent",
        realized_by="UCOS-CDG-000001",
    ),
    Clause(
        "CEL-02",
        "Execution order is derived by topological ordering",
        "Execution SHALL occur only in an order derived from the dependency graph by the "
        "single ordering authority. A caller SHALL NOT supply, override, hint at or "
        "partially constrain the order.",
        refuses="any execution request carrying a caller-supplied order",
        realized_by="UCOS-CEP-EXEC-000001",
    ),
    Clause(
        "CEL-03",
        "Legality is proven before execution, or execution is refused",
        "Every execution request SHALL prove dependency, governance, authority, identity, "
        "registry, certification, verification, traceability and evidence closure. There "
        "is no partial legality, no assumed legality and no trust-based legality: an "
        "unproven obligation is a refused request.",
        refuses="an execution over a subject with any unclosed obligation",
        realized_by="UCOS-CLE-000001",
    ),
    Clause(
        "CEL-04",
        "Mutation occurs only through the gateway",
        "Every mutation of repository truth SHALL execute the sequence proposal, "
        "evidence, validation, verification, certification, registration, truth update. "
        "A mutation that skips a stage does not apply — not partially, not provisionally, "
        "not pending review.",
        refuses="a truth update that did not discharge every gateway stage",
        realized_by="UCOS-CMG-EXEC-000001",
    ),
    Clause(
        "CEL-05",
        "No subject is its own authority",
        "Authority, certification and ownership relations SHALL be acyclic, and no "
        "subject SHALL certify, validate, verify or ratify itself. A subject that "
        "derives its own permission to exist has proven nothing.",
        refuses="a cycle in the authority, certification or ownership relation, and any "
        "self-attestation",
        realized_by="UCOS-CAG-000001",
    ),
    Clause(
        "CEL-06",
        "Replay runs to a deterministic fixed point",
        "Every mutation SHALL trigger recompute, revalidate, reverify, recertify, "
        "reregister and replay until two consecutive rounds are byte-identical. "
        "Certification against a state that has not converged is void.",
        refuses="a certification taken before the fixed point, and a run that does not "
        "converge within its declared bound",
        realized_by="UCOS-ARE-000001",
    ),
    Clause(
        "CEL-07",
        "Dirty state is not measurable",
        "Verification, certification, registration, measurement and governance SHALL "
        "read only constitutionally committed state. A reading taken while a mutation is "
        "open describes a state that never existed and is therefore not evidence.",
        refuses="any measurement, certification or registration taken against an open "
        "mutation or an unsealed state",
        realized_by="UCOS-DPE-000001",
    ),
    Clause(
        "CEL-08",
        "Reuse precedes creation",
        "Creation SHALL be permitted only after discovery, assimilation, search, reuse "
        "analysis and gap analysis prove that no canonical capability, owner, artifact or "
        "knowledge already covers the goal. Duplication is not inefficiency; it is a "
        "second truth.",
        refuses="a creation where a canonical owner, capability, artifact or knowledge "
        "already exists",
        realized_by="UCOS-RTAG-000001",
    ),
    Clause(
        "CEL-09",
        "Metadata is the licence to exist",
        "Every executable artifact SHALL declare its canonical owner, authorities, "
        "dependencies, constraints, inputs, outputs, registrations, certifications, and "
        "its validation, verification, replay, governance, evolution, lineage and "
        "traceability rules. Without complete metadata an artifact is not executable, not "
        "governable, not certifiable and not registerable.",
        refuses="an artifact missing any mandated metadata facet",
        realized_by="UCOS-CMM-000001",
    ),
    Clause(
        "CEL-10",
        "The system enforces; people do not follow",
        "Execution, dependency, registration, certification, governance, replay and "
        "evolution order SHALL each be derived by the repository. A rule whose only "
        "enforcement is a person remembering it is not a constitutional rule.",
        refuses="any ordering, sequencing or gating decision taken outside the derived plan",
        realized_by="UCOS-CEP-EXEC-000001",
    ),
    Clause(
        "CEL-11",
        "Every cycle elevates",
        "A completed constitutional cycle SHALL produce new knowledge, new evidence and a "
        "capability reading that does not regress, and that output SHALL be the input of "
        "the next cycle. A cycle that leaves the repository exactly as it found it has "
        "not run.",
        refuses="a cycle whose capability reading regresses against its predecessor",
        realized_by="UCOS-UACE-000001",
    ),
    Clause(
        "CEL-12",
        "Hard coding is architecturally forbidden",
        "No executable artifact SHALL contain literal values for domain concepts — country, "
        "currency, calendar, locale, text direction, category, brand, tenant, organisation, "
        "person, marketplace, store, industry, service, product, offering, subscription, "
        "contract — that are not derived from the canonical registry. A literal that encodes "
        "a domain concept is a second truth and refuses execution.",
        refuses="an artifact containing a literal domain concept not resolved from the registry",
        realized_by="UCOS-HCG-000001",
    ),
    Clause(
        "CEL-13",
        "Projection is the only derivation",
        "Every document, business object and reality artifact SHALL be derived from the "
        "registry by the projection engine. No artifact SHALL be authored directly, and no "
        "derived artifact SHALL be stored as a second source. A stored projection that "
        "diverges from the current registry state refuses execution.",
        refuses="a document or object not produced by the projection engine, or a stored "
        "projection that has drifted from the registry",
        realized_by="UCOS-PRJ-000001",
    ),
    Clause(
        "CEL-14",
        "Explainability is a precondition of execution",
        "Every execution request SHALL declare what it does, why it is permitted, which "
        "policy allows it, what evidence supports it, what confidence exists and what "
        "alternatives were evaluated. An execution that cannot answer these questions "
        "refuses to run.",
        refuses="an execution request missing any mandated explainability facet",
        realized_by="UCOS-EXP-000001",
    ),
    Clause(
        "CEL-15",
        "Configuration drives behaviour, code does not",
        "Behaviour SHALL be driven by metadata, ontologies, policies, rules, registries and "
        "configuration. Product-specific code that encodes business behaviour refuses "
        "execution. Launching, extending or changing the platform is configuration performable "
        "from the console or the API.",
        refuses="an artifact whose behaviour is encoded in product-specific logic rather "
        "than declared configuration",
        realized_by="UCOS-COC-000001",
    ),
    Clause(
        "CEL-16",
        "Authorities are independent and non-embedding",
        "No domain SHALL own another domain's concern — identity, geography, time, value, "
        "security, knowledge, intelligence, analytics or governance. A domain relates to "
        "others through declared contracts; it does not embed their data or logic. A place "
        "stores no currency, a store stores no country, a calendar stores no locale.",
        refuses="a domain artifact that embeds another domain's primitive or schema type",
        realized_by="UCOS-IAU-000001",
    ),
    Clause(
        "CEL-17",
        "Generated artifacts are the only artifacts",
        "Everything SHALL be generated from declarations: data models, APIs, interfaces, "
        "workflows, state machines, reports, dashboards, permissions, integrations, "
        "documentation, SDKs and tests. A hand-written artifact that could have been "
        "generated refuses execution. One generated API serves everyone.",
        refuses="a hand-written artifact for which a generator exists and is current",
        realized_by="UCOS-GEN-000001",
    ),
    Clause(
        "CEL-18",
        "Registry is the licence to exist",
        "Every executable artifact SHALL be registered, describable and searchable. If it "
        "exists it is in the registry. An unregistered artifact refuses execution. "
        "Discovery, description and search are not optional capabilities.",
        refuses="an executable artifact not present in the canonical registry",
        realized_by="UCOS-REG-000001",
    ),
    Clause(
        "CEL-19",
        "Extensibility is by registration, never redesign",
        "Every domain SHALL be complete from zero to infinite and assume no Earth, country, "
        "calendar, value unit, language or text direction. New kinds, places, categories "
        "and domains arrive by registration and configuration only. A concept that requires "
        "code change to exist refuses execution.",
        refuses="a domain or concept that cannot be added solely through registration",
        realized_by="UCOS-EXT-000001",
    ),
    Clause(
        "CEL-20",
        "Technology is an adapter, never a dependency",
        "Nothing SHALL depend on a vendor, database, cloud or framework. Each is an adapter "
        "chosen by configuration, per domain or per tenant. An artifact that names a "
        "vendor, database or driver outside the adapter layer refuses execution.",
        refuses="an artifact outside the adapter layer naming a vendor, database or driver",
        realized_by="UCOS-TAD-000001",
    ),
    Clause(
        "CEL-21",
        "Context resolves down, never up",
        "Configuring a place SHALL project what applies there — expression, value units, "
        "tax, compliance, catalogue, pricing — inherited down the place hierarchies. "
        "A setting at a subdivision applies there and below, never above. A resolution "
        "that reaches upward in the hierarchy refuses execution.",
        refuses="a context resolution that reads from a parent or ancestor instead of the "
        "nearest applicable override",
        realized_by="UCOS-CTX-000001",
    ),
)


#: The invariants the enforcement layer must *measure*. Zero-tolerance by construction.
EXECUTION_INVARIANTS: tuple[Invariant, ...] = (
    Invariant(
        "CEL-INV-01",
        "artifacts_without_complete_metadata",
        "The count of artifacts missing a mandated metadata facet is zero.",
        "CEL-09",
    ),
    Invariant(
        "CEL-INV-02",
        "unknown_referents",
        "The count of declared referents naming an unregistered subject is zero.",
        "CEL-01",
    ),
    Invariant(
        "CEL-INV-03",
        "dependency_cycles",
        "The count of subjects lying on a cycle in the dependency relation is zero.",
        "CEL-01",
    ),
    Invariant(
        "CEL-INV-04",
        "authority_cycles",
        "The count of subjects lying on a cycle in the authority relation is zero.",
        "CEL-05",
    ),
    Invariant(
        "CEL-INV-05",
        "certification_cycles",
        "The count of subjects lying on a cycle in the certification relation is zero.",
        "CEL-05",
    ),
    Invariant(
        "CEL-INV-06",
        "ownership_cycles",
        "The count of subjects lying on a cycle in the ownership relation is zero.",
        "CEL-05",
    ),
    Invariant(
        "CEL-INV-07",
        "self_attestations",
        "The count of subjects that certify, validate, verify or ratify themselves is zero.",
        "CEL-05",
    ),
    Invariant(
        "CEL-INV-08",
        "illegal_subjects",
        "The count of subjects that fail any legality proof is zero.",
        "CEL-03",
    ),
    Invariant(
        "CEL-INV-09",
        "unplaceable_subjects",
        "The count of subjects the derived execution order could not place is zero.",
        "CEL-02",
    ),
    Invariant(
        "CEL-INV-10",
        "duplicate_capabilities",
        "The count of capabilities declared as an output by more than one subject is zero.",
        "CEL-08",
    ),
    Invariant(
        "CEL-INV-11",
        "duplicate_owners",
        "The count of subjects resolving to more than one canonical owner is zero.",
        "CEL-08",
    ),
    Invariant(
        "CEL-INV-12",
        "subjects_without_identifier",
        "The count of subjects lacking a well-formed universal identifier is zero.",
        "CEL-03",
    ),
    Invariant(
        "CEL-INV-13",
        "hard_coded_literals",
        "The count of artifacts containing literal domain concepts not resolved from the registry is zero.",
        "CEL-12",
    ),
    Invariant(
        "CEL-INV-14",
        "unprojected_artifacts",
        "The count of documents or objects not produced by the projection engine, or that have drifted from the registry, is zero.",
        "CEL-13",
    ),
    Invariant(
        "CEL-INV-15",
        "unexplainable_executions",
        "The count of execution requests missing any mandated explainability facet is zero.",
        "CEL-14",
    ),
    Invariant(
        "CEL-INV-16",
        "behaviour_in_code",
        "The count of artifacts whose behaviour is encoded in product-specific logic rather than declared configuration is zero.",
        "CEL-15",
    ),
    Invariant(
        "CEL-INV-17",
        "embedded_authorities",
        "The count of domain artifacts that embed another domain's primitive or schema type is zero.",
        "CEL-16",
    ),
    Invariant(
        "CEL-INV-18",
        "hand_written_generatable",
        "The count of hand-written artifacts for which a generator exists and is current is zero.",
        "CEL-17",
    ),
    Invariant(
        "CEL-INV-19",
        "unregistered_executables",
        "The count of executable artifacts not present in the canonical registry is zero.",
        "CEL-18",
    ),
    Invariant(
        "CEL-INV-20",
        "code_change_required",
        "The count of domains or concepts that cannot be added solely through registration is zero.",
        "CEL-19",
    ),
    Invariant(
        "CEL-INV-21",
        "vendor_dependencies_outside_adapter",
        "The count of artifacts outside the adapter layer naming a vendor, database or driver is zero.",
        "CEL-20",
    ),
    Invariant(
        "CEL-INV-22",
        "upward_context_resolution",
        "The count of context resolutions that read from a parent or ancestor instead of the nearest applicable override is zero.",
        "CEL-21",
    ),
)


#: The acceptance criteria of Requirement 011, each bound to the invariant that measures
#: it. A criterion with no measuring invariant would be prose, so every entry names one.
ACCEPTANCE_CRITERIA: tuple[AcceptanceCriterion, ...] = (
    AcceptanceCriterion(
        "AC-CEL-01",
        "A capability cannot execute unless its dependencies are complete.",
        "CEL-INV-02",
    ),
    AcceptanceCriterion(
        "AC-CEL-02",
        "A registry cannot update unless governance is complete.",
        "CEL-INV-08",
    ),
    AcceptanceCriterion(
        "AC-CEL-03",
        "A certification cannot occur unless authority is complete.",
        "CEL-INV-08",
    ),
    AcceptanceCriterion(
        "AC-CEL-04",
        "A mutation cannot occur unless verification is complete.",
        "CEL-INV-08",
    ),
    AcceptanceCriterion(
        "AC-CEL-05",
        "A replay cannot stop until a deterministic fixed point is achieved.",
        "CEL-INV-08",
    ),
    AcceptanceCriterion(
        "AC-CEL-06",
        "An artifact cannot exist without canonical ownership.",
        "CEL-INV-01",
    ),
    AcceptanceCriterion(
        "AC-CEL-07",
        "An executable cannot run without constitutional metadata.",
        "CEL-INV-01",
    ),
    AcceptanceCriterion(
        "AC-CEL-08",
        "A capability cannot be created if a canonical capability already exists.",
        "CEL-INV-10",
    ),
    AcceptanceCriterion(
        "AC-CEL-09",
        "A governance action cannot execute without constitutional authority.",
        "CEL-INV-04",
    ),
    AcceptanceCriterion(
        "AC-CEL-10",
        "A constitutional violation cannot be hidden.",
        "CEL-INV-08",
    ),
    AcceptanceCriterion(
        "AC-CEL-11",
        "A dependency cannot be skipped.",
        "CEL-INV-03",
    ),
    AcceptanceCriterion(
        "AC-CEL-12",
        "An execution order cannot be manually overridden.",
        "CEL-INV-09",
    ),
    AcceptanceCriterion(
        "AC-CEL-13",
        "A circular authority cannot be certified.",
        "CEL-INV-05",
    ),
    AcceptanceCriterion(
        "AC-CEL-14",
        "A dirty state cannot be measured.",
        "CEL-INV-08",
    ),
    AcceptanceCriterion(
        "AC-CEL-15",
        "An unverifiable state cannot be certified.",
        "CEL-INV-12",
    ),
    AcceptanceCriterion(
        "AC-CEL-16",
        "A trust-based decision cannot be accepted.",
        "CEL-INV-07",
    ),
    AcceptanceCriterion(
        "AC-CEL-17",
        "A hard-coded domain literal cannot execute.",
        "CEL-INV-13",
    ),
    AcceptanceCriterion(
        "AC-CEL-18",
        "An unprojected artifact cannot be treated as truth.",
        "CEL-INV-14",
    ),
    AcceptanceCriterion(
        "AC-CEL-19",
        "An unexplainable execution cannot run.",
        "CEL-INV-15",
    ),
    AcceptanceCriterion(
        "AC-CEL-20",
        "Behaviour encoded in code rather than configuration cannot execute.",
        "CEL-INV-16",
    ),
    AcceptanceCriterion(
        "AC-CEL-21",
        "An artifact embedding another domain's primitive cannot execute.",
        "CEL-INV-17",
    ),
    AcceptanceCriterion(
        "AC-CEL-22",
        "A hand-written artifact with a current generator cannot execute.",
        "CEL-INV-18",
    ),
    AcceptanceCriterion(
        "AC-CEL-23",
        "An unregistered executable cannot run.",
        "CEL-INV-19",
    ),
    AcceptanceCriterion(
        "AC-CEL-24",
        "A domain requiring code change to extend cannot be added.",
        "CEL-INV-20",
    ),
    AcceptanceCriterion(
        "AC-CEL-25",
        "A vendor dependency outside the adapter layer cannot execute.",
        "CEL-INV-21",
    ),
    AcceptanceCriterion(
        "AC-CEL-26",
        "A context resolution that reaches upward cannot execute.",
        "CEL-INV-22",
    ),
)


def clause(clause_id: str) -> Clause:
    """Return the clause with ``clause_id`` or fail closed."""
    for item in EXECUTION_CLAUSES:
        if item.clause_id == clause_id:
            return item
    from engine.constitution.errors import ConstitutionalError

    raise ConstitutionalError(
        "no such execution clause",
        clause_id=clause_id,
        allowed=[c.clause_id for c in EXECUTION_CLAUSES],
    )


def invariant(invariant_id: str) -> Invariant:
    """Return the invariant with ``invariant_id`` or fail closed."""
    for item in EXECUTION_INVARIANTS:
        if item.invariant_id == invariant_id:
            return item
    from engine.constitution.errors import ConstitutionalError

    raise ConstitutionalError(
        "no such execution invariant",
        invariant_id=invariant_id,
        allowed=[i.invariant_id for i in EXECUTION_INVARIANTS],
    )


def blocking_invariant_ids() -> tuple[str, ...]:
    """The identifiers of every invariant whose violation refuses the act, ordered."""
    return tuple(sorted(i.invariant_id for i in EXECUTION_INVARIANTS if i.blocking))


def to_document() -> dict[str, Any]:
    """The whole law as a deterministic, machine-readable document."""
    return {
        "schema": "ucos-constitutional-execution-law",
        "law_id": LAW_ID,
        "version": LAW_VERSION,
        "supremacy_clause": SUPREMACY_CLAUSE,
        "clauses": [c.to_dict() for c in EXECUTION_CLAUSES],
        "invariants": [i.to_dict() for i in EXECUTION_INVARIANTS],
        "acceptance_criteria": [a.to_dict() for a in ACCEPTANCE_CRITERIA],
        "closed_set": False,
    }


def digest() -> str:
    """The content digest of the law, computed with the one canonical primitive."""
    return content_hash(to_document())


__all__ = [
    "ACCEPTANCE_CRITERIA",
    "EXECUTION_CLAUSES",
    "EXECUTION_INVARIANTS",
    "LAW_ID",
    "LAW_VERSION",
    "SUPREMACY_CLAUSE",
    "AcceptanceCriterion",
    "Clause",
    "Invariant",
    "blocking_invariant_ids",
    "clause",
    "digest",
    "invariant",
    "to_document",
]
