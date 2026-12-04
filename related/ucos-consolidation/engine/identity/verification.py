"""
Identity Verification Engine for UCOS Ω∞
Implements verification workflows, proofs, and attestations.
"""

from dataclasses import dataclass, field
from typing import Dict, List, Optional, Any, Callable
from enum import Enum
import hashlib
import json
import time
import secrets
from abc import ABC, abstractmethod
from .resolution import (
    Identity, IdentityKind, IdentityStatus, VerificationLevel,
    IdentityAttribute, IdentityResolutionEngine, get_identity_resolution_engine
)


class VerificationMethod(str, Enum):
    """Methods of verification."""
    EMAIL_OTP = "email_otp"
    PHONE_SMS = "phone_sms"
    DOCUMENT_UPLOAD = "document_upload"
    BIOMETRIC_SCAN = "biometric_scan"
    IN_PERSON = "in_person"
    THIRD_PARTY = "third_party"
    KNOWLEDGE_BASED = "knowledge_based"
    DEVICE_AUTH = "device_auth"


class VerificationStatus(str, Enum):
    """Status of a verification request."""
    PENDING = "pending"
    IN_PROGRESS = "in_progress"
    COMPLETED = "completed"
    FAILED = "failed"
    EXPIRED = "expired"
    CANCELLED = "cancelled"


class AttestationType(str, Enum):
    """Types of attestations."""
    IDENTITY = "identity"
    AUTHORIZATION = "authorization"
    CREDENTIAL = "credential"
    MEMBERSHIP = "membership"
    ROLE = "role"
    CLEARANCE = "clearance"


@dataclass
class VerificationChallenge:
    """A verification challenge sent to the identity holder."""
    challenge_id: str
    identity_id: str
    method: VerificationMethod
    attribute_name: str
    challenge_data: Dict[str, Any]  # e.g., {"code": "123456", "expires_at": ...}
    status: VerificationStatus = VerificationStatus.PENDING
    created_at: float = field(default_factory=time.time)
    expires_at: float = 0
    completed_at: Optional[float] = None
    response: Optional[Dict[str, Any]] = None
    metadata: Dict[str, Any] = field(default_factory=dict)

    def is_expired(self) -> bool:
        return time.time() > self.expires_at

    def to_dict(self) -> Dict[str, Any]:
        return {
            "challenge_id": self.challenge_id,
            "identity_id": self.identity_id,
            "method": self.method.value,
            "attribute_name": self.attribute_name,
            "challenge_data": self.challenge_data,
            "status": self.status.value,
            "created_at": self.created_at,
            "expires_at": self.expires_at,
            "completed_at": self.completed_at,
            "response": self.response,
            "metadata": self.metadata
        }


@dataclass
class Attestation:
    """A signed attestation about an identity."""
    attestation_id: str
    attestation_type: AttestationType
    subject_identity_id: str  # The identity being attested to
    issuer_identity_id: str   # The identity issuing the attestation
    claims: Dict[str, Any]    # The claims being made
    issued_at: float = field(default_factory=time.time)
    expires_at: Optional[float] = None
    revoked_at: Optional[float] = None
    revocation_reason: Optional[str] = None
    signature: str = ""       # Cryptographic signature
    metadata: Dict[str, Any] = field(default_factory=dict)

    def is_valid(self) -> bool:
        if self.revoked_at:
            return False
        if self.expires_at and time.time() > self.expires_at:
            return False
        return True

    def revoke(self, reason: str) -> None:
        self.revoked_at = time.time()
        self.revocation_reason = reason

    def to_dict(self) -> Dict[str, Any]:
        return {
            "attestation_id": self.attestation_id,
            "attestation_type": self.attestation_type.value,
            "subject_identity_id": self.subject_identity_id,
            "issuer_identity_id": self.issuer_identity_id,
            "claims": self.claims,
            "issued_at": self.issued_at,
            "expires_at": self.expires_at,
            "revoked_at": self.revoked_at,
            "revocation_reason": self.revocation_reason,
            "signature": self.signature,
            "metadata": self.metadata
        }


