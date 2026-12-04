"""
Data Residency Engine for UCOS Ω∞
Implements data residency rules, cross-border transfer controls, and localization requirements.
"""

from dataclasses import dataclass, field
from typing import Dict, List, Optional, Any, Set
from enum import Enum
import hashlib
import json
import time
from abc import ABC, abstractmethod
from collections import defaultdict


class Jurisdiction(str, Enum):
    """Major jurisdictions with data residency requirements."""
    US = "US"
    EU = "EU"
    UK = "UK"
    CA = "CA"
    AU = "AU"
    SG = "SG"
    JP = "JP"
    BR = "BR"
    IN = "IN"
    CN = "CN"
    ZA = "ZA"
    AE = "AE"
    CH = "CH"
    GLOBAL = "global"  # No specific residency requirement


class TransferMechanism(str, Enum):
    """Legal mechanisms for cross-border data transfer."""
    ADEQUACY_DECISION = "adequacy_decision"           # EU adequacy decision
    STANDARD_CONTRACTUAL_CLAUSES = "scc"              # Standard Contractual Clauses
    BINDING_CORPORATE_RULES = "bcr"                   # Binding Corporate Rules
    CERTIFICATION = "certification"                   # Approved certification
    DEROGATION = "derogation"                         # Art. 49 GDPR derogations
    CONSENT = "consent"                               # Explicit consent
    CONTRACT = "contract"                             # Contractual necessity
    LEGAL_CLAIM = "legal_claim"                       # Legal claims
    VITAL_INTERESTS = "vital_interests"               # Vital interests
    PUBLIC_INTEREST = "public_interest"               # Public interest


class DataClassification(str, Enum):
    """Data classification levels for residency."""
    PUBLIC = "public"
    INTERNAL = "internal"
    CONFIDENTIAL = "confidential"
    RESTRICTED = "restricted"
    REGULATED = "regulated"  # Subject to specific regulations (PII, PHI, PCI)


@dataclass
class ResidencyRule:
    """A data residency rule."""
    rule_id: str
    name: str
    description: str
    jurisdiction: Jurisdiction
    data_classifications: List[DataClassification]
    allowed_regions: List[str]  # Region codes where data can be stored/processed
    denied_regions: List[str] = field(default_factory=list)  # Explicitly denied regions
    transfer_mechanisms: List[TransferMechanism] = field(default_factory=list)
    requires_local_storage: bool = False
    requires_local_processing: bool = False
    encryption_required: bool = True
    audit_logging_required: bool = True
    retention_override_days: Optional[int] = None
    metadata: Dict[str, Any] = field(default_factory=dict)

    def allows_region(self, region: str) -> bool:
        if region in self.denied_regions:
            return False
        if not self.allowed_regions:
            return True
        return region in self.allowed_regions

    def allows_transfer(self, mechanism: TransferMechanism) -> bool:
        if not self.transfer_mechanisms:
            return True
        return mechanism in self.transfer_mechanisms

    def to_dict(self) -> Dict[str, Any]:
        return {
            "rule_id": self.rule_id,
            "name": self.name,
            "description": self.description,
            "jurisdiction": self.jurisdiction.value,
            "data_classifications": [c.value for c in self.data_classifications],
            "allowed_regions": self.allowed_regions,
            "denied_regions": self.denied_regions,
            "transfer_mechanisms": [m.value for m in self.transfer_mechanisms],
            "requires_local_storage": self.requires_local_storage,
            "requires_local_processing": self.requires_local_processing,
            "encryption_required": self.encryption_required,
            "audit_logging_required": self.audit_logging_required,
            "retention_override_days": self.retention_override_days,
            "metadata": self.metadata
        }


