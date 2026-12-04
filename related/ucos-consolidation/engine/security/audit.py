"""
Security Audit Engine for UCOS Ω∞
Implements security audit trails, logging, and forensic capabilities.
"""

from dataclasses import dataclass, field
from typing import Dict, List, Optional, Any, Set
from enum import Enum
import hashlib
import json
import time
import secrets
from abc import ABC, abstractmethod
from collections import defaultdict
from .models import Subject, Resource, Action, Effect, SecurityEngine, get_security_engine


class AuditEventType(str, Enum):
    """Types of security audit events."""
    ACCESS_GRANTED = "access_granted"
    ACCESS_DENIED = "access_denied"
    AUTHENTICATION_SUCCESS = "authentication_success"
    AUTHENTICATION_FAILURE = "authentication_failure"
    AUTHORIZATION_CHANGE = "authorization_change"
    ROLE_ASSIGNMENT = "role_assignment"
    ROLE_REVOCATION = "role_revocation"
    PERMISSION_GRANT = "permission_grant"
    PERMISSION_REVOKE = "permission_revoke"
    POLICY_CREATE = "policy_create"
    POLICY_UPDATE = "policy_update"
    POLICY_DELETE = "policy_delete"
    RESOURCE_CREATE = "resource_create"
    RESOURCE_UPDATE = "resource_update"
    RESOURCE_DELETE = "resource_delete"
    SUBJECT_CREATE = "subject_create"
    SUBJECT_UPDATE = "subject_update"
    SUBJECT_DELETE = "subject_delete"
    DATA_ACCESS = "data_access"
    DATA_MODIFICATION = "data_modification"
    DATA_EXPORT = "data_export"
    CONFIGURATION_CHANGE = "configuration_change"
    SECURITY_INCIDENT = "security_incident"
    VULNERABILITY_DETECTED = "vulnerability_detected"
    COMPLIANCE_VIOLATION = "compliance_violation"


class AuditSeverity(str, Enum):
    """Severity levels for audit events."""
    INFO = "info"
    LOW = "low"
    MEDIUM = "medium"
    HIGH = "high"
    CRITICAL = "critical"


@dataclass
class AuditEvent:
    """A security audit event."""
    event_id: str
    event_type: AuditEventType
    severity: AuditSeverity
    timestamp: float
    subject_id: str
    resource_id: Optional[str] = None
    action: Optional[Action] = None
    result: Effect = Effect.ALLOW
    details: Dict[str, Any] = field(default_factory=dict)
    source_ip: Optional[str] = None
    user_agent: Optional[str] = None
    session_id: Optional[str] = None
    request_id: Optional[str] = None
    correlation_id: Optional[str] = None
    tags: List[str] = field(default_factory=list)
    metadata: Dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> Dict[str, Any]:
        return {
            "event_id": self.event_id,
            "event_type": self.event_type.value,
            "severity": self.severity.value,
            "timestamp": self.timestamp,
            "subject_id": self.subject_id,
            "resource_id": self.resource_id,
            "action": self.action.value if self.action else None,
            "result": self.result.value,
            "details": self.details,
            "source_ip": self.source_ip,
            "user_agent": self.user_agent,
            "session_id": self.session_id,
            "request_id": self.request_id,
            "correlation_id": self.correlation_id,
            "tags": self.tags,
            "metadata": self.metadata
        }

    def to_json(self) -> str:
        return json.dumps(self.to_dict(), separators=(',', ':'))


@dataclass
class AuditTrail:
    """An audit trail for a specific entity or correlation."""
    trail_id: str
    entity_type: str  # subject, resource, session, correlation
    entity_id: str
    events: List[AuditEvent] = field(default_factory=list)
    created_at: float = field(default_factory=time.time)
    updated_at: float = field(default_factory=time.time)
    metadata: Dict[str, Any] = field(default_factory=dict)

    def add_event(self, event: AuditEvent) -> None:
        self.events.append(event)
        self.updated_at = time.time()

    def get_events(self, start: Optional[float] = None, end: Optional[float] = None,
                   event_types: Optional[List[AuditEventType]] = None) -> List[AuditEvent]:
        results = self.events
        if start:
            results = [e for e in results if e.timestamp >= start]
        if end:
            results = [e for e in results if e.timestamp <= end]
        if event_types:
            results = [e for e in results if e.event_type in event_types]
        return results

    def to_dict(self) -> Dict[str, Any]:
        return {
            "trail_id": self.trail_id,
            "entity_type": self.entity_type,
            "entity_id": self.entity_id,
            "events": [e.to_dict() for e in self.events],
            "created_at": self.created_at,
            "updated_at": self.updated_at,
            "metadata": self.metadata
        }