@dataclass
class VerificationPolicy:
    """Policy defining verification requirements."""
    policy_id: str
    name: str
    description: str
    required_attributes: List[Dict[str, Any]]  # [{"name": "email", "level": "email_verified", "methods": ["email_otp"]}]
    required_attestations: List[Dict[str, Any]] = field(default_factory=list)
    max_verification_age: float = 365 * 24 * 3600  # 1 year in seconds
    metadata: Dict[str, Any] = field(default_factory=dict)

    def evaluate(self, identity: Identity, attestations: List[Attestation]) -> Dict[str, Any]:
        """Evaluate identity against policy."""
        results = {
            "policy_id": self.policy_id,
            "passed": True,
            "attribute_results": {},
            "attestation_results": {},
            "missing_attributes": [],
            "missing_attestations": [],
            "expired_attributes": [],
            "expired_attestations": []
        }

        # Check required attributes
        for req in self.required_attributes:
            attr_name = req["name"]
            required_level = VerificationLevel(req.get("level", "unverified"))
            allowed_methods = req.get("methods", [])

            if attr_name in identity.attributes:
                attr = identity.attributes[attr_name]
                if not attr.is_valid():
                    results["expired_attributes"].append(attr_name)
                    results["passed"] = False
                elif attr.verification_level.value >= required_level.value:
                    results["attribute_results"][attr_name] = {
                        "passed": True,
                        "level": attr.verification_level.value,
                        "verified_at": attr.verified_at
                    }
                else:
                    results["attribute_results"][attr_name] = {
                        "passed": False,
                        "level": attr.verification_level.value,
                        "required_level": required_level.value
                    }
                    results["passed"] = False
            else:
                results["missing_attributes"].append({
                    "name": attr_name,
                    "required_level": required_level.value,
                    "allowed_methods": allowed_methods
                })
                results["passed"] = False

        # Check required attestations
        for req in self.required_attestations:
            att_type = AttestationType(req["type"])
            matching = [a for a in attestations if a.attestation_type == att_type and a.is_valid()]
            if not matching:
                results["missing_attestations"].append(req)
                results["passed"] = False
            else:
                for att in matching:
                    if att.expires_at and time.time() > att.expires_at:
                        results["expired_attestations"].append(att.attestation_id)
                        results["passed"] = False
                results["attestation_results"][att_type.value] = {
                    "passed": True,
                    "count": len(matching)
                }

        return results

    def to_dict(self) -> Dict[str, Any]:
        return {
            "policy_id": self.policy_id,
            "name": self.name,
            "description": self.description,
            "required_attributes": self.required_attributes,
            "required_attestations": self.required_attestations,
            "max_verification_age": self.max_verification_age,
            "metadata": self.metadata
        }


class VerificationProvider(ABC):
    """Abstract verification provider."""

    @abstractmethod
    def create_challenge(self, identity_id: str, attribute_name: str, method: VerificationMethod) -> VerificationChallenge:
        pass

    @abstractmethod
    def verify_response(self, challenge: VerificationChallenge, response: Dict[str, Any]) -> bool:
        pass

    @abstractmethod
    def get_supported_methods(self) -> List[VerificationMethod]:
        pass


