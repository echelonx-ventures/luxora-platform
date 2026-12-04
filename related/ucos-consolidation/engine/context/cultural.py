"""UCXI-000001 — Cultural Domain Stub.

The cultural context domain provides cultural dimensions:
customs, traditions, social norms, cultural groups, cultural sensitivities, localization rules.

Ontological shape (from Part 03):
    - locale (string, required): The cultural locale
    - norms (list, required): The norms shaping interpretation
    - conventions (list, required): The conventions in force
    - note (string, optional): Human rationale

This is a STUB implementation - to be completed per C.1 task.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import Enum
from typing import Any

from engine.context.model import ContextValue, ContextDeclaration, values_from_mapping
from engine.context.ontology import DimensionSpec
from engine.context.taxonomy import ContextKind, ContextAuthority


class CulturalRegion(str, Enum):
    """Major cultural regions."""

    NORTH_AMERICA = "north_america"
    LATIN_AMERICA = "latin_america"
    WESTERN_EUROPE = "western_europe"
    EASTERN_EUROPE = "eastern_europe"
    MIDDLE_EAST = "middle_east"
    SUB_SAHARAN_AFRICA = "sub_saharan_africa"
    NORTH_AFRICA = "north_africa"
    SOUTH_ASIA = "south_asia"
    EAST_ASIA = "east_asia"
    SOUTHEAST_ASIA = "southeast_asia"
    OCEANIA = "oceania"
    CENTRAL_ASIA = "central_asia"


class CulturalNormCategory(str, Enum):
    """Categories of cultural norms."""

    GREETING = "greeting"
    COMMUNICATION = "communication"
    TIME = "time"
    HIERARCHY = "hierarchy"
    INDIVIDUALISM = "individualism"
    UNCERTAINTY_AVOIDANCE = "uncertainty_avoidance"
    POWER_DISTANCE = "power_distance"
    MASCULINITY = "masculinity"
    INDULGENCE = "indulgence"
    RELIGION = "religion"
    DIETARY = "dietary"
    DRESS = "dress"
    GENDER = "gender"
    AGE = "age"
    GIFT_GIVING = "gift_giving"
    NEGOTIATION = "negotiation"


CULTURAL_DIMENSIONS: tuple[DimensionSpec, ...] = (
    DimensionSpec(
        name="locale",
        value_type="string",
        required=True,
        description="The cultural locale (e.g., en-US, ja-JP, ar-SA)",
    ),
    DimensionSpec(
        name="norms",
        value_type="list",
        required=True,
        description="The norms shaping interpretation",
    ),
    DimensionSpec(
        name="conventions",
        value_type="list",
        required=True,
        description="The conventions in force",
    ),
    DimensionSpec(
        name="note",
        value_type="string",
        required=False,
        description="Human rationale for this context assertion.",
    ),
    # Extended dimensions
    DimensionSpec(
        name="region",
        value_type="string",
        required=False,
        description="Cultural region (north_america, western_europe, east_asia, ...)",
    ),
    DimensionSpec(
        name="cultural_groups",
        value_type="list",
        required=False,
        description="Cultural or ethnic groups present",
    ),
    DimensionSpec(
        name="sensitivities",
        value_type="list",
        required=False,
        description="Cultural sensitivities or taboos",
    ),
    DimensionSpec(
        name="holidays",
        value_type="list",
        required=False,
        description="Major holidays and observances",
    ),
    DimensionSpec(
        name="work_week",
        value_type="mapping",
        required=False,
        description="Work week structure (days, hours)",
    ),
    DimensionSpec(
        name="date_format",
        value_type="string",
        required=False,
        description="Preferred date format",
    ),
    DimensionSpec(
        name="number_format",
        value_type="string",
        required=False,
        description="Number formatting conventions",
    ),
    DimensionSpec(
        name="currency_format",
        value_type="string",
        required=False,
        description="Currency formatting conventions",
    ),
)


@dataclass(frozen=True, slots=True)
class CulturalContext:
    """A cultural context specification."""

    locale: str
    norms: list[str]
    conventions: list[str]
    region: str | None = None
    cultural_groups: list[str] | None = None
    sensitivities: list[str] | None = None
    holidays: list[str] | None = None
    work_week: dict[str, Any] | None = None
    date_format: str | None = None
    number_format: str | None = None
    currency_format: str | None = None
    note: str = ""

    def to_values(self, authority: ContextAuthority, source: str) -> tuple[ContextValue, ...]:
        values = {
            "locale": self.locale,
            "norms": self.norms,
            "conventions": self.conventions,
        }
        if self.region:
            values["region"] = self.region
        if self.cultural_groups:
            values["cultural_groups"] = self.cultural_groups
        if self.sensitivities:
            values["sensitivities"] = self.sensitivities
        if self.holidays:
            values["holidays"] = self.holidays
        if self.work_week:
            values["work_week"] = self.work_week
        if self.date_format:
            values["date_format"] = self.date_format
        if self.number_format:
            values["number_format"] = self.number_format
        if self.currency_format:
            values["currency_format"] = self.currency_format
        if self.note:
            values["note"] = self.note
        return values_from_mapping(values, authority=authority, source=source)

    def to_declaration(
        self,
        namespace: str,
        natural_key: str,
        authority: ContextAuthority = ContextAuthority.OPERATIONAL,
        source: str = "cultural_context",
        boundary: str = "universal",
        parent: str | None = None,
        description: str = "",
    ) -> ContextDeclaration:
        return ContextDeclaration(
            kind=ContextKind.CULTURAL.value,
            namespace=namespace,
            natural_key=natural_key,
            values=self.to_values(authority, source),
            authority=authority,
            boundary=boundary,
            parent=parent,
            description=description or self.note,
        )


__all__ = [
    "CulturalRegion",
    "CulturalNormCategory",
    "CULTURAL_DIMENSIONS",
    "CulturalContext",
]