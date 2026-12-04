"""UCXI-000001 Part 01 — Universal Context Object (UCO).

The single authoritative entry point for the Universal Context Architecture.

The Universal Context Object is the composition of:
    * Taxonomy (Part 02) — what kinds of context exist (16 universal kinds)
    * Ontology (Part 03) — the structural shape of each kind (dimensions, types, rules)
    * Model (Part 04) — the immutable value types (ContextValue, ContextRecord, etc.)
    * Registry (Part 05) — the append-only registration authority
    * Resolution (Part 07) — precedence-based value determination with provenance

No other module imports these parts individually; they compose here.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from typing import Any

from engine.context.errors import (
    ContextError,
    ContextGraphError,
    ContextNotFoundError,
    ContextOnceViolation,
    ContextRegistrationError,
    ContextResolutionFailure,
    ContextAmbiguityError,
)
from engine.context.model import (
    ContextDeclaration,
    ContextRecord,
    ContextRelationEdge,
    ContextValue,
    Observer,
    ResolvedContext,
    values_from_mapping,
)
from engine.context.ontology import (
    ContextOntology,
    DimensionSpec,
    RelationRule,
    UNIVERSAL_ONTOLOGY,
)
from engine.context.registry import ContextRegistry
from engine.context.resolution import (
    ContextRequest,
    Candidate,
    candidates,
    resolve,
    resolve_kind,
    resolve_many,
    resolve_universal,
    try_resolve,
    resolution_report,
    values_of,
)
from engine.context.taxonomy import (
    ContextAuthority,
    ContextKind,
    ContextLifecycle,
    ContextRelation,
    ContextTaxon,
    ContextTaxonomy,
    ROOT_TAXON,
    UNIVERSAL_KINDS,
    UNIVERSAL_TAXA,
    UNIVERSAL_TAXONOMY,
)

# Re-export the canonical exceptions for callers
__all__ = [
    # Taxonomy (Part 02)
    "ROOT_TAXON",
    "ContextKind",
    "ContextAuthority",
    "ContextLifecycle",
    "ContextRelation",
    "ContextTaxon",
    "ContextTaxonomy",
    "UNIVERSAL_KINDS",
    "UNIVERSAL_TAXA",
    "UNIVERSAL_TAXONOMY",
    # Ontology (Part 03)
    "ContextOntology",
    "DimensionSpec",
    "RelationRule",
    "UNIVERSAL_ONTOLOGY",
    # Model (Part 04)
    "ContextValue",
    "values_from_mapping",
    "ContextDeclaration",
    "ContextRecord",
    "ContextRelationEdge",
    "Observer",
    "ResolvedContext",
    # Registry (Part 05)
    "ContextRegistry",
    # Resolution (Part 07)
    "ContextRequest",
    "Candidate",
    "candidates",
    "resolve",
    "resolve_kind",
    "resolve_many",
    "resolve_universal",
    "try_resolve",
    "resolution_report",
    "values_of",
    # Exceptions
    "ContextError",
    "ContextGraphError",
    "ContextNotFoundError",
    "ContextOnceViolation",
    "ContextRegistrationError",
    "ContextResolutionFailure",
    "ContextAmbiguityError",
    # Universal Context Object
    "UniversalContext",
]


@dataclass(frozen=True, slots=True)
class UniversalContext:
    """The Universal Context Object: a composed, ready-to-use context system.

    This is the single object applications and higher layers interact with. It
    composes the taxonomy, ontology, registry, and resolution into one coherent
    interface with sensible defaults (the universal seed) while remaining
    extensible for future context types.

    Usage:
        uco = UniversalContext()
        uco.register(declaration)
        resolved = uco.resolve(ContextKind.TEMPORAL, namespace="ucos.engine")
        all_contexts = uco.resolve_universal(namespace="ucos")
    """

    registry: ContextRegistry

    @classmethod
    def create(
        cls,
        *,
        taxonomy: ContextTaxonomy | None = None,
        ontology: ContextOntology | None = None,
        preload: Iterable[ContextDeclaration] = (),
    ) -> UniversalContext:
        """Build a UniversalContext, optionally with custom taxonomy/ontology.

        Args:
            taxonomy: Custom taxonomy (default: universal 16-kind taxonomy)
            ontology: Custom ontology (default: universal dimensions)
            preload: Declarations to register immediately after construction

        Returns:
            A ready-to-use UniversalContext instance.
        """
        registry = ContextRegistry(
            taxonomy=taxonomy or UNIVERSAL_TAXONOMY,
            ontology=ontology or UNIVERSAL_ONTOLOGY,
        )
        if preload:
            registry.register_all(preload)
        return cls(registry=registry)

    # -- registration --------------------------------------------------------- #

    def register(self, declaration: ContextDeclaration) -> ContextRecord:
        """Register one context declaration."""
        return self.registry.register(declaration)

    def register_all(self, declarations: Iterable[ContextDeclaration]) -> tuple[ContextRecord, ...]:
        """Register multiple declarations in order."""
        return self.registry.register_all(declarations)

    def declare_and_register(
        self,
        *,
        kind: str,
        namespace: str,
        natural_key: str,
        values: Mapping[str, Any],
        authority: ContextAuthority | str = ContextAuthority.OPERATIONAL,
        source: str,
        boundary: str = "universal",
        parent: str | None = None,
        description: str = "",
    ) -> ContextRecord:
        """Convenience: build a declaration and register it in one call."""
        authority_obj = ContextAuthority.coerce(authority)
        declaration = ContextDeclaration(
            kind=kind,
            namespace=namespace,
            natural_key=natural_key,
            values=values_from_mapping(values, authority=authority_obj, source=source),
            authority=authority_obj,
            boundary=boundary,
            parent=parent,
            description=description,
        )
        return self.register(declaration)

    # -- relations ------------------------------------------------------------ #

    def relate(
        self, relation: ContextRelation | str, source: str, target: str, *, note: str = ""
    ) -> ContextRelationEdge:
        """Create a relation between two registered contexts."""
        return self.registry.relate(relation, source, target, note=note)

    # -- lifecycle ------------------------------------------------------------ #

    def transition(self, context_id: str, target: ContextLifecycle | str) -> ContextRecord:
        """Advance a context's lifecycle stage."""
        return self.registry.transition(context_id, target)

    def supersede(self, context_id: str, declaration: ContextDeclaration) -> ContextRecord:
        """Register a successor for an existing context."""
        return self.registry.supersede(context_id, declaration)

    # -- resolution ----------------------------------------------------------- #

    def resolve(self, request: ContextRequest) -> ResolvedContext:
        """Resolve one context kind with full request control."""
        return resolve(self.registry, request)

    def resolve_kind(
        self,
        kind: ContextKind | str,
        *,
        namespace: str | None = None,
        boundary: str | None = None,
        observer: Observer | None = None,
        include_inactive: bool = False,
        dimensions: tuple[str, ...] = (),
    ) -> ResolvedContext:
        """Resolve one context kind with common options."""
        return resolve(
            self.registry,
            ContextRequest(
                kind=kind if isinstance(kind, str) else kind.value,
                namespace=namespace,
                boundary=boundary,
                observer=observer,
                include_inactive=include_inactive,
                dimensions=dimensions,
            ),
        )

    def resolve_many(
        self,
        kinds: Iterable[ContextKind | str] | None = None,
        *,
        namespace: str | None = None,
        boundary: str | None = None,
        observer: Observer | None = None,
    ) -> dict[str, ResolvedContext]:
        """Resolve multiple kinds, keyed by kind."""
        return resolve_many(self.registry, kinds, namespace=namespace, boundary=boundary, observer=observer)

    def resolve_universal(
        self,
        *,
        namespace: str | None = None,
        boundary: str | None = None,
        observer: Observer | None = None,
    ) -> dict[str, ResolvedContext]:
        """Resolve all 16 universal kinds, failing closed on any unresolvable."""
        return resolve_universal(self.registry, namespace=namespace, boundary=boundary, observer=observer)

    def try_resolve(self, request: ContextRequest) -> tuple[ResolvedContext | None, str]:
        """Resolve without raising; returns (resolved, error_message)."""
        return try_resolve(self.registry, request)

    def resolution_report(self) -> dict[str, Any]:
        """Deterministic survey of resolvability for every universal kind."""
        return resolution_report(self.registry)

    # -- queries -------------------------------------------------------------- #

    def has(self, context_id: str) -> bool:
        return self.registry.has(context_id)

    def get(self, context_id: str) -> ContextRecord:
        return self.registry.get(context_id)

    def find(self, context_id: str) -> ContextRecord | None:
        return self.registry.find(context_id)

    def records(self) -> tuple[ContextRecord, ...]:
        return self.registry.records()

    def by_kind(self, kind: ContextKind | str) -> tuple[ContextRecord, ...]:
        return self.registry.by_kind(kind)

    def by_namespace(self, namespace: str) -> tuple[ContextRecord, ...]:
        return self.registry.by_namespace(namespace)

    def by_boundary(self, boundary: str) -> tuple[ContextRecord, ...]:
        return self.registry.by_boundary(boundary)

    def by_lifecycle(self, stage: ContextLifecycle | str) -> tuple[ContextRecord, ...]:
        return self.registry.by_lifecycle(stage)

    def kinds(self) -> tuple[str, ...]:
        return self.registry.kinds()

    def boundaries(self) -> tuple[str, ...]:
        return self.registry.boundaries()

    def universal_coverage(self) -> dict[str, bool]:
        return self.registry.universal_coverage()

    def is_universally_covered(self) -> bool:
        return self.registry.is_universally_covered()

    # -- audit & integrity ---------------------------------------------------- #

    def audit(self) -> tuple:
        return self.registry.audit()

    def verify_audit(self) -> list[str]:
        return self.registry.verify_audit()

    def seal(self) -> str:
        return self.registry.seal()

    def summary(self) -> dict[str, Any]:
        return self.registry.summary()

    def to_dict(self) -> dict[str, Any]:
        return self.registry.to_dict()

    # -- taxonomy & ontology access ------------------------------------------- #

    @property
    def taxonomy(self) -> ContextTaxonomy:
        return self.registry.taxonomy

    @property
    def ontology(self) -> ContextOntology:
        return self.registry.ontology

    def extend_taxonomy(self, taxon: ContextTaxon) -> UniversalContext:
        """Return a new UniversalContext with an extended taxonomy."""
        new_taxonomy = self.registry.taxonomy.extend(taxon)
        new_registry = ContextRegistry(taxonomy=new_taxonomy, ontology=self.registry.ontology)
        # Copy existing records to the new registry
        for record in self.registry.records():
            new_registry._records[record.context_id] = record
            new_registry._substance[self.registry.substance_hash(record)] = record.context_id
        for edge in self.registry.relations():
            new_registry._relations[edge.edge_id] = edge
        new_registry._audit = list(self.registry.audit())
        return UniversalContext(registry=new_registry)

    def extend_ontology(self, kind: str, dimensions: Iterable[DimensionSpec]) -> UniversalContext:
        """Return a new UniversalContext with an extended ontology."""
        new_ontology = self.registry.ontology.extend(kind, dimensions)
        new_registry = ContextRegistry(taxonomy=self.registry.taxonomy, ontology=new_ontology)
        for record in self.registry.records():
            new_registry._records[record.context_id] = record
            new_registry._substance[self.registry.substance_hash(record)] = record.context_id
        for edge in self.registry.relations():
            new_registry._relations[edge.edge_id] = edge
        new_registry._audit = list(self.registry.audit())
        return UniversalContext(registry=new_registry)