class EmailOTPProvider(VerificationProvider):
    """Email OTP verification provider."""

    def __init__(self, send_email_func: Callable[[str, str, str], None]):
        self.send_email = send_email_func
        self._codes: Dict[str, str] = {}

    def create_challenge(self, identity_id: str, attribute_name: str, method: VerificationMethod) -> VerificationChallenge:
        code = str(secrets.randbelow(1000000)).zfill(6)
        challenge_id = hashlib.sha256(f"{identity_id}:{attribute_name}:{time.time()}".encode()).hexdigest()[:16]
        expires_at = time.time() + 600  # 10 minutes

        challenge = VerificationChallenge(
            challenge_id=challenge_id,
            identity_id=identity_id,
            method=method,
            attribute_name=attribute_name,
            challenge_data={"code": code, "sent": False},
            expires_at=expires_at
        )
        self._codes[challenge_id] = code
        return challenge

    def verify_response(self, challenge: VerificationChallenge, response: Dict[str, Any]) -> bool:
        if challenge.is_expired():
            challenge.status = VerificationStatus.EXPIRED
            return False
        expected_code = self._codes.get(challenge.challenge_id)
        provided_code = response.get("code")
        if expected_code and provided_code == expected_code:
            challenge.status = VerificationStatus.COMPLETED
            challenge.completed_at = time.time()
            challenge.response = response
            return True
        challenge.status = VerificationStatus.FAILED
        return False

    def get_supported_methods(self) -> List[VerificationMethod]:
        return [VerificationMethod.EMAIL_OTP]

    def send_code(self, challenge: VerificationChallenge, email: str) -> None:
        if not challenge.challenge_data.get("sent"):
            self.send_email(email, "Your Verification Code", f"Your code is: {challenge.challenge_data['code']}")
            challenge.challenge_data["sent"] = True