class AuditStore(ABC):
    """Abstract audit store."""

    @abstractmethod
    def append(self, event: AuditEvent) -> None:
        pass

    @abstractmethod
    def query(self, filters: Dict[str, Any], limit: int = 1000) -> List[AuditEvent]:
        pass

    @abstractmethod
    def get_trail(self, entity_type: str, entity_id: str) -> Optional[AuditTrail]:
        pass

    @abstractmethod
    def create_trail(self, trail: AuditTrail) -> None:
        pass


class InMemoryAuditStore(AuditStore):
    """In-memory audit store for development/testing."""

    def __init__(self):
        self._events: List[AuditEvent] = []
        self._trails: Dict[str, AuditTrail] = {}
        self._index: Dict[str, List[int]] = defaultdict(list)  # entity_type:entity_id -> event indices

    def append(self, event: AuditEvent) -> None:
        index = len(self._events)
        self._events.append(event)

        # Update trails
        for entity_type, entity_id in [
            ("subject", event.subject_id),
            ("resource", event.resource_id or ""),
            ("session", event.session_id or ""),
            ("correlation", event.correlation_id or "")
        ]:
            if entity_id:
                key = f"{entity_type}:{entity_id}"
                self._index[key].append(index)
                if key not in self._trails:
                    self._trails[key] = AuditTrail(
                        trail_id=hashlib.sha256(key.encode()).hexdigest()[:16],
                        entity_type=entity_type,
                        entity_id=entity_id
                    )
                self._trails[key].add_event(event)

    def query(self, filters: Dict[str, Any], limit: int = 1000) -> List[AuditEvent]:
        results = []
        for event in reversed(self._events):  # Most recent first
            match = True
            for key, value in filters.items():
                if key == "event_type" and event.event_type != value:
                    match = False
                    break
                elif key == "severity" and event.severity != value:
                    match = False
                    break
                elif key == "subject_id" and event.subject_id != value:
                    match = False
                    break
                elif key == "resource_id" and event.resource_id != value:
                    match = False
                    break
                elif key == "action" and event.action != value:
                    match = False
                    break
                elif key == "result" and event.result != value:
                    match = False
                    break
                elif key == "start_time" and event.timestamp < value:
                    match = False
                    break
                elif key == "end_time" and event.timestamp > value:
                    match = False
                    break
                elif key == "tags" and not any(t in event.tags for t in value):
                    match = False
                    break
            if match:
                results.append(event)
                if len(results) >= limit:
                    break
        return results

    def get_trail(self, entity_type: str, entity_id: str) -> Optional[AuditTrail]:
        key = f"{entity_type}:{entity_id}"
        return self._trails.get(key)

    def create_trail(self, trail: AuditTrail) -> None:
        key = f"{trail.entity_type}:{trail.entity_id}"
        self._trails[key] = trail


