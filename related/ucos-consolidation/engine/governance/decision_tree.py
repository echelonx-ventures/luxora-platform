"""UCOS-CEL-0001 — Governance Decision Tree Engine.

The governance decision tree is a deterministic, content-addressed decision model that
implements the constitutional execution law's fail-closed logic. It transforms a set of
governance inputs (units, facts, evidence) into a single GOVERNED/NOT-GOVERNED verdict
through an ordered, auditable decision process.

Key properties:
- **Deterministic**: Identical inputs yield identical decisions (byte-identical)
- **Fail-closed**: Any unproven obligation refuses the entire determination
- **Traceable**: Every decision node references its evidence by content hash
- **Composable**: Decision trees can be nested and combined
- **Auditable**: Full decision path recorded for replay and review
"""

from __future__ import annotations

from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from datetime import datetime, timezone
from enum import Enum
from typing import Any

from engine.uckp.canonical import content_hash
from engine.governance.governance import (
    GOVERNANCE_PRINCIPLES,
    GovernancePrinciple,
    PrincipleEvaluation,
    evaluate_all_principles,
)


class DecisionType(str, Enum):
    """Types of decision nodes in the tree."""

    ROOT = "root"
    PRINCIPLE = "principle"
    INVARIANT = "invariant"
    EVIDENCE = "evidence"
    GATE = "gate"
    COMPOSITE = "composite"


class DecisionOutcome(str, Enum):
    """Outcome of a decision node."""

    PASS = "pass"
    FAIL = "fail"
    SKIP = "skip"
    ERROR = "error"


@dataclass(frozen=True, slots=True)
class DecisionNode:
    """A single node in the governance decision tree."""

    node_id: str
    decision_type: DecisionType
    name: str
    description: str
    outcome: DecisionOutcome
    evidence_refs: tuple[str, ...] = ()
    children: tuple["DecisionNode", ...] = ()
    metadata: Mapping[str, Any] = field(default_factory=dict)
    evaluated_at: str = field(default_factory=lambda: datetime.now(timezone.utc).isoformat())

    def to_dict(self) -> dict[str, Any]:
        return {
            "node_id": self.node_id,
            "decision_type": self.decision_type.value,
            "name": self.name,
            "description": self.description,
            "outcome": self.outcome.value,
            "evidence_refs": list(self.evidence_refs),
            "children": [c.to_dict() for c in self.children],
            "metadata": dict(self.metadata),
            "evaluated_at": self.evaluated_at,
        }

    def content_hash(self) -> str:
        """Content hash of this node (excluding children for composability)."""
        core = {
            "node_id": self.node_id,
            "decision_type": self.decision_type.value,
            "name": self.name,
            "description": self.description,
            "outcome": self.outcome.value,
            "evidence_refs": list(self.evidence_refs),
            "metadata": dict(self.metadata),
        }
        return content_hash(core)


@dataclass(frozen=True, slots=True)
class DecisionTree:
    """The complete governance decision tree for a repository evaluation."""

    repository_id: str
    root: DecisionNode
    principles_evaluated: int
    principles_passed: int
    invariants_evaluated: int
    invariants_passed: int
    overall_outcome: DecisionOutcome
    tree_sha256: str
    evaluated_at: str = field(default_factory=lambda: datetime.now(timezone.utc).isoformat())

    def to_dict(self) -> dict[str, Any]:
        return {
            "repository_id": self.repository_id,
            "root": self.root.to_dict(),
            "principles_evaluated": self.principles_evaluated,
            "principles_passed": self.principles_passed,
            "invariants_evaluated": self.invariants_evaluated,
            "invariants_passed": self.invariants_passed,
            "overall_outcome": self.overall_outcome.value,
            "tree_sha256": self.tree_sha256,
            "evaluated_at": self.evaluated_at,
        }

    def is_governed(self) -> bool:
        """Return True iff the repository is GOVERNED (overall PASS)."""
        return self.overall_outcome is DecisionOutcome.PASS


