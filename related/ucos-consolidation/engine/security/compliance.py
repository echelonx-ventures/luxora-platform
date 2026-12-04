"""
Security Compliance Engine for UCOS Ω∞
Implements compliance frameworks: SOC2, ISO27001, GDPR, HIPAA, PCI-DSS, etc.
"""

from dataclasses import dataclass, field
from typing import Dict, List, Optional, Any, Set
from enum import Enum
import hashlib
import json
import time
from abc import ABC, abstractmethod
from collections import defaultdict


class ComplianceFramework(str, Enum):
    """Supported compliance frameworks."""
    SOC2_TYPE2 = "soc2_type2"
    ISO27001 = "iso27001"
    GDPR = "gdpr"
    HIPAA = "hipaa"
    PCI_DSS = "pci_dss"
    NIST_CSF = "nist_csf"
    NIST_800_53 = "nist_800_53"
    CIS_CONTROLS = "cis_controls"
    FEDRAMP = "fedramp"
    CUSTOM = "custom"


class ControlStatus(str, Enum):
    """Status of a compliance control."""
    NOT_APPLICABLE = "not_applicable"
    NOT_IMPLEMENTED = "not_implemented"
    PARTIALLY_IMPLEMENTED = "partially_implemented"
    IMPLEMENTED = "implemented"
    AUTOMATED = "automated"
    CONTINUOUSLY_MONITORED = "continuously_monitored"


class EvidenceType(str, Enum):
    """Types of compliance evidence."""
    DOCUMENT = "document"
    SCREENSHOT = "screenshot"
    LOG = "log"
    CONFIGURATION = "configuration"
    TEST_RESULT = "test_result"
    ATTESTATION = "attestation"
    CERTIFICATE = "certificate"
    POLICY = "policy"
    PROCEDURE = "procedure"


@dataclass
class ComplianceControl:
    """A single compliance control."""
    control_id: str
    framework: ComplianceFramework
    domain: str  # e.g., "access_control", "encryption", "incident_response"
    title: str
    description: str
    requirement: str  # The actual requirement text
    implementation_guidance: str = ""
    testing_procedure: str = ""
    status: ControlStatus = ControlStatus.NOT_IMPLEMENTED
    responsible_party: str = ""
    evidence: List[str] = field(default_factory=list)  # Evidence IDs
    last_assessed: Optional[float] = None
    next_assessment: Optional[float] = None
    metadata: Dict[str, Any] = field(default_factory=dict)

    def is_compliant(self) -> bool:
        return self.status in (ControlStatus.IMPLEMENTED, ControlStatus.AUTOMATED, ControlStatus.CONTINUOUSLY_MONITORED)

    def to_dict(self) -> Dict[str, Any]:
        return {
            "control_id": self.control_id,
            "framework": self.framework.value,
            "domain": self.domain,
            "title": self.title,
            "description": self.description,
            "requirement": self.requirement,
            "implementation_guidance": self.implementation_guidance,
            "testing_procedure": self.testing_procedure,
            "status": self.status.value,
            "responsible_party": self.responsible_party,
            "evidence": self.evidence,
            "last_assessed": self.last_assessed,
            "next_assessment": self.next_assessment,
            "metadata": self.metadata
        }


@dataclass
class ComplianceEvidence:
    """Evidence supporting a control."""
    evidence_id: str
    control_id: str
    evidence_type: EvidenceType
    title: str
    description: str
    file_path: Optional[str] = None
    content_hash: Optional[str] = None
    collected_at: float = field(default_factory=time.time)
    collected_by: str = ""
    valid_until: Optional[float] = None
    metadata: Dict[str, Any] = field(default_factory=dict)

    def is_valid(self) -> bool:
        if self.valid_until and time.time() > self.valid_until:
            return False
        return True

    def to_dict(self) -> Dict[str, Any]:
        return {
            "evidence_id": self.evidence_id,
            "control_id": self.control_id,
            "evidence_type": self.evidence_type.value,
            "title": self.title,
            "description": self.description,
            "file_path": self.file_path,
            "content_hash": self.content_hash,
            "collected_at": self.collected_at,
            "collected_by": self.collected_by,
            "valid_until": self.valid_until,
            "metadata": self.metadata
        }


