"""UCXI-000001 — Jurisdictional Domain Stub.

The jurisdictional context domain provides legal dimensions:
jurisdictions, legal systems, regulatory domains, compliance zones, sovereignty boundaries, legal applicability.

Ontological shape (from Part 03):
    - jurisdiction (string, required): The jurisdiction whose rules apply
    - obligations (list, required): The obligations imposed
    - compliance_state (string, required): The current compliance position
    - note (string, optional): Human rationale

This is a STUB implementation - to be completed per J.1 task.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import Enum
from typing import Any

from engine.context.model import ContextValue, ContextDeclaration, values_from_mapping
from engine.context.ontology import DimensionSpec
from engine.context.taxonomy import ContextKind, ContextAuthority


class LegalSystemType(str, Enum):
    """Major legal system families."""

    COMMON_LAW = "common_law"
    CIVIL_LAW = "civil_law"
    RELIGIOUS_LAW = "religious_law"
    CUSTOMARY_LAW = "customary_law"
    MIXED = "mixed"
    SOCIALIST_LAW = "socialist_law"


class JurisdictionLevel(str, Enum):
    """Levels of jurisdiction."""

    SUPRANATIONAL = "supranational"  # EU, UN, WTO
    NATIONAL = "national"  # Federal/national
    STATE_PROVINCE = "state_province"  # State, province, canton
    REGIONAL = "regional"  # Region, county, district
    LOCAL = "local"  # Municipal, city
    SPECIAL = "special"  # Special economic zone, free port


class ComplianceState(str, Enum):
    """Compliance states."""

    COMPLIANT = "compliant"
    NON_COMPLIANT = "non_compliant"
    PARTIAL = "partial"
    PENDING = "pending"
    EXEMPT = "exempt"
    UNKNOWN = "unknown"
    UNDER_REVIEW = "under_review"


JURISDICTIONAL_DIMENSIONS: tuple[DimensionSpec, ...] = (
    DimensionSpec(
        name="jurisdiction",
        value_type="string",
        required=True,
        description="The jurisdiction whose rules apply (ISO 3166 or custom)",
    ),
    DimensionSpec(
        name="obligations",
        value_type="list",
        required=True,
        description="The obligations imposed",
    ),
    DimensionSpec(
        name="compliance_state",
        value_type="string",
        required=True,
        description="The current compliance position",
    ),
    DimensionSpec(
        name="note",
        value_type="string",
        required=False,
        description="Human rationale for this context assertion.",
    ),
    # Extended dimensions
    DimensionSpec(
        name="legal_system",
        value_type="string",
        required=False,
        description="Legal system type (common_law, civil_law, religious_law, ...)",
    ),
    DimensionSpec(
        name="jurisdiction_level",
        value_type="string",
        required=False,
        description="Level of jurisdiction (supranational, national, state_province, ...)",
    ),
    DimensionSpec(
        name="regulatory_domains",
        value_type="list",
        required=False,
        description="Regulatory domains in force (finance, healthcare, data, environment, ...)",
    ),
    DimensionSpec(
        name="applicable_laws",
        value_type="list",
        required=False,
        description="Specific laws/regulations applicable",
    ),
    DimensionSpec(
        name="compliance_deadline",
        value_type="string",
        required=False,
        description="Compliance deadline (ISO 8601)",
    ),
    DimensionSpec(
        name="enforcement_authority",
        value_type="string",
        required=False,
        description="Enforcement authority or regulator",
    ),
    DimensionSpec(
        name="data_residency_required",
        value_type="boolean",
        required=False,
        description="Whether data residency is required",
    ),
    DimensionSpec(
        name="cross_border_rules",
        value_type="list",
        required=False,
        description="Cross-border data transfer rules",
    ),
)


@dataclass(frozen=True, slots=True)
class JurisdictionalContext:
    """A jurisdictional context specification."""

    jurisdiction: str
    obligations: list[str]
    compliance_state: str
    legal_system: str | None = None
    jurisdiction_level: str | None = None
    regulatory_domains: list[str] | None = None
    applicable_laws: list[str] | None = None
    compliance_deadline: str | None = None
    enforcement_authority: str | None = None
    data_residency_required: bool | None = None
    cross_border_rules: list[str] | None = None
    note: str = ""

    def to_values(self, authority: ContextAuthority, source: str) -> tuple[ContextValue, ...]:
        values = {
            "jurisdiction": self.jurisdiction,
            "obligations": self.obligations,
            "compliance_state": self.compliance_state,
        }
        if self.legal_system:
            values["legal_system"] = self.legal_system
        if self.jurisdiction_level:
            values["jurisdiction_level"] = self.jurisdiction_level
        if self.regulatory_domains:
            values["regulatory_domains"] = self.regulatory_domains
        if self.applicable_laws:
            values["applicable_laws"] = self.applicable_laws
        if self.compliance_deadline:
            values["compliance_deadline"] = self.compliance_deadline
        if self.enforcement_authority:
            values["enforcement_authority"] = self.enforcement_authority
        if self.data_residency_required is not None:
            values["data_residency_required"] = self.data_residency_required
        if self.cross_border_rules:
            values["cross_border_rules"] = self.cross_border_rules
        if self.note:
            values["note"] = self.note
        return values_from_mapping(values, authority=authority, source=source)

    def to_declaration(
        self,
        namespace: str,
        natural_key: str,
        authority: ContextAuthority = ContextAuthority.OPERATIONAL,
        source: str = "jurisdictional_context",
        boundary: str = "universal",
        parent: str | None = None,
        description: str = "",
    ) -> ContextDeclaration:
        return ContextDeclaration(
            kind=ContextKind.REGULATORY.value,  # Uses REGULATORY kind
            namespace=namespace,
            natural_key=natural_key,
            values=self.to_values(authority, source),
            authority=authority,
            boundary=boundary,
            parent=parent,
            description=description or self.note,
        )


__all__ = [
    "LegalSystemType",
    "JurisdictionLevel",
    "ComplianceState",
    "JURISDICTIONAL_DIMENSIONS",
    "JurisdictionalContext",
]