"""
Identity Resolution Engine for UCOS Ω∞
Implements deterministic identity minting, resolution, and management per CXL-05.
"""

from dataclasses import dataclass, field
from typing import Dict, List, Optional, Any, Set
from enum import Enum
import hashlib
import json
import time
import uuid
from abc import ABC, abstractmethod
from collections import defaultdict


class IdentityKind(str, Enum):
    """Kinds of identities in the system."""
    PERSON = "person"
    ORGANIZATION = "organization"
    AGENT = "agent"
    SERVICE = "service"
    DEVICE = "device"
    RESOURCE = "resource"
    GROUP = "group"
    ROLE = "role"


class IdentityStatus(str, Enum):
    """Status of an identity."""
    ACTIVE = "active"
    INACTIVE = "inactive"
    SUSPENDED = "suspended"
    ARCHIVED = "archived"
    PENDING_VERIFICATION = "pending_verification"


class VerificationLevel(str, Enum):
    """Identity verification levels."""
    UNVERIFIED = "unverified"
    EMAIL_VERIFIED = "email_verified"
    PHONE_VERIFIED = "phone_verified"
    DOCUMENT_VERIFIED = "document_verified"
    BIOMETRIC_VERIFIED = "biometric_verified"
    IN_PERSON_VERIFIED = "in_person_verified"


@dataclass
class IdentityAttribute:
    """A verifiable attribute of an identity."""
    attribute_id: str
    name: str
    value: Any
    verified: bool = False
    verification_level: VerificationLevel = VerificationLevel.UNVERIFIED
    verified_at: Optional[float] = None
    verified_by: Optional[str] = None
    expires_at: Optional[float] = None
    metadata: Dict[str, Any] = field(default_factory=dict)

    def is_valid(self) -> bool:
        if not self.verified:
            return False
        if self.expires_at and time.time() > self.expires_at:
            return False
        return True

    def to_dict(self) -> Dict[str, Any]:
        return {
            "attribute_id": self.attribute_id,
            "name": self.name,
            "value": self.value,
            "verified": self.verified,
            "verification_level": self.verification_level.value,
            "verified_at": self.verified_at,
            "verified_by": self.verified_by,
            "expires_at": self.expires_at,
            "metadata": self.metadata
        }


