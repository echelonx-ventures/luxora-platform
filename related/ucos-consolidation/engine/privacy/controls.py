"""
Privacy Controls Engine for UCOS Ω∞
Implements privacy controls: consent management, data minimization, purpose limitation,
data subject rights, and privacy by design.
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


class LawfulBasis(str, Enum):
    """GDPR lawful bases for processing."""
    CONSENT = "consent"
    CONTRACT = "contract"
    LEGAL_OBLIGATION = "legal_obligation"
    VITAL_INTERESTS = "vital_interests"
    PUBLIC_TASK = "public_task"
    LEGITIMATE_INTERESTS = "legitimate_interests"


class DataCategory(str, Enum):
    """Categories of personal data."""
    IDENTIFIERS = "identifiers"           # Name, ID numbers, etc.
    CONTACT = "contact"                   # Email, phone, address
    DEMOGRAPHIC = "demographic"           # Age, gender, ethnicity
    BIOMETRIC = "biometric"               # Fingerprints, facial recognition
    FINANCIAL = "financial"               # Payment info, credit scores
    HEALTH = "health"                     # Medical records, health data
    LOCATION = "location"                 # GPS, IP address location
    BEHAVIORAL = "behavioral"             # Browsing history, preferences
    EMPLOYMENT = "employment"             # Work history, salary
    SPECIAL_CATEGORY = "special_category" # GDPR Art. 9 special categories


class ProcessingPurpose(str, Enum):
    """Purposes for data processing."""
    SERVICE_PROVISION = "service_provision"
    ACCOUNT_MANAGEMENT = "account_management"
    COMMUNICATION = "communication"
    MARKETING = "marketing"
    ANALYTICS = "analytics"
    PERSONALIZATION = "personalization"
    SECURITY = "security"
    FRAUD_PREVENTION = "fraud_prevention"
    LEGAL_COMPLIANCE = "legal_compliance"
    RESEARCH = "research"
    PRODUCT_IMPROVEMENT = "product_improvement"


class ConsentStatus(str, Enum):
    """Consent status."""
    GIVEN = "given"
    WITHDRAWN = "withdrawn"
    EXPIRED = "expired"
    PENDING = "pending"
    NOT_REQUIRED = "not_required"


class DataSubjectRight(str, Enum):
    """Data subject rights (GDPR)."""
    ACCESS = "access"                     # Art. 15
    RECTIFICATION = "rectification"       # Art. 16
    ERASURE = "erasure"                   # Art. 17 (Right to be forgotten)
    RESTRICTION = "restriction"           # Art. 18
    PORTABILITY = "portability"           # Art. 20
    OBJECTION = "objection"               # Art. 21
    AUTOMATED_DECISION = "automated_decision"  # Art. 22


@dataclass
class ConsentRecord:
    """A consent record for a data subject."""
    consent_id: str
    subject_id: str
    purpose: ProcessingPurpose
    lawful_basis: LawfulBasis
    data_categories: List[DataCategory]
    status: ConsentStatus = ConsentStatus.PENDING
    given_at: Optional[float] = None
    withdrawn_at: Optional[float] = None
    expires_at: Optional[float] = None
    version: str = "1.0"
    consent_text: str = ""
    granular_consents: Dict[str, bool] = field(default_factory=dict)  # specific purpose -> consent
    metadata: Dict[str, Any] = field(default_factory=dict)

    def is_valid(self) -> bool:
        if self.status != ConsentStatus.GIVEN:
            return False
        if self.expires_at and time.time() > self.expires_at:
            return False
        return True

    def withdraw(self) -> None:
        self.status = ConsentStatus.WITHDRAWN
        self.withdrawn_at = time.time()

    def to_dict(self) -> Dict[str, Any]:
        return {
            "consent_id": self.consent_id,
            "subject_id": self.subject_id,
            "purpose": self.purpose.value,
            "lawful_basis": self.lawful_basis.value,
            "data_categories": [c.value for c in self.data_categories],
            "status": self.status.value,
            "given_at": self.given_at,
            "withdrawn_at": self.withdrawn_at,
            "expires_at": self.expires_at,
            "version": self.version,
            "consent_text": self.consent_text,
            "granular_consents": self.granular_consents,
            "metadata": self.metadata
        }


@dataclass
class ProcessingActivity:
    """A record of processing activity (GDPR Art. 30)."""
    activity_id: str
    controller_id: str
    name: str
    description: str
    purposes: List[ProcessingPurpose]
    lawful_bases: List[LawfulBasis]
    data_categories: List[DataCategory]
    data_subjects: List[str]  # Categories of data subjects
    recipients: List[str]  # Categories of recipients
    third_country_transfers: List[str] = field(default_factory=list)
    retention_periods: Dict[str, str] = field(default_factory=dict)  # category -> period
    security_measures: List[str] = field(default_factory=list)
    dpo_contact: Optional[str] = None
    created_at: float = field(default_factory=time.time)
    updated_at: float = field(default_factory=time.time)
    metadata: Dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> Dict[str, Any]:
        return {
            "activity_id": self.activity_id,
            "controller_id": self.controller_id,
            "name": self.name,
            "description": self.description,
            "purposes": [p.value for p in self.purposes],
            "lawful_bases": [l.value for l in self.lawful_bases],
            "data_categories": [c.value for c in self.data_categories],
            "data_subjects": self.data_subjects,
            "recipients": self.recipients,
            "third_country_transfers": self.third_country_transfers,
            "retention_periods": self.retention_periods,
            "security_measures": self.security_measures,
            "dpo_contact": self.dpo_contact,
            "created_at": self.created_at,
            "updated_at": self.updated_at,
            "metadata": self.metadata
        }


@dataclass
class DataSubjectRequest:
    """A data subject rights request."""
    request_id: str
    subject_id: str
    right: DataSubjectRight
    status: str = "pending"  # pending, in_progress, completed, rejected
    details: Dict[str, Any] = field(default_factory=dict)
    requested_at: float = field(default_factory=time.time)
    completed_at: Optional[float] = None
    response: Optional[str] = None
    metadata: Dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> Dict[str, Any]:
        return {
            "request_id": self.request_id,
            "subject_id": self.subject_id,
            "right": self.right.value,
            "status": self.status,
            "details": self.details,
            "requested_at": self.requested_at,
            "completed_at": self.completed_at,
            "response": self.response,
            "metadata": self.metadata
        }


@dataclass
class DataBreach:
    """A personal data breach record."""
    breach_id: str
    detected_at: float
    reported_at: Optional[float] = None
    description: str = ""
    affected_subjects: int = 0
    data_categories: List[DataCategory] = field(default_factory=list)
    severity: str = "low"  # low, medium, high, critical
    likely_consequences: str = ""
    measures_taken: List[str] = field(default_factory=list)
    notified_authority: bool = False
    notified_subjects: bool = False
    authority_notified_at: Optional[float] = None
    subjects_notified_at: Optional[float] = None
    status: str = "open"  # open, investigating, contained, closed
    metadata: Dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> Dict[str, Any]:
        return {
            "breach_id": self.breach_id,
            "detected_at": self.detected_at,
            "reported_at": self.reported_at,
            "description": self.description,
            "affected_subjects": self.affected_subjects,
            "data_categories": [c.value for c in self.data_categories],
            "severity": self.severity,
            "likely_consequences": self.likely_consequences,
            "measures_taken": self.measures_taken,
            "notified_authority": self.notified_authority,
            "notified_subjects": self.notified_subjects,
            "authority_notified_at": self.authority_notified_at,
            "subjects_notified_at": self.subjects_notified_at,
            "status": self.status,
            "metadata": self.metadata
        }


@dataclass
class DPIA:
    """Data Protection Impact Assessment (GDPR Art. 35)."""
    dpia_id: str
    activity_id: str
    name: str
    description: str
    necessity_proportionality: str = ""
    risks: List[Dict[str, Any]] = field(default_factory=list)  # [{"risk": "...", "likelihood": "...", "severity": "...", "mitigation": "..."}]
    measures: List[str] = field(default_factory=list)
    dpo_consulted: bool = False
    dpo_advice: str = ""
    approved: bool = False
    approved_by: str = ""
    approved_at: Optional[float] = None
    review_date: Optional[float] = None
    metadata: Dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> Dict[str, Any]:
        return {
            "dpia_id": self.dpia_id,
            "activity_id": self.activity_id,
            "name": self.name,
            "description": self.description,
            "necessity_proportionality": self.necessity_proportionality,
            "risks": self.risks,
            "measures": self.measures,
            "dpo_consulted": self.dpo_consulted,
            "dpo_advice": self.dpo_advice,
            "approved": self.approved,
            "approved_by": self.approved_by,
            "approved_at": self.approved_at,
            "review_date": self.review_date,
            "metadata": self.metadata
        }


class PrivacyControlsEngine:
    """Engine for privacy controls and compliance."""

    def __init__(self):
        self.consents: Dict[str, ConsentRecord] = {}
        self.subject_consents: Dict[str, List[str]] = defaultdict(list)  # subject_id -> consent_ids
        self.processing_activities: Dict[str, ProcessingActivity] = {}
        self.subject_requests: Dict[str, DataSubjectRequest] = {}
        self.breaches: Dict[str, DataBreach] = {}
        self.dpias: Dict[str, DPIA] = {}
        self._consent_templates: Dict[ProcessingPurpose, str] = {}

    # Consent management
    def create_consent(
        self,
        subject_id: str,
        purpose: ProcessingPurpose,
        lawful_basis: LawfulBasis,
        data_categories: List[DataCategory],
        consent_text: str = "",
        expires_at: Optional[float] = None,
        granular_consents: Optional[Dict[str, bool]] = None,
        metadata: Optional[Dict[str, Any]] = None
    ) -> ConsentRecord:
        """Create a consent record (pending until given)."""
        consent_id = hashlib.sha256(
            f"{subject_id}:{purpose.value}:{time.time()}:{secrets.token_bytes(8)}".encode()
        ).hexdigest()[:16]

        consent = ConsentRecord(
            consent_id=consent_id,
            subject_id=subject_id,
            purpose=purpose,
            lawful_basis=lawful_basis,
            data_categories=data_categories,
            status=ConsentStatus.PENDING,
            expires_at=expires_at,
            consent_text=consent_text,
            granular_consents=granular_consents or {},
            metadata=metadata or {}
        )
        self.consents[consent_id] = consent
        self.subject_consents[subject_id].append(consent_id)
        return consent

    def give_consent(self, consent_id: str, version: str = "1.0") -> bool:
        """Record that consent was given."""
        consent = self.consents.get(consent_id)
        if not consent:
            return False
        consent.status = ConsentStatus.GIVEN
        consent.given_at = time.time()
        consent.version = version
        return True

    def withdraw_consent(self, consent_id: str) -> bool:
        """Withdraw consent."""
        consent = self.consents.get(consent_id)
        if not consent:
            return False
        consent.withdraw()
        return True

    def get_consent(self, consent_id: str) -> Optional[ConsentRecord]:
        return self.consents.get(consent_id)

    def get_subject_consents(self, subject_id: str) -> List[ConsentRecord]:
        return [self.consents[cid] for cid in self.subject_consents.get(subject_id, [])]

    def get_valid_consents(self, subject_id: str) -> List[ConsentRecord]:
        return [c for c in self.get_subject_consents(subject_id) if c.is_valid()]

    def check_consent(self, subject_id: str, purpose: ProcessingPurpose, data_category: DataCategory) -> bool:
        """Check if valid consent exists for purpose and data category."""
        consents = self.get_valid_consents(subject_id)
        for c in consents:
            if c.purpose == purpose and data_category in c.data_categories:
                return True
        return False

    # Processing activities (Art. 30)
    def register_processing_activity(self, activity: ProcessingActivity) -> None:
        self.processing_activities[activity.activity_id] = activity

    def get_processing_activity(self, activity_id: str) -> Optional[ProcessingActivity]:
        return self.processing_activities.get(activity_id)

    def list_processing_activities(self, controller_id: Optional[str] = None) -> List[ProcessingActivity]:
        activities = list(self.processing_activities.values())
        if controller_id:
            activities = [a for a in activities if a.controller_id == controller_id]
        return activities

    # Data subject rights
    def submit_request(self, request: DataSubjectRequest) -> None:
        self.subject_requests[request.request_id] = request

    def get_request(self, request_id: str) -> Optional[DataSubjectRequest]:
        return self.subject_requests.get(request_id)

    def get_subject_requests(self, subject_id: str) -> List[DataSubjectRequest]:
        return [r for r in self.subject_requests.values() if r.subject_id == subject_id]

    def process_request(self, request_id: str, response: str) -> bool:
        request = self.subject_requests.get(request_id)
        if not request:
            return False
        request.status = "completed"
        request.completed_at = time.time()
        request.response = response
        return True

    # Data breaches
    def record_breach(self, breach: DataBreach) -> None:
        self.breaches[breach.breach_id] = breach

    def get_breach(self, breach_id: str) -> Optional[DataBreach]:
        return self.breaches.get(breach_id)

    def update_breach(self, breach_id: str, **updates) -> bool:
        breach = self.breaches.get(breach_id)
        if not breach:
            return False
        for key, value in updates.items():
            if hasattr(breach, key):
                setattr(breach, key, value)
        return True

    def notify_authority(self, breach_id: str) -> bool:
        breach = self.breaches.get(breach_id)
        if not breach:
            return False
        breach.notified_authority = True
        breach.authority_notified_at = time.time()
        return True

    def notify_subjects(self, breach_id: str) -> bool:
        breach = self.breaches.get(breach_id)
        if not breach:
            return False
        breach.notified_subjects = True
        breach.subjects_notified_at = time.time()
        return True

    # DPIA
    def create_dpia(self, dpia: DPIA) -> None:
        self.dpias[dpia.dpia_id] = dpia

    def get_dpia(self, dpia_id: str) -> Optional[DPIA]:
        return self.dpias.get(dpia_id)

    def approve_dpia(self, dpia_id: str, approved_by: str) -> bool:
        dpia = self.dpias.get(dpia_id)
        if not dpia:
            return False
        dpia.approved = True
        dpia.approved_by = approved_by
        dpia.approved_at = time.time()
        return True

    # Data minimization check
    def check_data_minimization(
        self,
        subject_id: str,
        collected_categories: List[DataCategory],
        purpose: ProcessingPurpose
    ) -> Dict[str, Any]:
        """Check if data collection is minimized for the purpose."""
        # Get processing activity for purpose
        activities = [a for a in self.processing_activities.values() if purpose in a.purposes]
        if not activities:
            return {"compliant": True, "note": "No registered activity for purpose"}

        allowed_categories = set()
        for a in activities:
            allowed_categories.update(a.data_categories)

        excess = [c for c in collected_categories if c not in allowed_categories]
        return {
            "compliant": len(excess) == 0,
            "excess_categories": [c.value for c in excess],
            "allowed_categories": [c.value for c in allowed_categories],
            "note": "Data minimization check"
        }

    # Purpose limitation check
    def check_purpose_limitation(
        self,
        subject_id: str,
        purpose: ProcessingPurpose,
        data_category: DataCategory
    ) -> Dict[str, Any]:
        """Check if processing is limited to specified purposes."""
        valid_consents = self.get_valid_consents(subject_id)
        for c in valid_consents:
            if c.purpose == purpose and data_category in c.data_categories:
                return {"compliant": True, "consent_id": c.consent_id}

        return {
            "compliant": False,
            "reason": "No valid consent for this purpose and data category"
        }

    # Generate privacy notices
    def generate_privacy_notice(self, subject_id: str) -> Dict[str, Any]:
        """Generate a privacy notice for a data subject."""
        consents = self.get_valid_consents(subject_id)
        activities = self.list_processing_activities()

        return {
            "subject_id": subject_id,
            "generated_at": time.time(),
            "controller": "UCOS Platform",
            "dpo_contact": "dpo@ucos.io",
            "lawful_bases": list(set(
                c.lawful_basis.value for c in consents
            )),
            "purposes": list(set(
                c.purpose.value for c in consents
            )),
            "data_categories": list(set(
                c.value for c in consents for cat in c.data_categories
            )),
            "recipients": list(set(
                r for a in activities for r in a.recipients
            )),
            "retention": {
                cat: period for a in activities for cat, period in a.retention_periods.items()
            },
            "rights": [r.value for r in DataSubjectRight],
            "consents": [c.to_dict() for c in consents]
        }

    # Export for compliance
    def export_compliance_data(self, subject_id: str) -> Dict[str, Any]:
        """Export all privacy-related data for a subject (Art. 15/20)."""
        return {
            "subject_id": subject_id,
            "exported_at": time.time(),
            "consents": [c.to_dict() for c in self.get_subject_consents(subject_id)],
            "requests": [r.to_dict() for r in self.get_subject_requests(subject_id)],
            "processing_activities": [
                a.to_dict() for a in self.list_processing_activities()
                if subject_id in a.data_subjects or "all" in a.data_subjects
            ]
        }


# Default engine instance
_default_privacy_engine: Optional[PrivacyControlsEngine] = None


def get_privacy_controls_engine() -> PrivacyControlsEngine:
    """Get or create the default privacy controls engine."""
    global _default_privacy_engine
    if _default_privacy_engine is None:
        _default_privacy_engine = PrivacyControlsEngine()
    return _default_privacy_engine