@dataclass
class ComplianceAssessment:
    """An assessment of compliance controls."""
    assessment_id: str
    framework: ComplianceFramework
    scope: List[str]  # Control IDs in scope
    assessor: str
    started_at: float = field(default_factory=time.time)
    completed_at: Optional[float] = None
    status: str = "in_progress"  # in_progress, completed, failed
    findings: List[Dict[str, Any]] = field(default_factory=list)
    overall_score: float = 0.0
    metadata: Dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> Dict[str, Any]:
        return {
            "assessment_id": self.assessment_id,
            "framework": self.framework.value,
            "scope": self.scope,
            "assessor": self.assessor,
            "started_at": self.started_at,
            "completed_at": self.completed_at,
            "status": self.status,
            "findings": self.findings,
            "overall_score": self.overall_score,
            "metadata": self.metadata
        }


@dataclass
class ComplianceGap:
    """A gap in compliance."""
    gap_id: str
    control_id: str
    framework: ComplianceFramework
    severity: str  # critical, high, medium, low
    description: str
    remediation_plan: str = ""
    target_date: Optional[float] = None
    assigned_to: str = ""
    status: str = "open"  # open, in_progress, resolved, accepted_risk
    created_at: float = field(default_factory=time.time)
    resolved_at: Optional[float] = None
    metadata: Dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> Dict[str, Any]:
        return {
            "gap_id": self.gap_id,
            "control_id": self.control_id,
            "framework": self.framework.value,
            "severity": self.severity,
            "description": self.description,
            "remediation_plan": self.remediation_plan,
            "target_date": self.target_date,
            "assigned_to": self.assigned_to,
            "status": self.status,
            "created_at": self.created_at,
            "resolved_at": self.resolved_at,
            "metadata": self.metadata
        }