@dataclass
class Identity:
    """Core identity object with deterministic minting per CXL-05."""
    identity_id: str  # Deterministic: hash(kind, namespace, natural_key)
    kind: IdentityKind
    namespace: str
    natural_key: str  # Business key that uniquely identifies within namespace
    display_name: str
    status: IdentityStatus = IdentityStatus.ACTIVE
    verification_level: VerificationLevel = VerificationLevel.UNVERIFIED
    attributes: Dict[str, IdentityAttribute] = field(default_factory=dict)
    relationships: Dict[str, List[str]] = field(default_factory=dict)  # relationship_type -> [identity_ids]
    created_at: float = field(default_factory=time.time)
    updated_at: float = field(default_factory=time.time)
    last_verified_at: Optional[float] = None
    metadata: Dict[str, Any] = field(default_factory=dict)

    @classmethod
    def mint(cls, kind: IdentityKind, namespace: str, natural_key: str, display_name: str = "") -> "Identity":
        """Mint a deterministic identity per CXL-05: hash(kind, namespace, natural_key)."""
        key_data = f"{kind.value}:{namespace}:{natural_key}"
        identity_id = hashlib.sha256(key_data.encode()).hexdigest()[:24]
        return cls(
            identity_id=identity_id,
            kind=kind,
            namespace=namespace,
            natural_key=natural_key,
            display_name=display_name or natural_key
        )

    def add_attribute(self, attribute: IdentityAttribute) -> None:
        self.attributes[attribute.attribute_id] = attribute
        self.updated_at = time.time()

    def verify_attribute(self, attribute_id: str, verification_level: VerificationLevel, verified_by: str) -> bool:
        if attribute_id in self.attributes:
            attr = self.attributes[attribute_id]
            attr.verified = True
            attr.verification_level = verification_level
            attr.verified_at = time.time()
            attr.verified_by = verified_by
            self.updated_at = time.time()
            self.last_verified_at = time.time()
            self._recompute_verification_level()
            return True
        return False

    def _recompute_verification_level(self) -> None:
        levels = [a.verification_level for a in self.attributes.values() if a.verified]
        if not levels:
            self.verification_level = VerificationLevel.UNVERIFIED
        elif VerificationLevel.IN_PERSON_VERIFIED in levels:
            self.verification_level = VerificationLevel.IN_PERSON_VERIFIED
        elif VerificationLevel.BIOMETRIC_VERIFIED in levels:
            self.verification_level = VerificationLevel.BIOMETRIC_VERIFIED
        elif VerificationLevel.DOCUMENT_VERIFIED in levels:
            self.verification_level = VerificationLevel.DOCUMENT_VERIFIED
        elif VerificationLevel.PHONE_VERIFIED in levels:
            self.verification_level = VerificationLevel.PHONE_VERIFIED
        elif VerificationLevel.EMAIL_VERIFIED in levels:
            self.verification_level = VerificationLevel.EMAIL_VERIFIED

    def add_relationship(self, relationship_type: str, target_identity_id: str) -> None:
        if relationship_type not in self.relationships:
            self.relationships[relationship_type] = []
        if target_identity_id not in self.relationships[relationship_type]:
            self.relationships[relationship_type].append(target_identity_id)
            self.updated_at = time.time()

    def remove_relationship(self, relationship_type: str, target_identity_id: str) -> bool:
        if relationship_type in self.relationships:
            if target_identity_id in self.relationships[relationship_type]:
                self.relationships[relationship_type].remove(target_identity_id)
                self.updated_at = time.time()
                return True
        return False

    def to_dict(self) -> Dict[str, Any]:
        return {
            "identity_id": self.identity_id,
            "kind": self.kind.value,
            "namespace": self.namespace,
            "natural_key": self.natural_key,
            "display_name": self.display_name,
            "status": self.status.value,
            "verification_level": self.verification_level.value,
            "attributes": {k: v.to_dict() for k, v in self.attributes.items()},
            "relationships": self.relationships,
            "created_at": self.created_at,
            "updated_at": self.updated_at,
            "last_verified_at": self.last_verified_at,
            "metadata": self.metadata
        }

    @classmethod
    def from_dict(cls, data: Dict[str, Any]) -> "Identity":
        identity = cls(
            identity_id=data["identity_id"],
            kind=IdentityKind(data["kind"]),
            namespace=data["namespace"],
            natural_key=data["natural_key"],
            display_name=data["display_name"],
            status=IdentityStatus(data.get("status", "active")),
            verification_level=VerificationLevel(data.get("verification_level", "unverified")),
            created_at=data.get("created_at", time.time()),
            updated_at=data.get("updated_at", time.time()),
            last_verified_at=data.get("last_verified_at"),
            metadata=data.get("metadata", {})
        )
        identity.relationships = data.get("relationships", {})
        for attr_id, attr_data in data.get("attributes", {}).items():
            identity.attributes[attr_id] = IdentityAttribute(
                attribute_id=attr_data["attribute_id"],
                name=attr_data["name"],
                value=attr_data["value"],
                verified=attr_data.get("verified", False),
                verification_level=VerificationLevel(attr_data.get("verification_level", "unverified")),
                verified_at=attr_data.get("verified_at"),
                verified_by=attr_data.get("verified_by"),
                expires_at=attr_data.get("expires_at"),
                metadata=attr_data.get("metadata", {})
            )
        return identity


class IdentityStore(ABC):
    """Abstract identity store."""

    @abstractmethod
    def save(self, identity: Identity) -> None:
        pass

    @abstractmethod
    def get(self, identity_id: str) -> Optional[Identity]:
        pass

    @abstractmethod
    def find_by_natural_key(self, kind: IdentityKind, namespace: str, natural_key: str) -> Optional[Identity]:
        pass

    @abstractmethod
    def query(self, filters: Dict[str, Any], limit: int = 100) -> List[Identity]:
        pass

    @abstractmethod
    def delete(self, identity_id: str) -> bool:
        pass


