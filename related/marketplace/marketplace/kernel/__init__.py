"""Marketplace kernel: canonical primitives and governance infrastructure."""

from . import authorization, errors, events, identifiers, money, persistence, registry, saga, state
from .authorization import (
    AuditChain,
    AuthorizationContext,
    AuthorizationResolver,
    Clock,
    EvidenceRecord,
    EvidenceStore,
    FailingAuthorizationResolver,
    ProvenanceRecord,
)
from .errors import MarketplaceError
from .events import CONTRACTS, Event, EventBus, EventContract, emit, register_event
from .identifiers import content_hash, generate, validate
from .money import Currency, Money, sum_money, zero
from .persistence import InMemoryStore, SqlProjectionStore
from .registry import (
    CAPABILITIES,
    CONCEPTS,
    INVARIANTS,
    REQUIREMENTS,
    CapabilityRecord,
    ConceptRecord,
    InvariantRecord,
    RequirementRecord,
)
from .saga import IdempotencyStore, Saga, SagaStep
from .state import REGISTRY, Stateful, StateMachine, register_machine

__all__ = [
    "CAPABILITIES",
    "CONCEPTS",
    "CONTRACTS",
    "INVARIANTS",
    "REGISTRY",
    "REQUIREMENTS",
    "AuditChain",
    "AuthorizationContext",
    "AuthorizationResolver",
    "CapabilityRecord",
    "Clock",
    "ConceptRecord",
    "Currency",
    "Event",
    "EventBus",
    "EventContract",
    "EvidenceRecord",
    "EvidenceStore",
    "FailingAuthorizationResolver",
    "IdempotencyStore",
    "InMemoryStore",
    "InvariantRecord",
    "MarketplaceError",
    "Money",
    "ProvenanceRecord",
    "RequirementRecord",
    "Saga",
    "SagaStep",
    "SqlProjectionStore",
    "StateMachine",
    "Stateful",
    "authorization",
    "content_hash",
    "emit",
    "errors",
    "events",
    "generate",
    "identifiers",
    "money",
    "persistence",
    "register_event",
    "register_machine",
    "registry",
    "saga",
    "state",
    "sum_money",
    "validate",
    "zero",
]
