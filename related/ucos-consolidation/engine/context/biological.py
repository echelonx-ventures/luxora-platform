"""UCXI-000001 — Biological Domain Stub.

The biological context domain provides living system dimensions:
species, organisms, ecosystems, biodiversity, biological hierarchies, genetic context.

Ontological shape (from Part 03):
    - species (string, required): Taxonomic species identifier
    - organism_id (string, required): Individual organism identifier
    - ecosystem (string, required): Ecosystem or biome classification
    - note (string, optional): Human rationale

This is a STUB implementation - to be completed per T.1, B.1 tasks.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import Enum
from typing import Any

from engine.context.model import ContextValue, ContextDeclaration, values_from_mapping
from engine.context.ontology import DimensionSpec
from engine.context.taxonomy import ContextKind, ContextAuthority


class BiologicalClassificationRank(str, Enum):
    """Taxonomic ranks."""

    DOMAIN = "domain"
    KINGDOM = "kingdom"
    PHYLUM = "phylum"
    CLASS = "class"
    ORDER = "order"
    FAMILY = "family"
    GENUS = "genus"
    SPECIES = "species"
    SUBSPECIES = "subspecies"


class BiomeType(str, Enum):
    """Major biome classifications."""

    TROPICAL_RAINFOREST = "tropical_rainforest"
    TEMPERATE_FOREST = "temperate_forest"
    BOREAL_FOREST = "boreal_forest"
    TUNDRA = "tundra"
    GRASSLAND = "grassland"
    DESERT = "desert"
    FRESHWATER = "freshwater"
    MARINE = "marine"
    ESTUARY = "estuary"
    CORAL_REEF = "coral_reef"
    URBAN = "urban"
    AGRICULTURAL = "agricultural"


BIOLOGICAL_DIMENSIONS: tuple[DimensionSpec, ...] = (
    DimensionSpec(
        name="species",
        value_type="string",
        required=True,
        description="Taxonomic species identifier (binomial nomenclature)",
    ),
    DimensionSpec(
        name="organism_id",
        value_type="string",
        required=True,
        description="Individual organism identifier",
    ),
    DimensionSpec(
        name="ecosystem",
        value_type="string",
        required=True,
        description="Ecosystem or biome classification",
    ),
    DimensionSpec(
        name="note",
        value_type="string",
        required=False,
        description="Human rationale for this context assertion.",
    ),
    # Extended dimensions
    DimensionSpec(
        name="genus",
        value_type="string",
        required=False,
        description="Genus classification",
    ),
    DimensionSpec(
        name="family",
        value_type="string",
        required=False,
        description="Family classification",
    ),
    DimensionSpec(
        name="population",
        value_type="string",
        required=False,
        description="Population or subpopulation identifier",
    ),
    DimensionSpec(
        name="genetic_profile",
        value_type="string",
        required=False,
        description="Genetic profile or haplotype identifier",
    ),
    DimensionSpec(
        name="life_stage",
        value_type="string",
        required=False,
        description="Life stage (embryo, juvenile, adult, senescent)",
    ),
    DimensionSpec(
        name="health_status",
        value_type="string",
        required=False,
        description="Health or condition status",
    ),
)


@dataclass(frozen=True, slots=True)
class BiologicalContext:
    """A biological context specification."""

    species: str
    organism_id: str
    ecosystem: str
    genus: str | None = None
    family: str | None = None
    population: str | None = None
    genetic_profile: str | None = None
    life_stage: str | None = None
    health_status: str | None = None
    note: str = ""

    def to_values(self, authority: ContextAuthority, source: str) -> tuple[ContextValue, ...]:
        values = {
            "species": self.species,
            "organism_id": self.organism_id,
            "ecosystem": self.ecosystem,
        }
        if self.genus:
            values["genus"] = self.genus
        if self.family:
            values["family"] = self.family
        if self.population:
            values["population"] = self.population
        if self.genetic_profile:
            values["genetic_profile"] = self.genetic_profile
        if self.life_stage:
            values["life_stage"] = self.life_stage
        if self.health_status:
            values["health_status"] = self.health_status
        if self.note:
            values["note"] = self.note
        return values_from_mapping(values, authority=authority, source=source)

    def to_declaration(
        self,
        namespace: str,
        natural_key: str,
        authority: ContextAuthority = ContextAuthority.OPERATIONAL,
        source: str = "biological_context",
        boundary: str = "universal",
        parent: str | None = None,
        description: str = "",
    ) -> ContextDeclaration:
        return ContextDeclaration(
            kind=ContextKind.BIOLOGICAL.value,
            namespace=namespace,
            natural_key=natural_key,
            values=self.to_values(authority, source),
            authority=authority,
            boundary=boundary,
            parent=parent,
            description=description or self.note,
        )


__all__ = [
    "BiologicalClassificationRank",
    "BiomeType",
    "BIOLOGICAL_DIMENSIONS",
    "BiologicalContext",
]