class InMemoryIdentityStore(IdentityStore):
    """In-memory identity store for development/testing."""

    def __init__(self):
        self._identities: Dict[str, Identity] = {}
        self._index: Dict[str, Dict[str, Dict[str, str]]] = defaultdict(lambda: defaultdict(dict))  # kind -> namespace -> natural_key -> identity_id

    def save(self, identity: Identity) -> None:
        self._identities[identity.identity_id] = identity
        self._index[identity.kind.value][identity.namespace][identity.natural_key] = identity.identity_id

    def get(self, identity_id: str) -> Optional[Identity]:
        return self._identities.get(identity_id)

    def find_by_natural_key(self, kind: IdentityKind, namespace: str, natural_key: str) -> Optional[Identity]:
        identity_id = self._index.get(kind.value, {}).get(namespace, {}).get(natural_key)
        if identity_id:
            return self._identities.get(identity_id)
        return None

    def query(self, filters: Dict[str, Any], limit: int = 100) -> List[Identity]:
        results = []
        for identity in self._identities.values():
            match = True
            for key, value in filters.items():
                if key == "kind" and identity.kind != value:
                    match = False
                    break
                elif key == "namespace" and identity.namespace != value:
                    match = False
                    break
                elif key == "status" and identity.status != value:
                    match = False
                    break
                elif key == "verification_level" and identity.verification_level != value:
                    match = False
                    break
            if match:
                results.append(identity)
                if len(results) >= limit:
                    break
        return results

    def delete(self, identity_id: str) -> bool:
        identity = self._identities.pop(identity_id, None)
        if identity:
            self._index[identity.kind.value][identity.namespace].pop(identity.natural_key, None)
            return True
        return False