class ComplianceFrameworkRegistry:
    """Registry of compliance frameworks and their controls."""

    # Built-in framework definitions
    FRAMEWORKS = {
        ComplianceFramework.SOC2_TYPE2: {
            "name": "SOC 2 Type 2",
            "version": "2017",
            "domains": [
                "security", "availability", "processing_integrity", "confidentiality", "privacy"
            ],
            "controls": {
                "CC1.1": {"domain": "security", "title": "Control Environment", "requirement": "The entity demonstrates a commitment to integrity and ethical values."},
                "CC1.2": {"domain": "security", "title": "Board Independence", "requirement": "The board demonstrates independence from management."},
                "CC2.1": {"domain": "security", "title": "Communication of Objectives", "requirement": "The entity communicates objectives to enable risk identification."},
                "CC3.1": {"domain": "security", "title": "Risk Assessment", "requirement": "The entity specifies objectives to identify and assess risks."},
                "CC4.1": {"domain": "security", "title": "Monitoring Controls", "requirement": "The entity monitors controls to ensure they remain effective."},
                "CC5.1": {"domain": "security", "title": "Control Activities", "requirement": "The entity selects and develops control activities."},
                "CC6.1": {"domain": "security", "title": "Logical Access", "requirement": "The entity implements logical access security measures."},
                "CC6.2": {"domain": "security", "title": "Authentication", "requirement": "The entity authenticates users and devices."},
                "CC6.3": {"domain": "security", "title": "Authorization", "requirement": "The entity authorizes access based on roles."},
                "CC6.4": {"domain": "security", "title": "Access Restriction", "requirement": "The entity restricts access to sensitive data."},
                "CC6.5": {"domain": "security", "title": "Network Segmentation", "requirement": "The entity implements network segmentation."},
                "CC6.6": {"domain": "security", "title": "Encryption", "requirement": "The entity encrypts data at rest and in transit."},
                "CC6.7": {"domain": "security", "title": "Data Disposal", "requirement": "The entity securely disposes of data."},
                "CC6.8": {"domain": "security", "title": "Change Management", "requirement": "The entity manages changes to systems."},
                "CC7.1": {"domain": "security", "title": "System Monitoring", "requirement": "The entity monitors system components."},
                "CC7.2": {"domain": "security", "title": "Incident Detection", "requirement": "The entity detects security incidents."},
                "CC7.3": {"domain": "security", "title": "Incident Response", "requirement": "The entity responds to security incidents."},
                "CC7.4": {"domain": "security", "title": "Incident Recovery", "requirement": "The entity recovers from security incidents."},
                "CC8.1": {"domain": "security", "title": "Change Authorization", "requirement": "The entity authorizes changes before implementation."},
                "CC9.1": {"domain": "security", "title": "Risk Mitigation", "requirement": "The entity mitigates identified risks."},
            }
        },
        ComplianceFramework.ISO27001: {
            "name": "ISO 27001",
            "version": "2022",
            "domains": [
                "information_security_policies", "organization_of_information_security",
                "human_resource_security", "asset_management", "access_control",
                "cryptography", "physical_security", "operations_security",
                "communications_security", "system_acquisition", "supplier_relationships",
                "incident_management", "business_continuity", "compliance"
            ],
            "controls": {
                "A.5.1": {"domain": "information_security_policies", "title": "Information Security Policy", "requirement": "A set of policies for information security shall be defined."},
                "A.5.2": {"domain": "information_security_policies", "title": "Policy Review", "requirement": "Policies shall be reviewed at planned intervals."},
                "A.6.1": {"domain": "organization_of_information_security", "title": "Roles and Responsibilities", "requirement": "All information security responsibilities shall be defined."},
                "A.6.2": {"domain": "organization_of_information_security", "title": "Segregation of Duties", "requirement": "Conflicting duties shall be segregated."},
                "A.7.1": {"domain": "human_resource_security", "title": "Screening", "requirement": "Background verification checks shall be carried out."},
                "A.7.2": {"domain": "human_resource_security", "title": "Terms of Employment", "requirement": "Contractual agreements shall state security responsibilities."},
                "A.8.1": {"domain": "asset_management", "title": "Asset Inventory", "requirement": "Assets shall be identified and inventoried."},
                "A.8.2": {"domain": "asset_management", "title": "Asset Classification", "requirement": "Information shall be classified."},
                "A.9.1": {"domain": "access_control", "title": "Access Control Policy", "requirement": "An access control policy shall be established."},
                "A.9.2": {"domain": "access_control", "title": "User Access Management", "requirement": "User access shall be managed."},
                "A.9.3": {"domain": "access_control", "title": "User Responsibilities", "requirement": "Users shall be responsible for safeguarding authentication."},
                "A.9.4": {"domain": "access_control", "title": "System Access Control", "requirement": "Access to systems shall be controlled."},
                "A.10.1": {"domain": "cryptography", "title": "Cryptographic Controls", "requirement": "Cryptographic controls shall be implemented."},
                "A.11.1": {"domain": "physical_security", "title": "Physical Security Perimeter", "requirement": "Physical security perimeters shall be defined."},
                "A.12.1": {"domain": "operations_security", "title": "Operational Procedures", "requirement": "Operating procedures shall be documented."},
                "A.12.2": {"domain": "operations_security", "title": "Change Management", "requirement": "Changes shall be controlled."},
                "A.12.3": {"domain": "operations_security", "title": "Backup", "requirement": "Backups shall be taken and tested."},
                "A.12.4": {"domain": "operations_security", "title": "Logging", "requirement": "Event logs shall be maintained."},
                "A.13.1": {"domain": "communications_security", "title": "Network Controls", "requirement": "Networks shall be managed and controlled."},
                "A.14.1": {"domain": "system_acquisition", "title": "Security Requirements", "requirement": "Security requirements shall be included in specifications."},
                "A.15.1": {"domain": "supplier_relationships", "title": "Supplier Security", "requirement": "Supplier security shall be assessed."},
                "A.16.1": {"domain": "incident_management", "title": "Incident Response", "requirement": "Incident response procedures shall be established."},
                "A.17.1": {"domain": "business_continuity", "title": "Business Continuity", "requirement": "Business continuity plans shall be maintained."},
                "A.18.1": {"domain": "compliance", "title": "Compliance with Legal Requirements", "requirement": "All legal requirements shall be identified and met."},
            }
        },
        ComplianceFramework.GDPR: {
            "name": "GDPR",
            "version": "2016/679",
            "domains": [
                "lawfulness", "data_subject_rights", "data_protection_by_design",
                "data_breach_notification", "data_protection_officer",
                "international_transfers", "accountability"
            ],
            "controls": {
                "Art.5": {"domain": "lawfulness", "title": "Principles of Processing", "requirement": "Personal data shall be processed lawfully, fairly, and transparently."},
                "Art.6": {"domain": "lawfulness", "title": "Lawful Basis", "requirement": "Processing shall have a lawful basis."},
                "Art.7": {"domain": "lawfulness", "title": "Consent", "requirement": "Consent must be freely given, specific, informed, and unambiguous."},
                "Art.12": {"domain": "data_subject_rights", "title": "Transparent Communication", "requirement": "Information shall be provided in concise, transparent form."},
                "Art.15": {"domain": "data_subject_rights", "title": "Right of Access", "requirement": "Data subjects have right to access their data."},
                "Art.16": {"domain": "data_subject_rights", "title": "Right to Rectification", "requirement": "Data subjects can rectify inaccurate data."},
                "Art.17": {"domain": "data_subject_rights", "title": "Right to Erasure", "requirement": "Data subjects can request erasure."},
                "Art.18": {"domain": "data_subject_rights", "title": "Right to Restriction", "requirement": "Data subjects can restrict processing."},
                "Art.20": {"domain": "data_subject_rights", "title": "Right to Portability", "requirement": "Data subjects can receive data in portable format."},
                "Art.21": {"domain": "data_subject_rights", "title": "Right to Object", "requirement": "Data subjects can object to processing."},
                "Art.25": {"domain": "data_protection_by_design", "title": "Data Protection by Design/Default", "requirement": "Implement appropriate technical and organizational measures."},
                "Art.30": {"domain": "accountability", "title": "Records of Processing", "requirement": "Maintain records of processing activities."},
                "Art.32": {"domain": "data_protection_by_design", "title": "Security of Processing", "requirement": "Implement appropriate security measures."},
                "Art.33": {"domain": "data_breach_notification", "title": "Breach Notification to Authority", "requirement": "Notify supervisory authority within 72 hours."},
                "Art.34": {"domain": "data_breach_notification", "title": "Breach Notification to Data Subject", "requirement": "Notify data subjects of high-risk breaches."},
                "Art.35": {"domain": "data_protection_by_design", "title": "Data Protection Impact Assessment", "requirement": "Conduct DPIA for high-risk processing."},
                "Art.37": {"domain": "data_protection_officer", "title": "Data Protection Officer", "requirement": "Designate DPO where required."},
                "Art.44": {"domain": "international_transfers", "title": "International Transfers", "requirement": "Ensure adequate protection for transfers."},
            }
        },
    }


