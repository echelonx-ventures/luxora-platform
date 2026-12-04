"""UCXI-000001 Part 08 — Multi-Context Composition & Conflict Detection.

This module handles:
1. **Composition**: combining multiple context kinds into a unified situational model
2. **Conflict Detection**: identifying contradictions across dimensions of different kinds
3. **Validation**: ensuring composed contexts are internally consistent

The universal context architecture treats each context kind as a first-class dimension.
When multiple kinds are resolved together, their dimensions must not contradict.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from typing import Any

from engine.context.errors import ContextConflictError, ContextValidationError
from engine.context.model import ContextRecord, ContextValue, Observer, ResolvedContext
from engine.context.registry import ContextRegistry
from engine.context.resolution import resolve_many, ContextRequest
from engine.foundation.obs.logging import get_logger
from engine.foundation.obs.telemetry import trace

_logger = get_logger("context.multi")


@dataclass(frozen=True, slots=True)
class Conflict:
    """A detected conflict between context values across kinds."""

    dimension: str
    kind_a: str
    kind_b: str
    value_a: Any
    value_b: Any
    source_a: str
    source_b: str
    authority_a: str
    authority_b: str
    severity: str  # "critical", "warning", "info"

    def to_dict(self) -> dict[str, Any]:
        return {
            "dimension": self.dimension,
            "kind_a": self.kind_a,
            "kind_b": self.kind_b,
            "value_a": self.value_a,
            "value_b": self.value_b,
            "source_a": self.source_a,
            "source_b": self.source_b,
            "authority_a": self.authority_a,
            "authority_b": self.authority_b,
            "severity": self.severity,
        }


@dataclass(frozen=True, slots=True)
class CompositionResult:
    """Result of composing multiple resolved contexts."""

    resolved: dict[str, ResolvedContext]
    conflicts: tuple[Conflict, ...]
    warnings: tuple[str, ...]
    is_consistent: bool

    def to_dict(self) -> dict[str, Any]:
        return {
            "resolved": {k: v.to_dict() for k, v in self.resolved.items()},
            "conflicts": [c.to_dict() for c in self.conflicts],
            "warnings": list(self.warnings),
            "is_consistent": self.is_consistent,
        }


# --------------------------------------------------------------------------- #
# Cross-Kind Conflict Rules
# --------------------------------------------------------------------------- #

# Known cross-kind dimension pairs that must not conflict
# Format: (kind_a, dim_a, kind_b, dim_b) -> severity
CONFLICT_RULES: dict[tuple[str, str, str, str], str] = {
    # Temporal vs Spatial: timezone vs location
    ("temporal", "timezone", "spatial", "administrative_boundaries"): "warning",
    # Jurisdictional vs Temporal: compliance deadline vs time reference
    ("jurisdictional", "compliance_deadline", "temporal", "reference_frame"): "critical",
    # Environmental vs Temporal: climate zone vs calendar
    ("environmental", "climate_zone", "temporal", "calendar_system"): "info",
    # Cultural vs Linguistic: locale consistency
    ("cultural", "locale", "linguistic", "locale"): "critical",
    # Digital vs Jurisdictional: data residency
    ("digital", "digital_sovereignty", "jurisdictional", "data_residency_required"): "critical",
    # Digital vs Environmental: energy efficiency vs sustainability
    ("digital", "compliance_frameworks", "environmental", "regulations"): "warning",
    # Biological vs Environmental: biome consistency
    ("biological", "ecosystem", "environmental", "biome"): "critical",
    # Spatial vs Jurisdictional: location vs jurisdiction
    ("spatial", "administrative_boundaries", "jurisdictional", "jurisdiction"): "critical",
}


# Type-based conflict detection (values that are structurally incompatible)
TYPE_CONFLICTS: dict[str, set[str]] = {
    "string": {"number", "boolean", "list", "mapping"},
    "number": {"string", "boolean", "list", "mapping"},
    "boolean": {"string", "number", "list", "mapping"},
    "list": {"string", "number", "boolean", "mapping"},
    "mapping": {"string", "number", "boolean", "list"},
}


def _value_type(value: Any) -> str:
    """Get the type name of a context value."""
    if isinstance(value, bool):
        return "boolean"
    if isinstance(value, (int, float)):
        return "number"
    if isinstance(value, str):
        return "string"
    if isinstance(value, list):
        return "list"
    if isinstance(value, dict):
        return "mapping"
    return type(value).__name__


def _types_conflict(type_a: str, type_b: str) -> bool:
    """Check if two value types are incompatible."""
    if type_a == type_b:
        return False
    return type_b in TYPE_CONFLICTS.get(type_a, set())


# --------------------------------------------------------------------------- #
# Conflict Detection
# --------------------------------------------------------------------------- #


def detect_conflicts(
    resolved: Mapping[str, ResolvedContext],
    *,
    rules: dict[tuple[str, str, str, str], str] | None = None,
) -> tuple[Conflict, ...]:
    """Detect conflicts across resolved contexts.

    Compares every dimension of every resolved context against every other
    dimension of every other resolved context, applying both explicit rules
    and structural type checking.
    """
    conflicts: list[Conflict] = []
    kinds = list(resolved.keys())

    for i, kind_a in enumerate(kinds):
        ctx_a = resolved[kind_a]
        values_a = {v.dimension: v for v in ctx_a.values}

        for kind_b in kinds[i + 1 :]:
            ctx_b = resolved[kind_b]
            values_b = {v.dimension: v for v in ctx_b.values}

            # Check all dimension pairs
            for dim_a, value_a in values_a.items():
                for dim_b, value_b in values_b.items():
                    # Explicit rule
                    rule_key = (kind_a, dim_a, kind_b, dim_b)
                    rule_key_rev = (kind_b, dim_b, kind_a, dim_a)
                    severity = rules.get(rule_key) or rules.get(rule_key_rev) if rules else None
                    severity = severity or CONFLICT_RULES.get(rule_key) or CONFLICT_RULES.get(rule_key_rev)

                    if severity:
                        # Check actual value conflict
                        if value_a.value != value_b.value:
                            type_a = _value_type(value_a.value)
                            type_b = _value_type(value_b.value)

                            # If types conflict, escalate severity
                            if _types_conflict(type_a, type_b):
                                actual_severity = "critical"
                            else:
                                actual_severity = severity

                            conflicts.append(
                                Conflict(
                                    dimension=f"{dim_a} vs {dim_b}",
                                    kind_a=kind_a,
                                    kind_b=kind_b,
                                    value_a=value_a.value,
                                    value_b=value_b.value,
                                    source_a=value_a.source,
                                    source_b=value_b.source,
                                    authority_a=value_a.authority.value,
                                    authority_b=value_b.authority.value,
                                    severity=actual_severity,
                                )
                            )

    return tuple(conflicts)


# --------------------------------------------------------------------------- #
# Composition
# --------------------------------------------------------------------------- #


def compose(
    registry: ContextRegistry,
    kinds: Iterable[ContextKind | str] | None = None,
    *,
    namespace: str | None = None,
    boundary: str | None = None,
    observer: Observer | None = None,
    conflict_rules: dict[tuple[str, str, str, str], str] | None = None,
    fail_on_conflict: bool = False,
) -> CompositionResult:
    """Compose multiple context kinds into a unified model with conflict detection.

    This is the primary entry point for multi-context resolution. It:
    1. Resolves all requested kinds
    2. Detects cross-kind conflicts
    3. Returns a composition result with conflicts and consistency flag
    """
    with trace("context.multi.compose", kinds=list(kinds) if kinds else "all"):
        # Resolve all kinds
        resolved = resolve_many(
            registry,
            kinds,
            namespace=namespace,
            boundary=boundary,
            observer=observer,
        )

        # Detect conflicts
        conflicts = detect_conflicts(resolved, rules=conflict_rules)

        # Generate warnings
        warnings: list[str] = []
        critical_conflicts = [c for c in conflicts if c.severity == "critical"]
        warning_conflicts = [c for c in conflicts if c.severity == "warning"]
        info_conflicts = [c for c in conflicts if c.severity == "info"]

        if critical_conflicts:
            warnings.append(f"{len(critical_conflicts)} critical conflict(s) detected")
        if warning_conflicts:
            warnings.append(f"{len(warning_conflicts)} warning conflict(s) detected")
        if info_conflicts:
            warnings.append(f"{len(info_conflicts)} informational conflict(s) detected")

        is_consistent = len(critical_conflicts) == 0

        result = CompositionResult(
            resolved=resolved,
            conflicts=conflicts,
            warnings=tuple(warnings),
            is_consistent=is_consistent,
        )

        _logger.info(
            "context.multi.composed",
            kinds=len(resolved),
            conflicts=len(conflicts),
            critical=len(critical_conflicts),
            consistent=is_consistent,
        )

        if fail_on_conflict and critical_conflicts:
            raise ContextConflictError(
                "Critical conflicts detected in context composition",
                conflicts=[c.to_dict() for c in critical_conflicts],
            )

        return result


def compose_universal(
    registry: ContextRegistry,
    *,
    namespace: str | None = None,
    boundary: str | None = None,
    observer: Observer | None = None,
    conflict_rules: dict[tuple[str, str, str, str], str] | None = None,
    fail_on_conflict: bool = False,
) -> CompositionResult:
    """Compose all universal context kinds."""
    return compose(
        registry,
        registry.taxonomy.universal_kinds(),
        namespace=namespace,
        boundary=boundary,
        observer=observer,
        conflict_rules=conflict_rules,
        fail_on_conflict=fail_on_conflict,
    )


# --------------------------------------------------------------------------- #
# Validation
# --------------------------------------------------------------------------- #


@dataclass(frozen=True, slots=True)
class ValidationResult:
    """Result of validating a context composition."""

    is_valid: bool
    errors: tuple[str, ...]
    warnings: tuple[str, ...]
    conflicts: tuple[Conflict, ...]

    def to_dict(self) -> dict[str, Any]:
        return {
            "is_valid": self.is_valid,
            "errors": list(self.errors),
            "warnings": list(self.warnings),
            "conflicts": [c.to_dict() for c in self.conflicts],
        }


def validate_composition(
    composition: CompositionResult,
    *,
    required_kinds: Iterable[str] | None = None,
    required_dimensions: Mapping[str, Iterable[str]] | None = None,
) -> ValidationResult:
    """Validate a composition result for completeness and consistency.

    Checks:
    - All required kinds are present
    - All required dimensions per kind are resolved
    - No critical conflicts
    """
    errors: list[str] = []
    warnings: list[str] = []

    resolved = composition.resolved

    # Check required kinds
    if required_kinds:
        missing_kinds = set(required_kinds) - set(resolved.keys())
        if missing_kinds:
            errors.append(f"Missing required context kinds: {sorted(missing_kinds)}")

    # Check required dimensions per kind
    if required_dimensions:
        for kind, dims in required_dimensions.items():
            if kind not in resolved:
                continue
            resolved_dims = {v.dimension for v in resolved[kind].values}
            missing_dims = set(dims) - resolved_dims
            if missing_dims:
                errors.append(f"Kind '{kind}' missing required dimensions: {sorted(missing_dims)}")

    # Check critical conflicts
    critical_conflicts = [c for c in composition.conflicts if c.severity == "critical"]
    if critical_conflicts:
        errors.append(f"{len(critical_conflicts)} critical conflict(s) prevent validation")

    # Propagate warnings
    warnings.extend(composition.warnings)

    is_valid = len(errors) == 0

    return ValidationResult(
        is_valid=is_valid,
        errors=tuple(errors),
        warnings=tuple(warnings),
        conflicts=composition.conflicts,
    )


# --------------------------------------------------------------------------- #
# Context Transition / Supersession
# --------------------------------------------------------------------------- #


@dataclass(frozen=True, slots=True)
class ContextTransition:
    """A transition from one context to another."""

    from_context: ContextRecord
    to_context: ContextRecord
    transition_type: str  # "supersede", "amend", "replace", "expire"
    reason: str
    effective_at: str  # ISO 8601 timestamp


def detect_transitions(
    registry: ContextRegistry,
    kind: str,
    *,
    namespace: str | None = None,
) -> tuple[ContextTransition, ...]:
    """Detect context transitions (supersession chains) for a kind."""
    records = [
        r for r in registry.records()
        if r.kind == kind and (namespace is None or r.namespace == namespace or r.namespace.startswith(namespace + "."))
    ]

    # Sort by timestamp
    records.sort(key=lambda r: r.timestamp)

    transitions: list[ContextTransition] = []
    for i in range(1, len(records)):
        prev = records[i - 1]
        curr = records[i]

        if curr.lifecycle.supersedes and prev.context_id in curr.lifecycle.supersedes:
            transition_type = "supersede"
        elif curr.lifecycle.supersedes:
            transition_type = "replace"
        else:
            transition_type = "amend"

        transitions.append(
            ContextTransition(
                from_context=prev,
                to_context=curr,
                transition_type=transition_type,
                reason=curr.lifecycle.supersedes_reason or "No reason provided",
                effective_at=curr.timestamp,
            )
        )

    return tuple(transitions)


# --------------------------------------------------------------------------- #
# Exports
# --------------------------------------------------------------------------- #

__all__ = [
    "Conflict",
    "CompositionResult",
    "ValidationResult",
    "ContextTransition",
    "CONFLICT_RULES",
    "TYPE_CONFLICTS",
    "detect_conflicts",
    "compose",
    "compose_universal",
    "validate_composition",
    "detect_transitions",
]