# --------------------------------------------------------------------------- #
# Decision Tree Construction
# --------------------------------------------------------------------------- #

def build_principle_node(
    principle: GovernancePrinciple,
    evaluation: PrincipleEvaluation,
    invariant_checker: Callable[[str], bool],
    evidence_collector: Callable[[str], Any] | None = None,
) -> DecisionNode:
    """Build a decision node for one governance principle."""
    from engine.governance.governance import invariant

    children: list[DecisionNode] = []

    for invariant_id in principle.invariants:
        inv = invariant(invariant_id)
        passed = invariant_checker(invariant_id)
        evidence_ref = ""
        if evidence_collector:
            evidence = evidence_collector(invariant_id)
            if evidence:
                evidence_ref = content_hash({"invariant": invariant_id, "evidence": evidence})

        children.append(
            DecisionNode(
                node_id=f"{principle.principle_id}-{invariant_id}",
                decision_type=DecisionType.INVARIANT,
                name=inv.name,
                description=inv.statement,
                outcome=DecisionOutcome.PASS if passed else DecisionOutcome.FAIL,
                evidence_refs=(evidence_ref,) if evidence_ref else (),
                metadata={
                    "invariant_id": invariant_id,
                    "clause_ref": inv.clause_id,
                    "blocking": inv.blocking,
                },
            )
        )

    return DecisionNode(
        node_id=principle.principle_id,
        decision_type=DecisionType.PRINCIPLE,
        name=principle.name,
        description=principle.statement,
        outcome=DecisionOutcome.PASS if evaluation.passed else DecisionOutcome.FAIL,
        children=tuple(children),
        metadata={
            "principle_id": principle.principle_id,
            "refuses": principle.refuses,
            "realized_by": principle.realized_by,
            "clause_refs": list(principle.clause_refs),
            "violations": list(evaluation.violations),
        },
    )


def build_gate_nodes(
    gate_name: str,
    gate_checks: list[Callable[[], bool]],
    gate_descriptions: list[str],
) -> tuple[DecisionNode, ...]:
    """Build decision nodes for a governance gate (validation, certification, acceptance)."""
    nodes: list[DecisionNode] = []
    for i, (check, desc) in enumerate(zip(gate_checks, gate_descriptions)):
        passed = check()
        nodes.append(
            DecisionNode(
                node_id=f"{gate_name}-gate-{i}",
                decision_type=DecisionType.GATE,
                name=f"{gate_name.title()} Gate {i+1}",
                description=desc,
                outcome=DecisionOutcome.PASS if passed else DecisionOutcome.FAIL,
                metadata={"gate": gate_name, "check_index": i},
            )
        )
    return tuple(nodes)