@dataclass
class DataAsset:
    """A data asset with residency requirements."""
    asset_id: str
    name: str
    description: str
    classification: DataClassification
    jurisdictions: List[Jurisdiction] = field(default_factory=list)
    current_region: str = ""
    current_jurisdiction: Optional[Jurisdiction] = None
    storage_regions: List[str] = field(default_factory=list)
    processing_regions: List[str] = field(default_factory=list)
    owner: str = ""
    custodian: str = ""
    created_at: float = field(default_factory=time.time)
    updated_at: float = field(default_factory=time.time)
    metadata: Dict[str, Any] = field(default_factory=dict)

    def is_compliant(self, rules: List[ResidencyRule]) -> Dict[str, Any]:
        """Check compliance against residency rules."""
        applicable_rules = [r for r in rules if self.classification in r.data_classifications]
        if not applicable_rules:
            return {"compliant": True, "reason": "No applicable rules"}

        results = []
        for rule in applicable_rules:
            storage_ok = all(rule.allows_region(r) for r in self.storage_regions) if self.storage_regions else True
            processing_ok = all(rule.allows_region(r) for r in self.processing_regions) if self.processing_regions else True

            if rule.requires_local_storage and self.current_jurisdiction != rule.jurisdiction:
                storage_ok = False

            if rule.requires_local_processing and self.current_jurisdiction != rule.jurisdiction:
                processing_ok = False

            results.append({
                "rule_id": rule.rule_id,
                "jurisdiction": rule.jurisdiction.value,
                "storage_compliant": storage_ok,
                "processing_compliant": processing_ok,
                "encryption_required": rule.encryption_required,
                "audit_logging_required": rule.audit_logging_required
            })

        all_compliant = all(r["storage_compliant"] and r["processing_compliant"] for r in results)
        return {
            "compliant": all_compliant,
            "checks": results
        }

    def to_dict(self) -> Dict[str, Any]:
        return {
            "asset_id": self.asset_id,
            "name": self.name,
            "description": self.description,
            "classification": self.classification.value,
            "jurisdictions": [j.value for j in self.jurisdictions],
            "current_region": self.current_region,
            "current_jurisdiction": self.current_jurisdiction.value if self.current_jurisdiction else None,
            "storage_regions": self.storage_regions,
            "processing_regions": self.processing_regions,
            "owner": self.owner,
            "custodian": self.custodian,
            "created_at": self.created_at,
            "updated_at": self.updated_at,
            "metadata": self.metadata
        }


@dataclass
class TransferRequest:
    """A request to transfer data across borders."""
    request_id: str
    asset_id: str
    source_region: str
    source_jurisdiction: Jurisdiction
    destination_region: str
    destination_jurisdiction: Jurisdiction
    mechanism: TransferMechanism
    purpose: str
    data_categories: List[str] = field(default_factory=list)
    requested_by: str = ""
    requested_at: float = field(default_factory=time.time)
    approved_at: Optional[float] = None
    approved_by: str = ""
    status: str = "pending"  # pending, approved, rejected, expired
    expires_at: Optional[float] = None
    metadata: Dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> Dict[str, Any]:
        return {
            "request_id": self.request_id,
            "asset_id": self.asset_id,
            "source_region": self.source_region,
            "source_jurisdiction": self.source_jurisdiction.value,
            "destination_region": self.destination_region,
            "destination_jurisdiction": self.destination_jurisdiction.value,
            "mechanism": self.mechanism.value,
            "purpose": self.purpose,
            "data_categories": self.data_categories,
            "requested_by": self.requested_by,
            "requested_at": self.requested_at,
            "approved_at": self.approved_at,
            "approved_by": self.approved_by,
            "status": self.status,
            "expires_at": self.expires_at,
            "metadata": self.metadata
        }


@dataclass
class ResidencyViolation:
    """A residency compliance violation."""
    violation_id: str
    asset_id: str
    rule_id: str
    violation_type: str  # storage, processing, transfer, encryption, audit
    description: str
    detected_at: float = field(default_factory=time.time)
    severity: str = "medium"  # low, medium, high, critical
    resolved_at: Optional[float] = None
    resolved_by: str = ""
    resolution: str = ""
    metadata: Dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> Dict[str, Any]:
        return {
            "violation_id": self.violation_id,
            "asset_id": self.asset_id,
            "rule_id": self.rule_id,
            "violation_type": self.violation_type,
            "description": self.description,
            "detected_at": self.detected_at,
            "severity": self.severity,
            "resolved_at": self.resolved_at,
            "resolved_by": self.resolved_by,
            "resolution": self.resolution,
            "metadata": self.metadata
        }