class SecurityAuditEngine:
    """Engine for security audit logging and analysis."""

    def __init__(self, store: Optional[AuditStore] = None, security_engine: Optional[SecurityEngine] = None):
        self.store = store or InMemoryAuditStore()
        self.security_engine = security_engine or get_security_engine()
        self._event_handlers: List[Callable[[AuditEvent], None]] = []

    def register_handler(self, handler: Callable[[AuditEvent], None]) -> None:
        """Register an event handler for real-time processing."""
        self._event_handlers.append(handler)

    def log_event(
        self,
        event_type: AuditEventType,
        subject_id: str,
        severity: AuditSeverity = AuditSeverity.INFO,
        resource_id: Optional[str] = None,
        action: Optional[Action] = None,
        result: Effect = Effect.ALLOW,
        details: Optional[Dict[str, Any]] = None,
        source_ip: Optional[str] = None,
        user_agent: Optional[str] = None,
        session_id: Optional[str] = None,
        request_id: Optional[str] = None,
        correlation_id: Optional[str] = None,
        tags: Optional[List[str]] = None,
        metadata: Optional[Dict[str, Any]] = None
    ) -> AuditEvent:
        """Log a security audit event."""
        event_id = hashlib.sha256(
            f"{event_type.value}:{subject_id}:{time.time()}:{secrets.token_bytes(8)}".encode()
        ).hexdigest()[:16]

        event = AuditEvent(
            event_id=event_id,
            event_type=event_type,
            severity=severity,
            timestamp=time.time(),
            subject_id=subject_id,
            resource_id=resource_id,
            action=action,
            result=result,
            details=details or {},
            source_ip=source_ip,
            user_agent=user_agent,
            session_id=session_id,
            request_id=request_id,
            correlation_id=correlation_id,
            tags=tags or [],
            metadata=metadata or {}
        )

        self.store.append(event)

        # Notify handlers
        for handler in self._event_handlers:
            try:
                handler(event)
            except Exception:
                pass  # Don't let handler errors break audit logging

        return event

    def log_access(self, subject_id: str, resource_id: str, action: Action,
                   allowed: bool, decision_id: str, context: Dict[str, Any]) -> AuditEvent:
        """Log an access control decision."""
        return self.log_event(
            event_type=AuditEventType.ACCESS_GRANTED if allowed else AuditEventType.ACCESS_DENIED,
            subject_id=subject_id,
            severity=AuditSeverity.INFO if allowed else AuditSeverity.MEDIUM,
            resource_id=resource_id,
            action=action,
            result=Effect.ALLOW if allowed else Effect.DENY,
            details={
                "decision_id": decision_id,
                "context": context
            },
            tags=["access_control"]
        )

    def log_authentication(self, subject_id: str, success: bool,
                           method: str, details: Optional[Dict[str, Any]] = None) -> AuditEvent:
        """Log an authentication attempt."""
        return self.log_event(
            event_type=AuditEventType.AUTHENTICATION_SUCCESS if success else AuditEventType.AUTHENTICATION_FAILURE,
            subject_id=subject_id,
            severity=AuditSeverity.INFO if success else AuditSeverity.HIGH,
            action=Action.READ,
            result=Effect.ALLOW if success else Effect.DENY,
            details={
                "method": method,
                **(details or {})
            },
            tags=["authentication"]
        )

    def log_authorization_change(self, subject_id: str, change_type: str,
                                 target_id: str, details: Dict[str, Any]) -> AuditEvent:
        """Log an authorization change."""
        event_map = {
            "role_assignment": AuditEventType.ROLE_ASSIGNMENT,
            "role_revocation": AuditEventType.ROLE_REVOCATION,
            "permission_grant": AuditEventType.PERMISSION_GRANT,
            "permission_revoke": AuditEventType.PERMISSION_REVOKE,
        }
        return self.log_event(
            event_type=event_map.get(change_type, AuditEventType.AUTHORIZATION_CHANGE),
            subject_id=subject_id,
            severity=AuditSeverity.MEDIUM,
            resource_id=target_id,
            action=Action.UPDATE,
            result=Effect.ALLOW,
            details=details,
            tags=["authorization"]
        )

    def log_policy_change(self, subject_id: str, change_type: str,
                          policy_id: str, details: Dict[str, Any]) -> AuditEvent:
        """Log a policy change."""
        event_map = {
            "create": AuditEventType.POLICY_CREATE,
            "update": AuditEventType.POLICY_UPDATE,
            "delete": AuditEventType.POLICY_DELETE,
        }
        return self.log_event(
            event_type=event_map.get(change_type, AuditEventType.CONFIGURATION_CHANGE),
            subject_id=subject_id,
            severity=AuditSeverity.MEDIUM,
            resource_id=policy_id,
            action=Action.UPDATE,
            result=Effect.ALLOW,
            details=details,
            tags=["policy"]
        )

    def log_security_incident(self, subject_id: str, incident_type: str,
                              severity: AuditSeverity, details: Dict[str, Any]) -> AuditEvent:
        """Log a security incident."""
        return self.log_event(
            event_type=AuditEventType.SECURITY_INCIDENT,
            subject_id=subject_id,
            severity=severity,
            action=Action.ADMIN,
            result=Effect.DENY,
            details={
                "incident_type": incident_type,
                **details
            },
            tags=["incident", incident_type]
        )

    def query_events(self, filters: Dict[str, Any], limit: int = 1000) -> List[AuditEvent]:
        """Query audit events."""
        return self.store.query(filters, limit)

    def get_subject_trail(self, subject_id: str) -> Optional[AuditTrail]:
        """Get audit trail for a subject."""
        return self.store.get_trail("subject", subject_id)

    def get_resource_trail(self, resource_id: str) -> Optional[AuditTrail]:
        """Get audit trail for a resource."""
        return self.store.get_trail("resource", resource_id)

    def get_session_trail(self, session_id: str) -> Optional[AuditTrail]:
        """Get audit trail for a session."""
        return self.store.get_trail("session", session_id)

    def get_correlation_trail(self, correlation_id: str) -> Optional[AuditTrail]:
        """Get audit trail for a correlation ID."""
        return self.store.get_trail("correlation", correlation_id)

    def generate_report(self, start: float, end: float,
                        subject_id: Optional[str] = None) -> Dict[str, Any]:
        """Generate an audit report for a time period."""
        filters = {"start_time": start, "end_time": end}
        if subject_id:
            filters["subject_id"] = subject_id

        events = self.query_events(filters, limit=10000)

        by_type = defaultdict(int)
        by_severity = defaultdict(int)
        by_result = defaultdict(int)
        by_subject = defaultdict(int)

        for event in events:
            by_type[event.event_type.value] += 1
            by_severity[event.severity.value] += 1
            by_result[event.result.value] += 1
            by_subject[event.subject_id] += 1

        return {
            "period": {"start": start, "end": end},
            "total_events": len(events),
            "by_type": dict(by_type),
            "by_severity": dict(by_severity),
            "by_result": dict(by_result),
            "top_subjects": dict(sorted(by_subject.items(), key=lambda x: -x[1])[:10]),
            "generated_at": time.time()
        }

    def detect_anomalies(self, subject_id: str, window_seconds: float = 3600) -> List[Dict[str, Any]]:
        """Detect anomalous behavior for a subject."""
        trail = self.get_subject_trail(subject_id)
        if not trail:
            return []

        now = time.time()
        recent = [e for e in trail.events if now - e.timestamp <= window_seconds]

        anomalies = []

        # High failed authentication rate
        auth_failures = [e for e in recent if e.event_type == AuditEventType.AUTHENTICATION_FAILURE]
        auth_total = len([e for e in recent if e.event_type in (AuditEventType.AUTHENTICATION_SUCCESS, AuditEventType.AUTHENTICATION_FAILURE)])
        if auth_total > 0 and len(auth_failures) / auth_total > 0.5:
            anomalies.append({
                "type": "high_auth_failure_rate",
                "severity": "high",
                "details": f"{len(auth_failures)}/{auth_total} auth attempts failed"
            })

        # High access denial rate
        denials = [e for e in recent if e.event_type == AuditEventType.ACCESS_DENIED]
        access_total = len([e for e in recent if e.event_type in (AuditEventType.ACCESS_GRANTED, AuditEventType.ACCESS_DENIED)])
        if access_total > 10 and len(denials) / access_total > 0.3:
            anomalies.append({
                "type": "high_access_denial_rate",
                "severity": "medium",
                "details": f"{len(denials)}/{access_total} access attempts denied"
            })

        # Unusual time access
        hour = time.localtime(now).tm_hour
        if hour < 6 or hour > 22:
            night_access = [e for e in recent if 0 <= time.localtime(e.timestamp).tm_hour <= 5]
            if night_access:
                anomalies.append({
                    "type": "unusual_hours_access",
                    "severity": "low",
                    "details": f"{len(night_access)} events during unusual hours"
                })

        # Privilege escalation attempts
        priv_changes = [e for e in recent if e.event_type in (AuditEventType.ROLE_ASSIGNMENT, AuditEventType.PERMISSION_GRANT)]
        if len(priv_changes) > 5:
            anomalies.append({
                "type": "privilege_escalation_activity",
                "severity": "high",
                "details": f"{len(priv_changes)} privilege changes in window"
            })

        return anomalies


# Default engine instance
_default_audit_engine: Optional[SecurityAuditEngine] = None


def get_security_audit_engine(store: Optional[AuditStore] = None, security_engine: Optional[SecurityEngine] = None) -> SecurityAuditEngine:
    """Get or create the default security audit engine."""
    global _default_audit_engine
    if _default_audit_engine is None:
        _default_audit_engine = SecurityAuditEngine(store, security_engine)
    return _default_audit_engine