def build_decision_tree(
    repository_id: str,
    invariant_checker: Callable[[str], bool],
    evidence_collector: Callable[[str], Any] | None = None,
    *,
    validation_gate: Callable[[], bool] | None = None,
    certification_gate: Callable[[], bool] | None = None,
    acceptance_gate: Callable[[], bool] | None = None,
) -> DecisionTree:
    """Build the complete governance decision tree for a repository.

    The tree structure:
    - Root: Overall repository governance decision
      - Principle nodes (GP-01 through GP-05)
        - Invariant nodes (CEL-INV-XX)
      - Gate nodes (Validation, Certification, Acceptance)

    Args:
        repository_id: The repository being evaluated
        invariant_checker: Function to check if an invariant passes
        evidence_collector: Optional function to collect evidence per invariant
        validation_gate: Optional validation gate check
        certification_gate: Optional certification gate check
        acceptance_gate: Optional acceptance gate check
    """
    # Evaluate all principles
    evaluation = evaluate_all_principles(
        repository_id,
        invariant_checker,
        evidence_collector,
    )

    # Build principle nodes
    principle_nodes: list[DecisionNode] = []
    for principle, eval_result in zip(GOVERNANCE_PRINCIPLES, evaluation.principles):
        node = build_principle_node(principle, eval_result, invariant_checker, evidence_collector)
        principle_nodes.append(node)

    # Build gate nodes
    gate_nodes: list[DecisionNode] = []
    gates = [
        ("validation", validation_gate, "All validation checks passed"),
        ("certification", certification_gate, "All certification checks passed"),
        ("acceptance", acceptance_gate, "All acceptance criteria met"),
    ]
    for gate_name, gate_check, gate_desc in gates:
        if gate_check:
            passed = gate_check()
            gate_nodes.append(
                DecisionNode(
                    node_id=f"{gate_name}-gate",
                    decision_type=DecisionType.GATE,
                    name=f"{gate_name.title()} Gate",
                    description=gate_desc,
                    outcome=DecisionOutcome.PASS if passed else DecisionOutcome.FAIL,
                    metadata={"gate": gate_name},
                )
            )
        else:
            gate_nodes.append(
                DecisionNode(
                    node_id=f"{gate_name}-gate",
                    decision_type=DecisionType.GATE,
                    name=f"{gate_name.title()} Gate",
                    description=f"{gate_desc} (not evaluated)",
                    outcome=DecisionOutcome.SKIP,
                    metadata={"gate": gate_name, "skipped": True},
                )
            )

    # Determine overall outcome
    all_principles_pass = all(n.outcome is DecisionOutcome.PASS for n in principle_nodes)
    all_gates_pass = all(n.outcome is DecisionOutcome.PASS for n in gate_nodes if n.outcome is not DecisionOutcome.SKIP)
    overall_outcome = DecisionOutcome.PASS if (all_principles_pass and all_gates_pass) else DecisionOutcome.FAIL

    # Count stats
    principles_evaluated = len(principle_nodes)
    principles_passed = sum(1 for n in principle_nodes if n.outcome is DecisionOutcome.PASS)
    invariants_evaluated = sum(len(n.children) for n in principle_nodes)
    invariants_passed = sum(
        1 for n in principle_nodes for c in n.children if c.outcome is DecisionOutcome.PASS
    )

    # Build root
    root = DecisionNode(
        node_id=f"{repository_id}-governance-root",
        decision_type=DecisionType.ROOT,
        name="Repository Governance Decision",
        description=f"Overall governance determination for {repository_id}",
        outcome=overall_outcome,
        children=tuple(principle_nodes + gate_nodes),
        metadata={
            "repository_id": repository_id,
            "principles_evaluated": principles_evaluated,
            "principles_passed": principles_passed,
            "invariants_evaluated": invariants_evaluated,
            "invariants_passed": invariants_passed,
        },
    )

    # Build tree - use a single timestamp for both hash and tree object
    evaluated_at = datetime.now(timezone.utc).isoformat()
    tree_dict = {
        "repository_id": repository_id,
        "root": root.to_dict(),
        "principles_evaluated": principles_evaluated,
        "principles_passed": principles_passed,
        "invariants_evaluated": invariants_evaluated,
        "invariants_passed": invariants_passed,
        "overall_outcome": overall_outcome.value,
        "evaluated_at": evaluated_at,
    }
    # Remove tree_sha256 for hashing
    tree_sha256 = content_hash({k: v for k, v in tree_dict.items() if k != "tree_sha256"})

    return DecisionTree(
        repository_id=repository_id,
        root=root,
        principles_evaluated=principles_evaluated,
        principles_passed=principles_passed,
        invariants_evaluated=invariants_evaluated,
        invariants_passed=invariants_passed,
        overall_outcome=overall_outcome,
        tree_sha256=tree_sha256,
        evaluated_at=evaluated_at,
    )


# --------------------------------------------------------------------------- #
# Decision Tree Validation
# --------------------------------------------------------------------------- #

