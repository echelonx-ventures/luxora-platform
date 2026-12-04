"""UCXI-000001 — Environmental Domain Stub.

The environmental context domain provides physical environment dimensions:
climate zones, atmospheric conditions, environmental regulations, sustainability metrics,
resource availability, ecological boundaries.

Ontological shape (from Part 03):
    - climate_zone (string, required): The climate classification
    - conditions (list, required): Current environmental conditions
    - regulations (list, required): Environmental regulations in force
    - note (string, optional): Human rationale

This is a STUB implementation - to be completed per E.1 task.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import Enum
from typing import Any

from engine.context.model import ContextValue, ContextDeclaration, values_from_mapping
from engine.context.ontology import DimensionSpec
from engine.context.taxonomy import ContextKind, ContextAuthority


class ClimateZone(str, Enum):
    """Köppen-Geiger climate classifications."""

    TROPICAL_RAINFOREST = "tropical_rainforest"  # Af
    TROPICAL_MONSOON = "tropical_monsoon"  # Am
    TROPICAL_SAVANNA = "tropical_savanna"  # Aw
    ARID_HOT_DESERT = "arid_hot_desert"  # BWh
    ARID_COLD_DESERT = "arid_cold_desert"  # BWk
    SEMIARID_HOT = "semiarid_hot"  # BSh
    SEMIARID_COLD = "semiarid_cold"  # BSk
    MEDITERRANEAN_HOT = "mediterranean_hot"  # Csa
    MEDITERRANEAN_WARM = "mediterranean_warm"  # Csb
    HUMID_SUBTROPICAL = "humid_subtropical"  # Cfa
    OCEANIC = "oceanic"  # Cfb
    HUMID_CONTINENTAL_HOT = "humid_continental_hot"  # Dfa
    HUMID_CONTINENTAL_WARM = "humid_continental_warm"  # Dfb
    SUBCARTIC = "subarctic"  # Dfc
    TUNDRA = "tundra"  # ET
    ICE_CAP = "ice_cap"  # EF


class EnvironmentalCondition(str, Enum):
    """Environmental condition categories."""

    AIR_QUALITY = "air_quality"
    WATER_QUALITY = "water_quality"
    SOIL_QUALITY = "soil_quality"
    NOISE_LEVEL = "noise_level"
    LIGHT_POLLUTION = "light_pollution"
    RADIATION = "radiation"
    TEMPERATURE = "temperature"
    HUMIDITY = "humidity"
    PRECIPITATION = "precipitation"
    WIND = "wind"
    UV_INDEX = "uv_index"
    POLLEN = "pollen"


class SustainabilityMetric(str, Enum):
    """Sustainability metric categories."""

    CARBON_FOOTPRINT = "carbon_footprint"
    WATER_FOOTPRINT = "water_footprint"
    ENERGY_EFFICIENCY = "energy_efficiency"
    WASTE_DIVERSION = "waste_diversion"
    BIODIVERSITY_INDEX = "biodiversity_index"
    ECOLOGICAL_FOOTPRINT = "ecological_footprint"
    CIRCULARITY_RATE = "circularity_rate"
    RENEWABLE_ENERGY_SHARE = "renewable_energy_share"


ENVIRONMENTAL_DIMENSIONS: tuple[DimensionSpec, ...] = (
    DimensionSpec(
        name="climate_zone",
        value_type="string",
        required=True,
        description="The climate classification (Köppen-Geiger or custom)",
    ),
    DimensionSpec(
        name="conditions",
        value_type="list",
        required=True,
        description="Current environmental conditions",
    ),
    DimensionSpec(
        name="regulations",
        value_type="list",
        required=True,
        description="Environmental regulations in force",
    ),
    DimensionSpec(
        name="note",
        value_type="string",
        required=False,
        description="Human rationale for this context assertion.",
    ),
    # Extended dimensions
    DimensionSpec(
        name="biome",
        value_type="string",
        required=False,
        description="Biome type (tropical_rainforest, temperate_forest, desert, ...)",
    ),
    DimensionSpec(
        name="protected_status",
        value_type="string",
        required=False,
        description="Protected area status (national_park, reserve, sanctuary, ...)",
    ),
    DimensionSpec(
        name="biodiversity_level",
        value_type="string",
        required=False,
        description="Biodiversity level (high, medium, low, critical)",
    ),
    DimensionSpec(
        name="sustainability_metrics",
        value_type="mapping",
        required=False,
        description="Sustainability metrics (carbon_footprint, water_footprint, ...)",
    ),
    DimensionSpec(
        name="resource_availability",
        value_type="mapping",
        required=False,
        description="Natural resource availability (water, minerals, timber, ...)",
    ),
    DimensionSpec(
        name="pollution_levels",
        value_type="mapping",
        required=False,
        description="Pollution measurements (air, water, soil, noise)",
    ),
    DimensionSpec(
        name="climate_change_risk",
        value_type="string",
        required=False,
        description="Climate change risk level (low, moderate, high, extreme)",
    ),
    DimensionSpec(
        name="environmental_impact_assessment",
        value_type="string",
        required=False,
        description="EIA status or reference",
    ),
    DimensionSpec(
        name="circular_economy_zone",
        value_type="boolean",
        required=False,
        description="Whether in a designated circular economy zone",
    ),
)


@dataclass(frozen=True, slots=True)
class EnvironmentalContext:
    """An environmental context specification."""

    climate_zone: str
    conditions: list[str]
    regulations: list[str]
    biome: str | None = None
    protected_status: str | None = None
    biodiversity_level: str | None = None
    sustainability_metrics: dict[str, Any] | None = None
    resource_availability: dict[str, Any] | None = None
    pollution_levels: dict[str, Any] | None = None
    climate_change_risk: str | None = None
    environmental_impact_assessment: str | None = None
    circular_economy_zone: bool | None = None
    note: str = ""

    def to_values(self, authority: ContextAuthority, source: str) -> tuple[ContextValue, ...]:
        values = {
            "climate_zone": self.climate_zone,
            "conditions": self.conditions,
            "regulations": self.regulations,
        }
        if self.biome:
            values["biome"] = self.biome
        if self.protected_status:
            values["protected_status"] = self.protected_status
        if self.biodiversity_level:
            values["biodiversity_level"] = self.biodiversity_level
        if self.sustainability_metrics:
            values["sustainability_metrics"] = self.sustainability_metrics
        if self.resource_availability:
            values["resource_availability"] = self.resource_availability
        if self.pollution_levels:
            values["pollution_levels"] = self.pollution_levels
        if self.climate_change_risk:
            values["climate_change_risk"] = self.climate_change_risk
        if self.environmental_impact_assessment:
            values["environmental_impact_assessment"] = self.environmental_impact_assessment
        if self.circular_economy_zone is not None:
            values["circular_economy_zone"] = self.circular_economy_zone
        if self.note:
            values["note"] = self.note
        return values_from_mapping(values, authority=authority, source=source)

    def to_declaration(
        self,
        namespace: str,
        natural_key: str,
        authority: ContextAuthority = ContextAuthority.OPERATIONAL,
        source: str = "environmental_context",
        boundary: str = "universal",
        parent: str | None = None,
        description: str = "",
    ) -> ContextDeclaration:
        return ContextDeclaration(
            kind=ContextKind.ENVIRONMENTAL.value,
            namespace=namespace,
            natural_key=natural_key,
            values=self.to_values(authority, source),
            authority=authority,
            boundary=boundary,
            parent=parent,
            description=description or self.note,
        )


__all__ = [
    "ClimateZone",
    "EnvironmentalCondition",
    "SustainabilityMetric",
    "ENVIRONMENTAL_DIMENSIONS",
    "EnvironmentalContext",
]