class IdentityVerificationEngine:
    """Engine for identity verification workflows."""

    def __init__(self, resolution_engine: Optional[IdentityResolutionEngine] = None):
        self.resolution_engine = resolution_engine or get_identity_resolution_engine()
        self.providers: Dict[VerificationMethod, VerificationProvider] = {}
        self.challenges: Dict[str, VerificationChallenge] = {}
        self.attestations: Dict[str, Attestation] = {}
        self.policies: Dict[str, VerificationPolicy] = {}

    def register_provider(self, provider: VerificationProvider) -> None:
        for method in provider.get_supported_methods():
            self.providers[method] = provider

    def create_verification_policy(self, policy: VerificationPolicy) -> None:
        self.policies[policy.policy_id] = policy

    def get_policy(self, policy_id: str) -> Optional[VerificationPolicy]:
        return self.policies.get(policy_id)

    def start_verification(
        self,
        identity_id: str,
        attribute_name: str,
        method: VerificationMethod,
        metadata: Optional[Dict[str, Any]] = None
    ) -> Optional[VerificationChallenge]:
        """Start a verification challenge."""
        if method not in self.providers:
            raise ValueError(f"No provider for method: {method}")

        provider = self.providers[method]
        challenge = provider.create_challenge(identity_id, attribute_name, method)
        if metadata:
            challenge.metadata = metadata
        self.challenges[challenge.challenge_id] = challenge
        return challenge

    def complete_verification(self, challenge_id: str, response: Dict[str, Any]) -> bool:
        """Complete a verification challenge."""
        challenge = self.challenges.get(challenge_id)
        if not challenge:
            return False

        provider = self.providers.get(challenge.method)
        if not provider:
            return False

        success = provider.verify_response(challenge, response)
        if success:
            # Update identity attribute
            identity = self.resolution_engine.resolve(challenge.identity_id)
            if identity:
                attr_id = f"attr_{challenge.attribute_name}"
                if attr_id not in identity.attributes:
                    identity.attributes[attr_id] = IdentityAttribute(
                        attribute_id=attr_id,
                        name=challenge.attribute_name,
                        value=response.get("value", True)
                    )
                identity.verify_attribute(attr_id, self._method_to_level(challenge.method), "verification_engine")
                self.resolution_engine.update_identity(identity)

        return success

    def _method_to_level(self, method: VerificationMethod) -> VerificationLevel:
        mapping = {
            VerificationMethod.EMAIL_OTP: VerificationLevel.EMAIL_VERIFIED,
            VerificationMethod.PHONE_SMS: VerificationLevel.PHONE_VERIFIED,
            VerificationMethod.DOCUMENT_UPLOAD: VerificationLevel.DOCUMENT_VERIFIED,
            VerificationMethod.BIOMETRIC_SCAN: VerificationLevel.BIOMETRIC_VERIFIED,
            VerificationMethod.IN_PERSON: VerificationLevel.IN_PERSON_VERIFIED,
            VerificationMethod.THIRD_PARTY: VerificationLevel.DOCUMENT_VERIFIED,
            VerificationMethod.KNOWLEDGE_BASED: VerificationLevel.EMAIL_VERIFIED,
            VerificationMethod.DEVICE_AUTH: VerificationLevel.EMAIL_VERIFIED,
        }
        return mapping.get(method, VerificationLevel.UNVERIFIED)

    def issue_attestation(
        self,
        attestation_type: AttestationType,
        subject_identity_id: str,
        issuer_identity_id: str,
        claims: Dict[str, Any],
        expires_at: Optional[float] = None,
        metadata: Optional[Dict[str, Any]] = None
    ) -> Attestation:
        """Issue an attestation."""
        attestation_id = hashlib.sha256(
            f"{attestation_type.value}:{subject_identity_id}:{issuer_identity_id}:{time.time()}".encode()
        ).hexdigest()[:16]

        attestation = Attestation(
            attestation_id=attestation_id,
            attestation_type=attestation_type,
            subject_identity_id=subject_identity_id,
            issuer_identity_id=issuer_identity_id,
            claims=claims,
            expires_at=expires_at,
            metadata=metadata or {}
        )
        self.attestations[attestation_id] = attestation
        return attestation

    def revoke_attestation(self, attestation_id: str, reason: str) -> bool:
        """Revoke an attestation."""
        attestation = self.attestations.get(attestation_id)
        if not attestation:
            return False
        attestation.revoke(reason)
        return True

    def get_attestations_for(self, identity_id: str) -> List[Attestation]:
        """Get all valid attestations for an identity."""
        return [
            a for a in self.attestations.values()
            if a.subject_identity_id == identity_id and a.is_valid()
        ]

    def evaluate_policy(self, identity_id: str, policy_id: str) -> Optional[Dict[str, Any]]:
        """Evaluate an identity against a policy."""
        identity = self.resolution_engine.resolve(identity_id)
        policy = self.policies.get(policy_id)
        if not identity or not policy:
            return None
        attestations = self.get_attestations_for(identity_id)
        return policy.evaluate(identity, attestations)

    def get_verification_status(self, identity_id: str) -> Dict[str, Any]:
        """Get comprehensive verification status for an identity."""
        identity = self.resolution_engine.resolve(identity_id)
        if not identity:
            return {"error": "Identity not found"}

        return {
            "identity_id": identity_id,
            "verification_level": identity.verification_level.value,
            "attributes": {
                name: {
                    "verified": attr.verified,
                    "level": attr.verification_level.value,
                    "verified_at": attr.verified_at,
                    "expires_at": attr.expires_at
                }
                for name, attr in identity.attributes.items()
            },
            "attestations": [
                {
                    "type": a.attestation_type.value,
                    "issuer": a.issuer_identity_id,
                    "issued_at": a.issued_at,
                    "expires_at": a.expires_at,
                    "valid": a.is_valid()
                }
                for a in self.get_attestations_for(identity_id)
            ],
            "pending_challenges": [
                c.to_dict() for c in self.challenges.values()
                if c.identity_id == identity_id and c.status == VerificationStatus.PENDING
            ]
        }


# Default engine instance
_default_verification_engine: Optional[IdentityVerificationEngine] = None


def get_identity_verification_engine(resolution_engine: Optional[IdentityResolutionEngine] = None) -> IdentityVerificationEngine:
    """Get or create the default identity verification engine."""
    global _default_verification_engine
    if _default_verification_engine is None:
        _default_verification_engine = IdentityVerificationEngine(resolution_engine)
    return _default_verification_engine