class IdentityResolutionEngine:
    """Engine for identity resolution, minting, and management."""

    def __init__(self, store: Optional[IdentityStore] = None):
        self.store = store or InMemoryIdentityStore()
        self._resolution_cache: Dict[str, Identity] = {}

    def mint_or_get(self, kind: IdentityKind, namespace: str, natural_key: str, display_name: str = "") -> Identity:
        """Mint a new identity or get existing one (idempotent per CXL-05)."""
        # Try to find existing
        existing = self.store.find_by_natural_key(kind, namespace, natural_key)
        if existing:
            if display_name and existing.display_name != display_name:
                existing.display_name = display_name
                existing.updated_at = time.time()
                self.store.save(existing)
            return existing

        # Mint new deterministic identity
        identity = Identity.mint(kind, namespace, natural_key, display_name)
        self.store.save(identity)
        return identity

    def resolve(self, identity_id: str) -> Optional[Identity]:
        """Resolve an identity by its ID."""
        if identity_id in self._resolution_cache:
            return self._resolution_cache[identity_id]
        identity = self.store.get(identity_id)
        if identity:
            self._resolution_cache[identity_id] = identity
        return identity

    def resolve_by_natural_key(self, kind: IdentityKind, namespace: str, natural_key: str) -> Optional[Identity]:
        """Resolve an identity by its natural key."""
        return self.store.find_by_natural_key(kind, namespace, natural_key)

    def update_identity(self, identity: Identity) -> Identity:
        """Update an identity."""
        identity.updated_at = time.time()
        self.store.save(identity)
        self._resolution_cache[identity.identity_id] = identity
        return identity

    def verify_attribute(self, identity_id: str, attribute_id: str, verification_level: VerificationLevel, verified_by: str) -> bool:
        """Verify an identity attribute."""
        identity = self.resolve(identity_id)
        if not identity:
            return False
        result = identity.verify_attribute(attribute_id, verification_level, verified_by)
        if result:
            self.store.save(identity)
            self._resolution_cache[identity_id] = identity
        return result

    def add_relationship(self, identity_id: str, relationship_type: str, target_identity_id: str) -> bool:
        """Add a relationship between identities."""
        identity = self.resolve(identity_id)
        target = self.resolve(target_identity_id)
        if not identity or not target:
            return False
        identity.add_relationship(relationship_type, target_identity_id)
        self.store.save(identity)
        self._resolution_cache[identity_id] = identity
        return True

    def remove_relationship(self, identity_id: str, relationship_type: str, target_identity_id: str) -> bool:
        """Remove a relationship between identities."""
        identity = self.resolve(identity_id)
        if not identity:
            return False
        result = identity.remove_relationship(relationship_type, target_identity_id)
        if result:
            self.store.save(identity)
            self._resolution_cache[identity_id] = identity
        return result

    def get_relationships(self, identity_id: str, relationship_type: Optional[str] = None) -> Dict[str, List[str]]:
        """Get relationships for an identity."""
        identity = self.resolve(identity_id)
        if not identity:
            return {}
        if relationship_type:
            return {relationship_type: identity.relationships.get(relationship_type, [])}
        return identity.relationships

    def find_related(self, identity_id: str, relationship_type: str, depth: int = 1) -> List[Identity]:
        """Find related identities up to a depth."""
        if depth <= 0:
            return []
        identity = self.resolve(identity_id)
        if not identity:
            return []
        related_ids = identity.relationships.get(relationship_type, [])
        results = []
        for rid in related_ids:
            related = self.resolve(rid)
            if related:
                results.append(related)
                if depth > 1:
                    results.extend(self.find_related(rid, relationship_type, depth - 1))
        return results

    def search(self, filters: Dict[str, Any], limit: int = 100) -> List[Identity]:
        """Search identities with filters."""
        return self.store.query(filters, limit)

    def deactivate(self, identity_id: str) -> bool:
        """Deactivate an identity."""
        identity = self.resolve(identity_id)
        if not identity:
            return False
        identity.status = IdentityStatus.INACTIVE
        identity.updated_at = time.time()
        self.store.save(identity)
        self._resolution_cache[identity_id] = identity
        return True

    def activate(self, identity_id: str) -> bool:
        """Activate an identity."""
        identity = self.resolve(identity_id)
        if not identity:
            return False
        identity.status = IdentityStatus.ACTIVE
        identity.updated_at = time.time()
        self.store.save(identity)
        self._resolution_cache[identity_id] = identity
        return True

    def suspend(self, identity_id: str) -> bool:
        """Suspend an identity."""
        identity = self.resolve(identity_id)
        if not identity:
            return False
        identity.status = IdentityStatus.SUSPENDED
        identity.updated_at = time.time()
        self.store.save(identity)
        self._resolution_cache[identity_id] = identity
        return True

    def get_identity_tree(self, identity_id: str, max_depth: int = 3) -> Dict[str, Any]:
        """Get identity with relationship tree."""
        identity = self.resolve(identity_id)
        if not identity:
            return {}
        result = identity.to_dict()
        result["relationship_tree"] = self._build_tree(identity_id, max_depth)
        return result

    def _build_tree(self, identity_id: str, depth: int, visited: Optional[Set[str]] = None) -> Dict[str, Any]:
        if depth <= 0:
            return {}
        if visited is None:
            visited = set()
        if identity_id in visited:
            return {"cycle": True}
        visited.add(identity_id)

        identity = self.resolve(identity_id)
        if not identity:
            return {}

        tree = {}
        for rel_type, targets in identity.relationships.items():
            tree[rel_type] = []
            for target_id in targets:
                if target_id not in visited:
                    target = self.resolve(target_id)
                    if target:
                        tree[rel_type].append({
                            "identity_id": target_id,
                            "display_name": target.display_name,
                            "kind": target.kind.value,
                            "children": self._build_tree(target_id, depth - 1, visited.copy())
                        })
        return tree


# Default engine instance
_default_resolution_engine: Optional[IdentityResolutionEngine] = None


def get_identity_resolution_engine(store: Optional[IdentityStore] = None) -> IdentityResolutionEngine:
    """Get or create the default identity resolution engine."""
    global _default_resolution_engine
    if _default_resolution_engine is None:
        _default_resolution_engine = IdentityResolutionEngine(store)
    return _default_resolution_engine


def mint_identity(kind: IdentityKind, namespace: str, natural_key: str, display_name: str = "") -> Identity:
    """Convenience function to mint or get an identity."""
    engine = get_identity_resolution_engine()
    return engine.mint_or_get(kind, namespace, natural_key, display_name)


def resolve_identity(identity_id: str) -> Optional[Identity]:
    """Convenience function to resolve an identity."""
    engine = get_identity_resolution_engine()
    return engine.resolve(identity_id)