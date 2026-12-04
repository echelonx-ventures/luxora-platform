"""UCXI-000001 — Digital/Technological Domain Stub.

The digital context domain provides technology dimensions:
platforms, protocols, standards, digital infrastructure, cybersecurity posture,
data governance, technology stacks, interoperability profiles.

Ontological shape (from Part 03):
    - platform (string, required): The digital platform or infrastructure
    - protocols (list, required): Protocols in use
    - standards (list, required): Standards compliance
    - note (string, optional): Human rationale

This is a STUB implementation - to be completed per D.1 task.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import Enum
from typing import Any

from engine.context.model import ContextValue, ContextDeclaration, values_from_mapping
from engine.context.ontology import DimensionSpec
from engine.context.taxonomy import ContextKind, ContextAuthority


class PlatformType(str, Enum):
    """Digital platform categories."""

    CLOUD = "cloud"
    EDGE = "edge"
    IOT = "iot"
    MOBILE = "mobile"
    WEB = "web"
    DESKTOP = "desktop"
    EMBEDDED = "embedded"
    BLOCKCHAIN = "blockchain"
    QUANTUM = "quantum"
    HYBRID = "hybrid"
    MULTI_CLOUD = "multi_cloud"


class ProtocolCategory(str, Enum):
    """Protocol categories."""

    TRANSPORT = "transport"  # TCP, UDP, QUIC
    APPLICATION = "application"  # HTTP, gRPC, WebSocket, MQTT
    SECURITY = "security"  # TLS, DTLS, IPsec
    MESSAGING = "messaging"  # AMQP, Kafka, NATS
    CONSENSUS = "consensus"  # Raft, PBFT, PoW, PoS
    IDENTITY = "identity"  # OAuth, OIDC, SAML, DID
    DATA = "data"  # SQL, NoSQL, GraphQL, IPFS


class SecurityPosture(str, Enum):
    """Cybersecurity posture levels."""

    MINIMAL = "minimal"
    BASIC = "basic"
    ENHANCED = "enhanced"
    HIGH = "high"
    CRITICAL = "critical"
    ZERO_TRUST = "zero_trust"


DIGITAL_DIMENSIONS: tuple[DimensionSpec, ...] = (
    DimensionSpec(
        name="platform",
        value_type="string",
        required=True,
        description="The digital platform or infrastructure",
    ),
    DimensionSpec(
        name="protocols",
        value_type="list",
        required=True,
        description="Protocols in use",
    ),
    DimensionSpec(
        name="standards",
        value_type="list",
        required=True,
        description="Standards compliance",
    ),
    DimensionSpec(
        name="note",
        value_type="string",
        required=False,
        description="Human rationale for this context assertion.",
    ),
    # Extended dimensions
    DimensionSpec(
        name="platform_type",
        value_type="string",
        required=False,
        description="Platform type (cloud, edge, iot, mobile, web, blockchain, ...)",
    ),
    DimensionSpec(
        name="technology_stack",
        value_type="mapping",
        required=False,
        description="Technology stack components (language, framework, database, ...)",
    ),
    DimensionSpec(
        name="infrastructure",
        value_type="mapping",
        required=False,
        description="Infrastructure details (regions, zones, providers, ...)",
    ),
    DimensionSpec(
        name="security_posture",
        value_type="string",
        required=False,
        description="Cybersecurity posture (minimal, basic, enhanced, high, critical, zero_trust)",
    ),
    DimensionSpec(
        name="data_classification",
        value_type="string",
        required=False,
        description="Data classification level (public, internal, confidential, restricted)",
    ),
    DimensionSpec(
        name="data_governance",
        value_type="list",
        required=False,
        description="Data governance policies in force",
    ),
    DimensionSpec(
        name="interoperability_profile",
        value_type="string",
        required=False,
        description="Interoperability profile or certification",
    ),
    DimensionSpec(
        name="api_specifications",
        value_type="list",
        required=False,
        description="API specifications (OpenAPI, AsyncAPI, GraphQL schema, ...)",
    ),
    DimensionSpec(
        name="compliance_frameworks",
        value_type="list",
        required=False,
        description="Compliance frameworks (SOC2, ISO27001, GDPR, HIPAA, PCI-DSS, ...)",
    ),
    DimensionSpec(
        name="observability",
        value_type="mapping",
        required=False,
        description="Observability configuration (metrics, logs, traces, ...)",
    ),
    DimensionSpec(
        name="digital_sovereignty",
        value_type="string",
        required=False,
        description="Digital sovereignty zone or requirement",
    ),
)


@dataclass(frozen=True, slots=True)
class DigitalContext:
    """A digital/technological context specification."""

    platform: str
    protocols: list[str]
    standards: list[str]
    platform_type: str | None = None
    technology_stack: dict[str, Any] | None = None
    infrastructure: dict[str, Any] | None = None
    security_posture: str | None = None
    data_classification: str | None = None
    data_governance: list[str] | None = None
    interoperability_profile: str | None = None
    api_specifications: list[str] | None = None
    compliance_frameworks: list[str] | None = None
    observability: dict[str, Any] | None = None
    digital_sovereignty: str | None = None
    note: str = ""

    def to_values(self, authority: ContextAuthority, source: str) -> tuple[ContextValue, ...]:
        values = {
            "platform": self.platform,
            "protocols": self.protocols,
            "standards": self.standards,
        }
        if self.platform_type:
            values["platform_type"] = self.platform_type
        if self.technology_stack:
            values["technology_stack"] = self.technology_stack
        if self.infrastructure:
            values["infrastructure"] = self.infrastructure
        if self.security_posture:
            values["security_posture"] = self.security_posture
        if self.data_classification:
            values["data_classification"] = self.data_classification
        if self.data_governance:
            values["data_governance"] = self.data_governance
        if self.interoperability_profile:
            values["interoperability_profile"] = self.interoperability_profile
        if self.api_specifications:
            values["api_specifications"] = self.api_specifications
        if self.compliance_frameworks:
            values["compliance_frameworks"] = self.compliance_frameworks
        if self.observability:
            values["observability"] = self.observability
        if self.digital_sovereignty:
            values["digital_sovereignty"] = self.digital_sovereignty
        if self.note:
            values["note"] = self.note
        return values_from_mapping(values, authority=authority, source=source)

    def to_declaration(
        self,
        namespace: str,
        natural_key: str,
        authority: ContextAuthority = ContextAuthority.OPERATIONAL,
        source: str = "digital_context",
        boundary: str = "universal",
        parent: str | None = None,
        description: str = "",
    ) -> ContextDeclaration:
        return ContextDeclaration(
            kind=ContextKind.COMPUTATIONAL.value,  # Uses COMPUTATIONAL kind
            namespace=namespace,
            natural_key=natural_key,
            values=self.to_values(authority, source),
            authority=authority,
            boundary=boundary,
            parent=parent,
            description=description or self.note,
        )


__all__ = [
    "PlatformType",
    "ProtocolCategory",
    "SecurityPosture",
    "DIGITAL_DIMENSIONS",
    "DigitalContext",
]