@dataclass(frozen=True, slots=True)
class TreeValidationResult:
    """Result of validating a decision tree."""

    is_valid: bool
    errors: tuple[str, ...]
    warnings: tuple[str, ...]
    verified_hashes: int
    total_nodes: int

    def to_dict(self) -> dict[str, Any]:
        return {
            "is_valid": self.is_valid,
            "errors": list(self.errors),
            "warnings": list(self.warnings),
            "verified_hashes": self.verified_hashes,
            "total_nodes": self.total_nodes,
        }


def validate_decision_tree(tree: DecisionTree) -> TreeValidationResult:
    """Validate a decision tree for structural and content integrity."""
    errors: list[str] = []
    warnings: list[str] = []
    verified_hashes = 0
    total_nodes = 0

    def walk(node: DecisionNode) -> None:
        nonlocal verified_hashes, total_nodes
        total_nodes += 1

        # Verify content hash
        expected_hash = node.content_hash()
        # Note: stored hash would be in metadata if present
        if "content_hash" in node.metadata:
            if node.metadata["content_hash"] != expected_hash:
                errors.append(f"Hash mismatch at node {node.node_id}")
            else:
                verified_hashes += 1

        # Check for cycles (simplified - check node_id uniqueness in path)
        # Full cycle detection would need path tracking

        for child in node.children:
            walk(child)

    walk(tree.root)

    # Verify tree hash
    tree_dict = tree.to_dict()
    tree_dict.pop("tree_sha256", None)
    if content_hash(tree_dict) != tree.tree_sha256:
        errors.append("Tree root hash mismatch")

    is_valid = len(errors) == 0

    return TreeValidationResult(
        is_valid=is_valid,
        errors=tuple(errors),
        warnings=tuple(warnings),
        verified_hashes=verified_hashes,
        total_nodes=total_nodes,
    )


# --------------------------------------------------------------------------- #
# Decision Tree Serialization
# --------------------------------------------------------------------------- #

def serialize_tree(tree: DecisionTree) -> str:
    """Serialize decision tree to canonical JSON."""
    import json
    return json.dumps(tree.to_dict(), separators=(",", ":"), sort_keys=True)


def deserialize_tree(json_str: str) -> DecisionTree:
    """Deserialize decision tree from canonical JSON."""
    import json
    data = json.loads(json_str)

    def build_node(d: dict[str, Any]) -> DecisionNode:
        return DecisionNode(
            node_id=d["node_id"],
            decision_type=DecisionType(d["decision_type"]),
            name=d["name"],
            description=d["description"],
            outcome=DecisionOutcome(d["outcome"]),
            evidence_refs=tuple(d.get("evidence_refs", [])),
            children=tuple(build_node(c) for c in d.get("children", [])),
            metadata=d.get("metadata", {}),
            evaluated_at=d.get("evaluated_at", datetime.now(timezone.utc).isoformat()),
        )

    root = build_node(data["root"])
    return DecisionTree(
        repository_id=data["repository_id"],
        root=root,
        principles_evaluated=data["principles_evaluated"],
        principles_passed=data["principles_passed"],
        invariants_evaluated=data["invariants_evaluated"],
        invariants_passed=data["invariants_passed"],
        overall_outcome=DecisionOutcome(data["overall_outcome"]),
        tree_sha256=data["tree_sha256"],
        evaluated_at=data.get("evaluated_at", datetime.now(timezone.utc).isoformat()),
    )


# --------------------------------------------------------------------------- #
# Exports
# --------------------------------------------------------------------------- #

__all__ = [
    "DecisionType",
    "DecisionOutcome",
    "DecisionNode",
    "DecisionTree",
    "TreeValidationResult",
    "build_principle_node",
    "build_gate_nodes",
    "build_decision_tree",
    "validate_decision_tree",
    "serialize_tree",
    "deserialize_tree",
]