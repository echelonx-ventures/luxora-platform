"""
Security Models Engine for UCOS Ω∞
Implements security models: RBAC, ABAC, PBAC, zero-trust, and compliance frameworks.
"""

from dataclasses import dataclass, field
from typing import Dict, List, Optional, Any, Set, Callable
from enum import Enum
import hashlib
import json
import time
import secrets
from abc import ABC, abstractmethod
from collections import defaultdict


class SecurityModelType(str, Enum):
    """Types of security models."""
    RBAC = "rbac"           # Role-Based Access Control
    ABAC = "abac"           # Attribute-Based Access Control
    PBAC = "pbac"           # Policy-Based Access Control
    ZERO_TRUST = "zero_trust"
    CAPABILITY = "capability"
    MAC = "mac"             # Mandatory Access Control
    DAC = "dac"             # Discretionary Access Control


class Effect(str, Enum):
    """Policy effect."""
    ALLOW = "allow"
    DENY = "deny"


class Action(str, Enum):
    """Standard actions."""
    CREATE = "create"
    READ = "read"
    UPDATE = "update"
    DELETE = "delete"
    EXECUTE = "execute"
    ADMIN = "admin"
    DELEGATE = "delegate"


@dataclass
class Subject:
    """A security subject (user, service, device)."""
    subject_id: str
    subject_type: str  # user, service, device, group
    attributes: Dict[str, Any] = field(default_factory=dict)
    roles: List[str] = field(default_factory=list)
    groups: List[str] = field(default_factory=list)
    metadata: Dict[str, Any] = field(default_factory=dict)

    def has_role(self, role: str) -> bool:
        return role in self.roles

    def has_attribute(self, name: str, value: Any = None) -> bool:
        if name not in self.attributes:
            return False
        if value is None:
            return True
        return self.attributes[name] == value

    def to_dict(self) -> Dict[str, Any]:
        return {
            "subject_id": self.subject_id,
            "subject_type": self.subject_type,
            "attributes": self.attributes,
            "roles": self.roles,
            "groups": self.groups,
            "metadata": self.metadata
        }


@dataclass
class Resource:
    """A security resource."""
    resource_id: str
    resource_type: str
    owner_id: Optional[str] = None
    attributes: Dict[str, Any] = field(default_factory=dict)
    labels: Dict[str, str] = field(default_factory=dict)
    metadata: Dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> Dict[str, Any]:
        return {
            "resource_id": self.resource_id,
            "resource_type": self.resource_type,
            "owner_id": self.owner_id,
            "attributes": self.attributes,
            "labels": self.labels,
            "metadata": self.metadata
        }


@dataclass
class Permission:
    """A permission granting access."""
    permission_id: str
    action: Action
    resource_type: str
    resource_id: Optional[str] = None  # None means all resources of type
    conditions: Dict[str, Any] = field(default_factory=dict)
    effect: Effect = Effect.ALLOW
    priority: int = 0
    granted_by: Optional[str] = None
    granted_at: float = field(default_factory=time.time)
    expires_at: Optional[float] = None
    metadata: Dict[str, Any] = field(default_factory=dict)

    def is_valid(self) -> bool:
        if self.expires_at and time.time() > self.expires_at:
            return False
        return True

    def matches(self, action: Action, resource: Resource) -> bool:
        if not self.is_valid():
            return False
        if self.action != action and self.action != Action.ADMIN:
            return False
        if self.resource_type != resource.resource_type:
            return False
        if self.resource_id and self.resource_id != resource.resource_id:
            return False
        # Check conditions
        for key, expected in self.conditions.items():
            if key not in resource.attributes:
                return False
            if resource.attributes[key] != expected:
                return False
        return True

    def to_dict(self) -> Dict[str, Any]:
        return {
            "permission_id": self.permission_id,
            "action": self.action.value,
            "resource_type": self.resource_type,
            "resource_id": self.resource_id,
            "conditions": self.conditions,
            "effect": self.effect.value,
            "priority": self.priority,
            "granted_by": self.granted_by,
            "granted_at": self.granted_at,
            "expires_at": self.expires_at,
            "metadata": self.metadata
        }


@dataclass
class Role:
    """A role with permissions."""
    role_id: str
    name: str
    description: str
    permissions: List[str] = field(default_factory=list)  # permission_ids
    parent_roles: List[str] = field(default_factory=list)
    metadata: Dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> Dict[str, Any]:
        return {
            "role_id": self.role_id,
            "name": self.name,
            "description": self.description,
            "permissions": self.permissions,
            "parent_roles": self.parent_roles,
            "metadata": self.metadata
        }