class DataResidencyEngine:
    """Engine for data residency compliance."""

    def __init__(self):
        self.rules: Dict[str, ResidencyRule] = {}
        self.assets: Dict[str, DataAsset] = {}
        self.transfer_requests: Dict[str, TransferRequest] = {}
        self.violations: Dict[str, ResidencyViolation] = {}
        self._region_to_jurisdiction: Dict[str, Jurisdiction] = {
            "us-east-1": Jurisdiction.US, "us-west-2": Jurisdiction.US,
            "eu-west-1": Jurisdiction.EU, "eu-central-1": Jurisdiction.EU,
            "uk-south": Jurisdiction.UK, "uk-west": Jurisdiction.UK,
            "ca-central-1": Jurisdiction.CA,
            "ap-southeast-1": Jurisdiction.SG, "ap-southeast-2": Jurisdiction.AU,
            "ap-northeast-1": Jurisdiction.JP, "ap-northeast-2": Jurisdiction.KR,
            "sa-east-1": Jurisdiction.BR,
            "ap-south-1": Jurisdiction.IN,
            "cn-north-1": Jurisdiction.CN,
            "af-south-1": Jurisdiction.ZA,
            "me-south-1": Jurisdiction.AE,
            "eu-central-2": Jurisdiction.CH,
        }
        self._load_default_rules()

    def _load_default_rules(self) -> None:
        """Load default residency rules."""
        # EU GDPR - personal data must stay in EU/adequate countries
        eu_rule = ResidencyRule(
            rule_id="eu-gdpr-personal",
            name="EU GDPR Personal Data Residency",
            description="Personal data of EU residents must be stored/processed in EU or adequate jurisdictions",
            jurisdiction=Jurisdiction.EU,
            data_classifications=[DataClassification.REGULATED, DataClassification.CONFIDENTIAL],
            allowed_regions=["eu-west-1", "eu-central-1", "uk-south", "uk-west", "eu-central-2"],
            denied_regions=["us-east-1", "us-west-2", "cn-north-1"],
            transfer_mechanisms=[
                TransferMechanism.ADEQUACY_DECISION,
                TransferMechanism.STANDARD_CONTRACTUAL_CLAUSES,
                TransferMechanism.BINDING_CORPORATE_RULES,
                TransferMechanism.CONSENT
            ],
            requires_local_storage=True,
            requires_local_processing=True,
            encryption_required=True,
            audit_logging_required=True
        )
        self.rules[eu_rule.rule_id] = eu_rule

        # US - sectoral rules (HIPAA, PCI, etc.)
        us_health = ResidencyRule(
            rule_id="us-hipaa",
            name="US HIPAA Health Data",
            description="Protected health information under HIPAA",
            jurisdiction=Jurisdiction.US,
            data_classifications=[DataClassification.REGULATED],
            allowed_regions=["us-east-1", "us-west-2"],
            requires_local_storage=True,
            encryption_required=True,
            audit_logging_required=True
        )
        self.rules[us_health.rule_id] = us_health

        # China - PIPL/CSL
        cn_rule = ResidencyRule(
            rule_id="cn-pipl",
            name="China PIPL/CSL Data Localization",
            description="Personal information of Chinese citizens must be stored in China",
            jurisdiction=Jurisdiction.CN,
            data_classifications=[DataClassification.REGULATED, DataClassification.CONFIDENTIAL],
            allowed_regions=["cn-north-1"],
            denied_regions=["us-east-1", "us-west-2", "eu-west-1"],
            requires_local_storage=True,
            requires_local_processing=True,
            encryption_required=True,
            audit_logging_required=True
        )
        self.rules[cn_rule.rule_id] = cn_rule

        # Russia - Federal Law 152-FZ
        ru_rule = ResidencyRule(
            rule_id="ru-152fz",
            name="Russia 152-FZ Personal Data",
            description="Personal data of Russian citizens must be stored in Russia",
            jurisdiction=Jurisdiction.RU if hasattr(Jurisdiction, 'RU') else Jurisdiction.GLOBAL,
            data_classifications=[DataClassification.REGULATED],
            allowed_regions=["ru-central-1"],
            requires_local_storage=True,
            encryption_required=True
        )
        self.rules[ru_rule.rule_id] = ru_rule

        # Brazil - LGPD
        br_rule = ResidencyRule(
            rule_id="br-lgpd",
            name="Brazil LGPD Personal Data",
            description="Personal data under LGPD - prefer Brazil or adequate jurisdictions",
            jurisdiction=Jurisdiction.BR,
            data_classifications=[DataClassification.REGULATED, DataClassification.CONFIDENTIAL],
            allowed_regions=["sa-east-1", "eu-west-1", "us-east-1"],
            transfer_mechanisms=[
                TransferMechanism.ADEQUACY_DECISION,
                TransferMechanism.STANDARD_CONTRACTUAL_CLAUSES,
                TransferMechanism.CONSENT
            ],
            encryption_required=True,
            audit_logging_required=True
        )
        self.rules[br_rule.rule_id] = br_rule

    def add_rule(self, rule: ResidencyRule) -> None:
        self.rules[rule.rule_id] = rule

    def get_rule(self, rule_id: str) -> Optional[ResidencyRule]:
        return self.rules.get(rule_id)

    def get_rules_for_jurisdiction(self, jurisdiction: Jurisdiction) -> List[ResidencyRule]:
        return [r for r in self.rules.values() if r.jurisdiction == jurisdiction]

    def get_rules_for_classification(self, classification: DataClassification) -> List[ResidencyRule]:
        return [r for r in self.rules.values() if classification in r.data_classifications]

    def register_asset(self, asset: DataAsset) -> None:
        # Infer jurisdiction from region if not set
        if not asset.current_jurisdiction and asset.current_region:
            asset.current_jurisdiction = self._region_to_jurisdiction.get(asset.current_region, Jurisdiction.GLOBAL)
        asset.updated_at = time.time()
        self.assets[asset.asset_id] = asset

    def get_asset(self, asset_id: str) -> Optional[DataAsset]:
        return self.assets.get(asset_id)

    def update_asset_location(self, asset_id: str, region: str, is_storage: bool = True, is_processing: bool = False) -> bool:
        asset = self.assets.get(asset_id)
        if not asset:
            return False

        jurisdiction = self._region_to_jurisdiction.get(region, Jurisdiction.GLOBAL)

        if is_storage:
            if region not in asset.storage_regions:
                asset.storage_regions.append(region)
            asset.current_region = region
            asset.current_jurisdiction = jurisdiction

        if is_processing:
            if region not in asset.processing_regions:
                asset.processing_regions.append(region)

        asset.updated_at = time.time()
        return True

    def check_asset_compliance(self, asset_id: str) -> Dict[str, Any]:
        asset = self.assets.get(asset_id)
        if not asset:
            return {"error": "Asset not found"}

        applicable_rules = self.get_rules_for_classification(asset.classification)
        result = asset.is_compliant(applicable_rules)

        # Record violations if any
        if not result.get("compliant", True):
            for check in result.get("checks", []):
                if not check["storage_compliant"] or not check["processing_compliant"]:
                    violation = ResidencyViolation(
                        violation_id=hashlib.sha256(f"{asset_id}:{check['rule_id']}:{time.time()}".encode()).hexdigest()[:16],
                        asset_id=asset_id,
                        rule_id=check["rule_id"],
                        violation_type="storage" if not check["storage_compliant"] else "processing",
                        description=f"Asset {asset_id} in region {asset.current_region} violates {check['rule_id']}",
                        severity="high"
                    )
                    self.violations[violation.violation_id] = violation

        return result

    def request_transfer(self, request: TransferRequest) -> TransferRequest:
        # Validate against rules
        asset = self.assets.get(request.asset_id)
        if not asset:
            request.status = "rejected"
            request.metadata["rejection_reason"] = "Asset not found"
            self.transfer_requests[request.request_id] = request
            return request

        applicable_rules = self.get_rules_for_classification(asset.classification)
        for rule in applicable_rules:
            if not rule.allows_region(request.destination_region):
                request.status = "rejected"
                request.metadata["rejection_reason"] = f"Destination region denied by rule {rule.rule_id}"
                self.transfer_requests[request.request_id] = request
                return request

            if not rule.allows_transfer(request.mechanism):
                request.status = "rejected"
                request.metadata["rejection_reason"] = f"Transfer mechanism not allowed by rule {rule.rule_id}"
                self.transfer_requests[request.request_id] = request
                return request

        # Auto-approve if all checks pass
        request.status = "approved"
        request.approved_at = time.time()
        request.approved_by = "system"
        self.transfer_requests[request.request_id] = request
        return request

    def approve_transfer(self, request_id: str, approved_by: str) -> bool:
        request = self.transfer_requests.get(request_id)
        if not request or request.status != "pending":
            return False
        request.status = "approved"
        request.approved_at = time.time()
        request.approved_by = approved_by
        return True

    def reject_transfer(self, request_id: str, reason: str) -> bool:
        request = self.transfer_requests.get(request_id)
        if not request or request.status != "pending":
            return False
        request.status = "rejected"
        request.metadata["rejection_reason"] = reason
        return True

    def get_transfer_request(self, request_id: str) -> Optional[TransferRequest]:
        return self.transfer_requests.get(request_id)

    def get_asset_transfers(self, asset_id: str) -> List[TransferRequest]:
        return [r for r in self.transfer_requests.values() if r.asset_id == asset_id]

    def get_violations(self, asset_id: Optional[str] = None, severity: Optional[str] = None) -> List[ResidencyViolation]:
        violations = list(self.violations.values())
        if asset_id:
            violations = [v for v in violations if v.asset_id == asset_id]
        if severity:
            violations = [v for v in violations if v.severity == severity]
        return violations

    def resolve_violation(self, violation_id: str, resolved_by: str, resolution: str) -> bool:
        violation = self.violations.get(violation_id)
        if not violation:
            return False
        violation.resolved_at = time.time()
        violation.resolved_by = resolved_by
        violation.resolution = resolution
        return True

    def get_region_jurisdiction(self, region: str) -> Jurisdiction:
        return self._region_to_jurisdiction.get(region, Jurisdiction.GLOBAL)

    def add_region_mapping(self, region: str, jurisdiction: Jurisdiction) -> None:
        self._region_to_jurisdiction[region] = jurisdiction

    def generate_compliance_report(self) -> Dict[str, Any]:
        """Generate overall residency compliance report."""
        total_assets = len(self.assets)
        compliant_assets = 0
        violations_by_severity = defaultdict(int)

        for asset in self.assets.values():
            result = self.check_asset_compliance(asset.asset_id)
            if result.get("compliant", True):
                compliant_assets += 1

        for v in self.violations.values():
            violations_by_severity[v.severity] += 1

        return {
            "total_assets": total_assets,
            "compliant_assets": compliant_assets,
            "compliance_percentage": (compliant_assets / total_assets * 100) if total_assets > 0 else 100,
            "violations_by_severity": dict(violations_by_severity),
            "total_transfer_requests": len(self.transfer_requests),
            "pending_transfers": len([r for r in self.transfer_requests.values() if r.status == "pending"]),
            "rules_count": len(self.rules),
            "generated_at": time.time()
        }


# Default engine instance
_default_residency_engine: Optional[DataResidencyEngine] = None


def get_data_residency_engine() -> DataResidencyEngine:
    """Get or create the default data residency engine."""
    global _default_residency_engine
    if _default_residency_engine is None:
        _default_residency_engine = DataResidencyEngine()
    return _default_residency_engine