class SecurityComplianceEngine:
    """Engine for managing security compliance."""

    def __init__(self):
        self.controls: Dict[str, ComplianceControl] = {}
        self.evidence: Dict[str, ComplianceEvidence] = {}
        self.assessments: Dict[str, ComplianceAssessment] = {}
        self.gaps: Dict[str, ComplianceGap] = {}
        self._load_builtin_frameworks()

    def _load_builtin_frameworks(self) -> None:
        """Load built-in framework controls."""
        for framework, definition in ComplianceFrameworkRegistry.FRAMEWORKS.items():
            for control_id, control_def in definition["controls"].items():
                full_id = f"{framework.value}:{control_id}"
                if full_id not in self.controls:
                    control = ComplianceControl(
                        control_id=full_id,
                        framework=framework,
                        domain=control_def["domain"],
                        title=control_def["title"],
                        description=control_def.get("description", ""),
                        requirement=control_def["requirement"]
                    )
                    self.controls[full_id] = control

    def add_control(self, control: ComplianceControl) -> None:
        self.controls[control.control_id] = control

    def get_control(self, control_id: str) -> Optional[ComplianceControl]:
        return self.controls.get(control_id)

    def get_controls_by_framework(self, framework: ComplianceFramework) -> List[ComplianceControl]:
        return [c for c in self.controls.values() if c.framework == framework]

    def get_controls_by_domain(self, framework: ComplianceFramework, domain: str) -> List[ComplianceControl]:
        return [c for c in self.controls.values() if c.framework == framework and c.domain == domain]

    def update_control_status(self, control_id: str, status: ControlStatus, responsible_party: str = "") -> bool:
        control = self.controls.get(control_id)
        if not control:
            return False
        control.status = status
        if responsible_party:
            control.responsible_party = responsible_party
        control.last_assessed = time.time()
        return True

    def add_evidence(self, evidence: ComplianceEvidence) -> None:
        self.evidence[evidence.evidence_id] = evidence
        # Link to control
        control = self.controls.get(evidence.control_id)
        if control and evidence.evidence_id not in control.evidence:
            control.evidence.append(evidence.evidence_id)

    def get_evidence(self, evidence_id: str) -> Optional[ComplianceEvidence]:
        return self.evidence.get(evidence_id)

    def get_evidence_for_control(self, control_id: str) -> List[ComplianceEvidence]:
        return [e for e in self.evidence.values() if e.control_id == control_id and e.is_valid()]

    def create_assessment(self, framework: ComplianceFramework, scope: List[str], assessor: str) -> ComplianceAssessment:
        assessment_id = hashlib.sha256(f"{framework.value}:{assessor}:{time.time()}".encode()).hexdigest()[:16]
        assessment = ComplianceAssessment(
            assessment_id=assessment_id,
            framework=framework,
            scope=scope,
            assessor=assessor
        )
        self.assessments[assessment_id] = assessment
        return assessment

    def complete_assessment(self, assessment_id: str, findings: List[Dict[str, Any]]) -> bool:
        assessment = self.assessments.get(assessment_id)
        if not assessment:
            return False
        assessment.findings = findings
        assessment.completed_at = time.time()
        assessment.status = "completed"

        # Calculate overall score
        total = len(assessment.scope)
        if total > 0:
            passed = sum(1 for f in findings if f.get("passed", False))
            assessment.overall_score = passed / total

        # Create gaps for failed controls
        for finding in findings:
            if not finding.get("passed", True):
                gap = ComplianceGap(
                    gap_id=hashlib.sha256(f"{assessment_id}:{finding['control_id']}".encode()).hexdigest()[:16],
                    control_id=finding["control_id"],
                    framework=assessment.framework,
                    severity=finding.get("severity", "medium"),
                    description=finding.get("description", "Control not met"),
                    remediation_plan=finding.get("remediation", "")
                )
                self.gaps[gap.gap_id] = gap

        return True

    def get_assessment(self, assessment_id: str) -> Optional[ComplianceAssessment]:
        return self.assessments.get(assessment_id)

    def get_gaps(self, framework: Optional[ComplianceFramework] = None, status: Optional[str] = None) -> List[ComplianceGap]:
        gaps = list(self.gaps.values())
        if framework:
            gaps = [g for g in gaps if g.framework == framework]
        if status:
            gaps = [g for g in gaps if g.status == status]
        return gaps

    def resolve_gap(self, gap_id: str) -> bool:
        gap = self.gaps.get(gap_id)
        if not gap:
            return False
        gap.status = "resolved"
        gap.resolved_at = time.time()
        # Update control status
        control = self.controls.get(gap.control_id)
        if control:
            control.status = ControlStatus.IMPLEMENTED
        return True

    def get_compliance_dashboard(self, framework: ComplianceFramework) -> Dict[str, Any]:
        """Get compliance dashboard for a framework."""
        controls = self.get_controls_by_framework(framework)
        total = len(controls)
        compliant = sum(1 for c in controls if c.is_compliant())
        by_domain = defaultdict(lambda: {"total": 0, "compliant": 0})
        for c in controls:
            by_domain[c.domain]["total"] += 1
            if c.is_compliant():
                by_domain[c.domain]["compliant"] += 1

        return {
            "framework": framework.value,
            "total_controls": total,
            "compliant_controls": compliant,
            "compliance_percentage": (compliant / total * 100) if total > 0 else 0,
            "by_domain": dict(by_domain),
            "open_gaps": len(self.get_gaps(framework, "open")),
            "last_assessment": max([c.last_assessed for c in controls if c.last_assessed], default=None)
        }

    def export_compliance_report(self, framework: ComplianceFramework) -> Dict[str, Any]:
        """Export full compliance report."""
        controls = self.get_controls_by_framework(framework)
        gaps = self.get_gaps(framework)
        assessments = [a for a in self.assessments.values() if a.framework == framework]

        return {
            "framework": framework.value,
            "generated_at": time.time(),
            "summary": self.get_compliance_dashboard(framework),
            "controls": [c.to_dict() for c in controls],
            "gaps": [g.to_dict() for g in gaps],
            "assessments": [a.to_dict() for a in assessments],
            "evidence_count": sum(len(self.get_evidence_for_control(c.control_id)) for c in controls)
        }


# Default engine instance
_default_compliance_engine: Optional[SecurityComplianceEngine] = None


def get_security_compliance_engine() -> SecurityComplianceEngine:
    """Get or create the default security compliance engine."""
    global _default_compliance_engine
    if _default_compliance_engine is None:
        _default_compliance_engine = SecurityComplianceEngine()
    return _default_compliance_engine