@dataclass
class Policy:
    """A policy for PBAC/ABAC."""
    policy_id: str
    name: str
    description: str
    model_type: SecurityModelType
    effect: Effect
    subject_match: Dict[str, Any] = field(default_factory=dict)  # Conditions on subject
    resource_match: Dict[str, Any] = field(default_factory=dict)  # Conditions on resource
    action_match: List[Action] = field(default_factory=list)
    environment_match: Dict[str, Any] = field(default_factory=dict)  # Time, location, etc.
    obligations: List[Dict[str, Any]] = field(default_factory=list)  # Required actions
    advice: List[Dict[str, Any]] = field(default_factory=list)  # Recommendations
    priority: int = 0
    enabled: bool = True
    valid_from: Optional[float] = None
    valid_until: Optional[float] = None
    metadata: Dict[str, Any] = field(default_factory=dict)

    def is_valid(self) -> bool:
        if not self.enabled:
            return False
        now = time.time()
        if self.valid_from and now < self.valid_from:
            return False
        if self.valid_until and now > self.valid_until:
            return False
        return True

    def matches(self, subject: Subject, resource: Resource, action: Action, environment: Dict[str, Any]) -> bool:
        if not self.is_valid():
            return False
        if self.action_match and action not in self.action_match:
            return False
        # Check subject match
        for key, expected in self.subject_match.items():
            if key == "roles":
                if not any(r in subject.roles for r in expected):
                    return False
            elif key == "groups":
                if not any(g in subject.groups for g in expected):
                    return False
            elif key == "attributes":
                for attr_name, attr_value in expected.items():
                    if not subject.has_attribute(attr_name, attr_value):
                        return False
            else:
                if not subject.has_attribute(key, expected):
                    return False
        # Check resource match
        for key, expected in self.resource_match.items():
            if key == "labels":
                for label_key, label_value in expected.items():
                    if resource.labels.get(label_key) != label_value:
                        return False
            elif key == "attributes":
                for attr_name, attr_value in expected.items():
                    if resource.attributes.get(attr_name) != attr_value:
                        return False
            else:
                if resource.attributes.get(key) != expected:
                    return False
        # Check environment match
        for key, expected in self.environment_match.items():
            if environment.get(key) != expected:
                return False
        return True

    def to_dict(self) -> Dict[str, Any]:
        return {
            "policy_id": self.policy_id,
            "name": self.name,
            "description": self.description,
            "model_type": self.model_type.value,
            "effect": self.effect.value,
            "subject_match": self.subject_match,
            "resource_match": self.resource_match,
            "action_match": [a.value for a in self.action_match],
            "environment_match": self.environment_match,
            "obligations": self.obligations,
            "advice": self.advice,
            "priority": self.priority,
            "enabled": self.enabled,
            "valid_from": self.valid_from,
            "valid_until": self.valid_until,
            "metadata": self.metadata
        }


@dataclass
class AccessDecision:
    """Result of an access check."""
    allowed: bool
    decision_id: str
    subject_id: str
    resource_id: str
    action: Action
    matched_policies: List[str] = field(default_factory=list)
    matched_permissions: List[str] = field(default_factory=list)
    matched_roles: List[str] = field(default_factory=list)
    obligations: List[Dict[str, Any]] = field(default_factory=list)
    advice: List[Dict[str, Any]] = field(default_factory=list)
    evaluated_at: float = field(default_factory=time.time)
    metadata: Dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> Dict[str, Any]:
        return {
            "allowed": self.allowed,
            "decision_id": self.decision_id,
            "subject_id": self.subject_id,
            "resource_id": self.resource_id,
            "action": self.action.value,
            "matched_policies": self.matched_policies,
            "matched_permissions": self.matched_permissions,
            "matched_roles": self.matched_roles,
            "obligations": self.obligations,
            "advice": self.advice,
            "evaluated_at": self.evaluated_at,
            "metadata": self.metadata
        }


class SecurityEngine:
    """Unified security engine supporting multiple models."""

    def __init__(self):
        self.subjects: Dict[str, Subject] = {}
        self.resources: Dict[str, Resource] = {}
        self.permissions: Dict[str, Permission] = {}
        self.roles: Dict[str, Role] = {}
        self.policies: Dict[str, Policy] = {}
        self._role_hierarchy_cache: Dict[str, Set[str]] = {}
        self._permission_cache: Dict[str, List[Permission]] = {}

    # Subject management
    def add_subject(self, subject: Subject) -> None:
        self.subjects[subject.subject_id] = subject
        self._permission_cache.clear()

    def get_subject(self, subject_id: str) -> Optional[Subject]:
        return self.subjects.get(subject_id)

    def remove_subject(self, subject_id: str) -> bool:
        if subject_id in self.subjects:
            del self.subjects[subject_id]
            self._permission_cache.clear()
            return True
        return False

    # Resource management
    def add_resource(self, resource: Resource) -> None:
        self.resources[resource.resource_id] = resource

    def get_resource(self, resource_id: str) -> Optional[Resource]:
        return self.resources.get(resource_id)

    def remove_resource(self, resource_id: str) -> bool:
        if resource_id in self.resources:
            del self.resources[resource_id]
            return True
        return False

    # Permission management
    def add_permission(self, permission: Permission) -> None:
        self.permissions[permission.permission_id] = permission
        self._permission_cache.clear()

    def get_permission(self, permission_id: str) -> Optional[Permission]:
        return self.permissions.get(permission_id)

    def remove_permission(self, permission_id: str) -> bool:
        if permission_id in self.permissions:
            del self.permissions[permission_id]
            self._permission_cache.clear()
            return True
        return False

    def get_permissions_for_subject(self, subject_id: str) -> List[Permission]:
        """Get all effective permissions for a subject (including roles)."""
        if subject_id in self._permission_cache:
            return self._permission_cache[subject_id]

        subject = self.subjects.get(subject_id)
        if not subject:
            return []

        all_permissions = []

        # Direct permissions (would need a subject-permission mapping)
        # For now, collect from roles
        all_roles = self._get_all_roles(subject)
        for role_id in all_roles:
            role = self.roles.get(role_id)
            if role:
                for perm_id in role.permissions:
                    perm = self.permissions.get(perm_id)
                    if perm and perm.is_valid():
                        all_permissions.append(perm)

        # Sort by priority (higher first)
        all_permissions.sort(key=lambda p: -p.priority)
        self._permission_cache[subject_id] = all_permissions
        return all_permissions

    def _get_all_roles(self, subject: Subject) -> Set[str]:
        """Get all roles including inherited."""
        if subject.subject_id in self._role_hierarchy_cache:
            return self._role_hierarchy_cache[subject.subject_id]

        all_roles = set(subject.roles)
        for role_id in subject.roles:
            all_roles.update(self._get_inherited_roles(role_id))

        self._role_hierarchy_cache[subject.subject_id] = all_roles
        return all_roles

    def _get_inherited_roles(self, role_id: str) -> Set[str]:
        """Get all parent roles recursively."""
        role = self.roles.get(role_id)
        if not role:
            return set()
        inherited = set(role.parent_roles)
        for parent_id in role.parent_roles:
            inherited.update(self._get_inherited_roles(parent_id))
        return inherited

    # Role management
    def add_role(self, role: Role) -> None:
        self.roles[role.role_id] = role
        self._role_hierarchy_cache.clear()
        self._permission_cache.clear()

    def get_role(self, role_id: str) -> Optional[Role]:
        return self.roles.get(role_id)

    def remove_role(self, role_id: str) -> bool:
        if role_id in self.roles:
            del self.roles[role_id]
            self._role_hierarchy_cache.clear()
            self._permission_cache.clear()
            return True
        return False

    def assign_role(self, subject_id: str, role_id: str) -> bool:
        subject = self.subjects.get(subject_id)
        role = self.roles.get(role_id)
        if not subject or not role:
            return False
        if role_id not in subject.roles:
            subject.roles.append(role_id)
            self._role_hierarchy_cache.clear()
            self._permission_cache.clear()
        return True

    def revoke_role(self, subject_id: str, role_id: str) -> bool:
        subject = self.subjects.get(subject_id)
        if not subject:
            return False
        if role_id in subject.roles:
            subject.roles.remove(role_id)
            self._role_hierarchy_cache.clear()
            self._permission_cache.clear()
            return True
        return False

    # Policy management
    def add_policy(self, policy: Policy) -> None:
        self.policies[policy.policy_id] = policy

    def get_policy(self, policy_id: str) -> Optional[Policy]:
        return self.policies.get(policy_id)

    def remove_policy(self, policy_id: str) -> bool:
        if policy_id in self.policies:
            del self.policies[policy_id]
            return True
        return False

    def get_applicable_policies(self, model_type: SecurityModelType) -> List[Policy]:
        return [p for p in self.policies.values() if p.model_type == model_type and p.is_valid()]

    # Access control
    def check_access(
        self,
        subject_id: str,
        resource_id: str,
        action: Action,
        environment: Optional[Dict[str, Any]] = None
    ) -> AccessDecision:
        """Check access using all enabled models."""
        environment = environment or {}
        subject = self.subjects.get(subject_id)
        resource = self.resources.get(resource_id)

        if not subject:
            return AccessDecision(
                allowed=False,
                decision_id=self._gen_decision_id(),
                subject_id=subject_id,
                resource_id=resource_id,
                action=action,
                metadata={"reason": "Subject not found"}
            )
        if not resource:
            return AccessDecision(
                allowed=False,
                decision_id=self._gen_decision_id(),
                subject_id=subject_id,
                resource_id=resource_id,
                action=action,
                metadata={"reason": "Resource not found"}
            )

        decision = AccessDecision(
            allowed=False,
            decision_id=self._gen_decision_id(),
            subject_id=subject_id,
            resource_id=resource_id,
            action=action
        )

        # Check explicit deny permissions first (highest priority)
        permissions = self.get_permissions_for_subject(subject_id)
        for perm in permissions:
            if perm.effect == Effect.DENY and perm.matches(action, resource):
                decision.allowed = False
                decision.matched_permissions.append(perm.permission_id)
                return decision

        # Check allow permissions
        for perm in permissions:
            if perm.effect == Effect.ALLOW and perm.matches(action, resource):
                decision.allowed = True
                decision.matched_permissions.append(perm.permission_id)

        # Check policies (PBAC/ABAC)
        for policy in self.policies.values():
            if policy.is_valid() and policy.matches(subject, resource, action, environment):
                decision.matched_policies.append(policy.policy_id)
                if policy.effect == Effect.DENY:
                    decision.allowed = False
                    return decision
                elif policy.effect == Effect.ALLOW:
                    decision.allowed = True
                    decision.obligations.extend(policy.obligations)
                    decision.advice.extend(policy.advice)

        # Check roles
        for role_id in self._get_all_roles(subject):
            decision.matched_roles.append(role_id)

        return decision

    def _gen_decision_id(self) -> str:
        return hashlib.sha256(f"{time.time()}:{secrets.token_bytes(16)}".encode()).hexdigest()[:16]

    # Zero-trust evaluation
    def evaluate_zero_trust(
        self,
        subject_id: str,
        resource_id: str,
        action: Action,
        context: Dict[str, Any]
    ) -> AccessDecision:
        """Evaluate access using zero-trust principles (never trust, always verify)."""
        # In zero-trust, we require explicit verification for each request
        environment = context.copy()
        environment["zero_trust"] = True
        environment["request_id"] = context.get("request_id", self._gen_decision_id())
        environment["device_trust_score"] = context.get("device_trust_score", 0)
        environment["network_trust_score"] = context.get("network_trust_score", 0)
        environment["behavioral_score"] = context.get("behavioral_score", 0)

        # Require minimum trust scores
        min_device_score = context.get("min_device_score", 0.7)
        min_network_score = context.get("min_network_score", 0.5)
        min_behavioral_score = context.get("min_behavioral_score", 0.6)

        if environment["device_trust_score"] < min_device_score:
            return AccessDecision(
                allowed=False,
                decision_id=self._gen_decision_id(),
                subject_id=subject_id,
                resource_id=resource_id,
                action=action,
                metadata={"reason": "Insufficient device trust score"}
            )

        if environment["network_trust_score"] < min_network_score:
            return AccessDecision(
                allowed=False,
                decision_id=self._gen_decision_id(),
                subject_id=subject_id,
                resource_id=resource_id,
                action=action,
                metadata={"reason": "Insufficient network trust score"}
            )

        if environment["behavioral_score"] < min_behavioral_score:
            return AccessDecision(
                allowed=False,
                decision_id=self._gen_decision_id(),
                subject_id=subject_id,
                resource_id=resource_id,
                action=action,
                metadata={"reason": "Insufficient behavioral score"}
            )

        # If trust scores pass, evaluate normally
        return self.check_access(subject_id, resource_id, action, environment)


# Default engine instance
_default_security_engine: Optional[SecurityEngine] = None


def get_security_engine() -> SecurityEngine:
    """Get or create the default security engine."""
    global _default_security_engine
    if _default_security_engine is None:
        _default_security_engine = SecurityEngine()
    return _default_security_engine