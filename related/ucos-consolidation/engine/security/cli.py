#!/usr/bin/env python3
"""
Security Engine CLI for UCOS Ω∞
Provides command-line interface for security models, compliance, and audit.
"""

import argparse
import json
import sys
import os
from typing import Dict, Any, List, Optional

# Add engine to path
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from engine.security.models import (
    Subject, Resource, Permission, Role, Policy,
    SecurityModelType, Action, Effect,
    SecurityEngine, get_security_engine
)
from engine.security.compliance import (
    ComplianceFramework, ControlStatus, EvidenceType,
    ComplianceControl, ComplianceEvidence, ComplianceAssessment,
    SecurityComplianceEngine, get_security_compliance_engine
)
from engine.security.audit import (
    AuditEventType, AuditSeverity, AuditEvent, AuditTrail,
    SecurityAuditEngine, InMemoryAuditStore,
    get_security_audit_engine
)


def main():
    parser = argparse.ArgumentParser(description="UCOS Ω∞ Security Engine CLI")
    subparsers = parser.add_subparsers(dest="command", help="Commands")

    # ===== SECURITY MODELS COMMANDS =====
    models_parser = subparsers.add_parser("models", help="Security models (RBAC/ABAC/PBAC)")
    models_sub = models_parser.add_subparsers(dest="models_command")

    # Subject management
    subject_parser = models_sub.add_parser("subject", help="Subject management")
    subject_sub = subject_parser.add_subparsers(dest="subject_action")
    subject_sub.add_parser("add", help="Add subject").add_argument("--subject", type=json.loads, required=True)
    subject_sub.add_parser("get", help="Get subject").add_argument("--subject-id", required=True)
    subject_sub.add_parser("remove", help="Remove subject").add_argument("--subject-id", required=True)

    # Resource management
    resource_parser = models_sub.add_parser("resource", help="Resource management")
    resource_sub = resource_parser.add_subparsers(dest="resource_action")
    resource_sub.add_parser("add", help="Add resource").add_argument("--resource", type=json.loads, required=True)
    resource_sub.add_parser("get", help="Get resource").add_argument("--resource-id", required=True)
    resource_sub.add_parser("remove", help="Remove resource").add_argument("--resource-id", required=True)

    # Permission management
    perm_parser = models_sub.add_parser("permission", help="Permission management")
    perm_sub = perm_parser.add_subparsers(dest="perm_action")
    perm_sub.add_parser("add", help="Add permission").add_argument("--permission", type=json.loads, required=True)
    perm_sub.add_parser("get", help="Get permission").add_argument("--permission-id", required=True)
    perm_sub.add_parser("remove", help="Remove permission").add_argument("--permission-id", required=True)

    # Role management
    role_parser = models_sub.add_parser("role", help="Role management")
    role_sub = role_parser.add_subparsers(dest="role_action")
    role_sub.add_parser("add", help="Add role").add_argument("--role", type=json.loads, required=True)
    role_sub.add_parser("get", help="Get role").add_argument("--role-id", required=True)
    role_sub.add_parser("remove", help="Remove role").add_argument("--role-id", required=True)
    role_sub.add_parser("assign", help="Assign role to subject").add_argument("--subject-id", required=True).add_argument("--role-id", required=True)
    role_sub.add_parser("revoke", help="Revoke role from subject").add_argument("--subject-id", required=True).add_argument("--role-id", required=True)

    # Policy management
    policy_parser = models_sub.add_parser("policy", help="Policy management")
    policy_sub = policy_parser.add_subparsers(dest="policy_action")
    policy_sub.add_parser("add", help="Add policy").add_argument("--policy", type=json.loads, required=True)
    policy_sub.add_parser("get", help="Get policy").add_argument("--policy-id", required=True)
    policy_sub.add_parser("remove", help="Remove policy").add_argument("--policy-id", required=True)

    # Access check
    check_parser = models_sub.add_parser("check", help="Check access")
    check_parser.add_argument("--subject-id", required=True)
    check_parser.add_argument("--resource-id", required=True)
    check_parser.add_argument("--action", required=True, choices=[a.value for a in Action])
    check_parser.add_argument("--environment", type=json.loads, default="{}")

    # Zero-trust check
    zt_parser = models_sub.add_parser("zero-trust", help="Zero-trust access check")
    zt_parser.add_argument("--subject-id", required=True)
    zt_parser.add_argument("--resource-id", required=True)
    zt_parser.add_argument("--action", required=True, choices=[a.value for a in Action])
    zt_parser.add_argument("--context", type=json.loads, required=True)

    # ===== COMPLIANCE COMMANDS =====
    compliance_parser = subparsers.add_parser("compliance", help="Compliance management")
    compliance_sub = compliance_parser.add_subparsers(dest="compliance_command")

    # Control management
    control_parser = compliance_sub.add_parser("control", help="Control management")
    control_sub = control_parser.add_subparsers(dest="control_action")
    control_sub.add_parser("add", help="Add control").add_argument("--control", type=json.loads, required=True)
    control_sub.add_parser("get", help="Get control").add_argument("--control-id", required=True)
    control_sub.add_parser("update-status", help="Update control status").add_argument("--control-id", required=True).add_argument("--status", required=True, choices=[s.value for s in ControlStatus]).add_argument("--responsible-party", default="")
    control_sub.add_parser("list", help="List controls").add_argument("--framework", choices=[f.value for f in ComplianceFramework]).add_argument("--domain")

    # Evidence management
    evidence_parser = compliance_sub.add_parser("evidence", help="Evidence management")
    evidence_sub = evidence_parser.add_subparsers(dest="evidence_action")
    evidence_sub.add_parser("add", help="Add evidence").add_argument("--evidence", type=json.loads, required=True)
    evidence_sub.add_parser("get", help="Get evidence").add_argument("--evidence-id", required=True)
    evidence_sub.add_parser("list", help="List evidence for control").add_argument("--control-id", required=True)

    # Assessment management
    assess_parser = compliance_sub.add_parser("assessment", help="Assessment management")
    assess_sub = assess_parser.add_subparsers(dest="assess_action")
    assess_sub.add_parser("create", help="Create assessment").add_argument("--framework", required=True, choices=[f.value for f in ComplianceFramework]).add_argument("--scope", type=json.loads, required=True).add_argument("--assessor", required=True)
    assess_sub.add_parser("complete", help="Complete assessment").add_argument("--assessment-id", required=True).add_argument("--findings", type=json.loads, required=True)
    assess_sub.add_parser("get", help="Get assessment").add_argument("--assessment-id", required=True)

    # Gap management
    gap_parser = compliance_sub.add_parser("gap", help="Gap management")
    gap_sub = gap_parser.add_subparsers(dest="gap_action")
    gap_sub.add_parser("list", help="List gaps").add_argument("--framework", choices=[f.value for f in ComplianceFramework]).add_argument("--status")
    gap_sub.add_parser("resolve", help="Resolve gap").add_argument("--gap-id", required=True)

    # Dashboard
    compliance_sub.add_parser("dashboard", help="Compliance dashboard").add_argument("--framework", required=True, choices=[f.value for f in ComplianceFramework])
    compliance_sub.add_parser("report", help="Export compliance report").add_argument("--framework", required=True, choices=[f.value for f in ComplianceFramework])

    # ===== AUDIT COMMANDS =====
    audit_parser = subparsers.add_parser("audit", help="Security audit")
    audit_sub = audit_parser.add_subparsers(dest="audit_command")

    audit_sub.add_parser("log", help="Log event").add_argument("--event-type", required=True, choices=[e.value for e in AuditEventType]).add_argument("--subject-id", required=True).add_argument("--severity", choices=[s.value for s in AuditSeverity], default="info").add_argument("--resource-id").add_argument("--action", choices=[a.value for a in Action]).add_argument("--result", choices=[r.value for r in Effect], default="allow").add_argument("--details", type=json.loads, default="{}").add_argument("--source-ip").add_argument("--user-agent").add_argument("--session-id").add_argument("--request-id").add_argument("--correlation-id").add_argument("--tags", type=json.loads, default="[]")

    audit_sub.add_parser("query", help="Query events").add_argument("--filters", type=json.loads, default="{}").add_argument("--limit", type=int, default=1000)

    audit_sub.add_parser("trail", help="Get trail").add_argument("--entity-type", required=True, choices=["subject", "resource", "session", "correlation"]).add_argument("--entity-id", required=True)

    audit_sub.add_parser("report", help="Generate report").add_argument("--start", type=float, required=True).add_argument("--end", type=float, required=True).add_argument("--subject-id")

    audit_sub.add_parser("anomalies", help="Detect anomalies").add_argument("--subject-id", required=True).add_argument("--window", type=float, default=3600)

    args = parser.parse_args()

    if not args.command:
        parser.print_help()
        return 1

    try:
        result = execute_command(args)
        print(json.dumps(result))
        return 0
    except Exception as e:
        print(json.dumps({"error": str(e)}), file=sys.stderr)
        return 1


def execute_command(args) -> Dict[str, Any]:
    """Execute the parsed command."""

    # --- SECURITY MODELS ---
    if args.command == "models":
        engine = get_security_engine()

        if args.models_command == "subject":
            if args.subject_action == "add":
                subj_data = args.subject
                subject = Subject(
                    subject_id=subj_data["subject_id"],
                    subject_type=subj_data["subject_type"],
                    attributes=subj_data.get("attributes", {}),
                    roles=subj_data.get("roles", []),
                    groups=subj_data.get("groups", []),
                    metadata=subj_data.get("metadata", {})
                )
                engine.add_subject(subject)
                return {"success": True, "subject_id": subject.subject_id}
            elif args.subject_action == "get":
                subject = engine.get_subject(args.subject_id)
                return subject.to_dict() if subject else {"error": "Subject not found"}
            elif args.subject_action == "remove":
                success = engine.remove_subject(args.subject_id)
                return {"success": success}

        elif args.models_command == "resource":
            if args.resource_action == "add":
                res_data = args.resource
                resource = Resource(
                    resource_id=res_data["resource_id"],
                    resource_type=res_data["resource_type"],
                    owner_id=res_data.get("owner_id"),
                    attributes=res_data.get("attributes", {}),
                    labels=res_data.get("labels", {}),
                    metadata=res_data.get("metadata", {})
                )
                engine.add_resource(resource)
                return {"success": True, "resource_id": resource.resource_id}
            elif args.resource_action == "get":
                resource = engine.get_resource(args.resource_id)
                return resource.to_dict() if resource else {"error": "Resource not found"}
            elif args.resource_action == "remove":
                success = engine.remove_resource(args.resource_id)
                return {"success": success}

        elif args.models_command == "permission":
            if args.perm_action == "add":
                perm_data = args.permission
                permission = Permission(
                    permission_id=perm_data["permission_id"],
                    action=Action(perm_data["action"]),
                    resource_type=perm_data["resource_type"],
                    resource_id=perm_data.get("resource_id"),
                    conditions=perm_data.get("conditions", {}),
                    effect=Effect(perm_data.get("effect", "allow")),
                    priority=perm_data.get("priority", 0),
                    granted_by=perm_data.get("granted_by"),
                    granted_at=perm_data.get("granted_at", 0),
                    expires_at=perm_data.get("expires_at"),
                    metadata=perm_data.get("metadata", {})
                )
                engine.add_permission(permission)
                return {"success": True, "permission_id": permission.permission_id}
            elif args.perm_action == "get":
                permission = engine.get_permission(args.permission_id)
                return permission.to_dict() if permission else {"error": "Permission not found"}
            elif args.perm_action == "remove":
                success = engine.remove_permission(args.permission_id)
                return {"success": success}

        elif args.models_command == "role":
            if args.role_action == "add":
                role_data = args.role
                role = Role(
                    role_id=role_data["role_id"],
                    name=role_data["name"],
                    description=role_data["description"],
                    permissions=role_data.get("permissions", []),
                    parent_roles=role_data.get("parent_roles", []),
                    metadata=role_data.get("metadata", {})
                )
                engine.add_role(role)
                return {"success": True, "role_id": role.role_id}
            elif args.role_action == "get":
                role = engine.get_role(args.role_id)
                return role.to_dict() if role else {"error": "Role not found"}
            elif args.role_action == "remove":
                success = engine.remove_role(args.role_id)
                return {"success": success}
            elif args.role_action == "assign":
                success = engine.assign_role(args.subject_id, args.role_id)
                return {"success": success}
            elif args.role_action == "revoke":
                success = engine.revoke_role(args.subject_id, args.role_id)
                return {"success": success}

        elif args.models_command == "policy":
            if args.policy_action == "add":
                policy_data = args.policy
                policy = Policy(
                    policy_id=policy_data["policy_id"],
                    name=policy_data["name"],
                    description=policy_data["description"],
                    model_type=SecurityModelType(policy_data["model_type"]),
                    effect=Effect(policy_data["effect"]),
                    subject_match=policy_data.get("subject_match", {}),
                    resource_match=policy_data.get("resource_match", {}),
                    action_match=[Action(a) for a in policy_data.get("action_match", [])],
                    environment_match=policy_data.get("environment_match", {}),
                    obligations=policy_data.get("obligations", []),
                    advice=policy_data.get("advice", []),
                    priority=policy_data.get("priority", 0),
                    enabled=policy_data.get("enabled", True),
                    valid_from=policy_data.get("valid_from"),
                    valid_until=policy_data.get("valid_until"),
                    metadata=policy_data.get("metadata", {})
                )
                engine.add_policy(policy)
                return {"success": True, "policy_id": policy.policy_id}
            elif args.policy_action == "get":
                policy = engine.get_policy(args.policy_id)
                return policy.to_dict() if policy else {"error": "Policy not found"}
            elif args.policy_action == "remove":
                success = engine.remove_policy(args.policy_id)
                return {"success": success}

        elif args.models_command == "check":
            decision = engine.check_access(
                args.subject_id,
                args.resource_id,
                Action(args.action),
                args.environment
            )
            return decision.to_dict()

        elif args.models_command == "zero-trust":
            decision = engine.evaluate_zero_trust(
                args.subject_id,
                args.resource_id,
                Action(args.action),
                args.context
            )
            return decision.to_dict()

    # --- COMPLIANCE ---
    elif args.command == "compliance":
        engine = get_security_compliance_engine()

        if args.compliance_command == "control":
            if args.control_action == "add":
                ctrl_data = args.control
                control = ComplianceControl(
                    control_id=ctrl_data["control_id"],
                    framework=ComplianceFramework(ctrl_data["framework"]),
                    domain=ctrl_data["domain"],
                    title=ctrl_data["title"],
                    description=ctrl_data["description"],
                    requirement=ctrl_data["requirement"],
                    implementation_guidance=ctrl_data.get("implementation_guidance", ""),
                    testing_procedure=ctrl_data.get("testing_procedure", ""),
                    status=ControlStatus(ctrl_data.get("status", "not_implemented")),
                    responsible_party=ctrl_data.get("responsible_party", ""),
                    evidence=ctrl_data.get("evidence", []),
                    last_assessed=ctrl_data.get("last_assessed"),
                    next_assessment=ctrl_data.get("next_assessment"),
                    metadata=ctrl_data.get("metadata", {})
                )
                engine.add_control(control)
                return {"success": True, "control_id": control.control_id}
            elif args.control_action == "get":
                control = engine.get_control(args.control_id)
                return control.to_dict() if control else {"error": "Control not found"}
            elif args.control_action == "update-status":
                success = engine.update_control_status(args.control_id, ControlStatus(args.status), args.responsible_party)
                return {"success": success}
            elif args.control_action == "list":
                framework = ComplianceFramework(args.framework) if args.framework else None
                domain = args.domain
                if framework and domain:
                    controls = engine.get_controls_by_domain(framework, domain)
                elif framework:
                    controls = engine.get_controls_by_framework(framework)
                else:
                    controls = list(engine.controls.values())
                return {"controls": [c.to_dict() for c in controls]}

        elif args.compliance_command == "evidence":
            if args.evidence_action == "add":
                ev_data = args.evidence
                evidence = ComplianceEvidence(
                    evidence_id=ev_data["evidence_id"],
                    control_id=ev_data["control_id"],
                    evidence_type=EvidenceType(ev_data["evidence_type"]),
                    title=ev_data["title"],
                    description=ev_data["description"],
                    file_path=ev_data.get("file_path"),
                    content_hash=ev_data.get("content_hash"),
                    collected_at=ev_data.get("collected_at", 0),
                    collected_by=ev_data.get("collected_by", ""),
                    valid_until=ev_data.get("valid_until"),
                    metadata=ev_data.get("metadata", {})
                )
                engine.add_evidence(evidence)
                return {"success": True, "evidence_id": evidence.evidence_id}
            elif args.evidence_action == "get":
                evidence = engine.get_evidence(args.evidence_id)
                return evidence.to_dict() if evidence else {"error": "Evidence not found"}
            elif args.evidence_action == "list":
                evidence = engine.get_evidence_for_control(args.control_id)
                return {"evidence": [e.to_dict() for e in evidence]}

        elif args.compliance_command == "assessment":
            if args.assess_action == "create":
                assessment = engine.create_assessment(
                    ComplianceFramework(args.framework),
                    args.scope,
                    args.assessor
                )
                return assessment.to_dict()
            elif args.assess_action == "complete":
                success = engine.complete_assessment(args.assessment_id, args.findings)
                return {"success": success}
            elif args.assess_action == "get":
                assessment = engine.get_assessment(args.assessment_id)
                return assessment.to_dict() if assessment else {"error": "Assessment not found"}

        elif args.compliance_command == "gap":
            if args.gap_action == "list":
                framework = ComplianceFramework(args.framework) if args.framework else None
                gaps = engine.get_gaps(framework, args.status)
                return {"gaps": [g.to_dict() for g in gaps]}
            elif args.gap_action == "resolve":
                success = engine.resolve_gap(args.gap_id)
                return {"success": success}

        elif args.compliance_command == "dashboard":
            return engine.get_compliance_dashboard(ComplianceFramework(args.framework))

        elif args.compliance_command == "report":
            return engine.export_compliance_report(ComplianceFramework(args.framework))

    # --- AUDIT ---
    elif args.command == "audit":
        engine = get_security_audit_engine()

        if args.audit_command == "log":
            event = engine.log_event(
                event_type=AuditEventType(args.event_type),
                subject_id=args.subject_id,
                severity=AuditSeverity(args.severity),
                resource_id=args.resource_id,
                action=Action(args.action) if args.action else None,
                result=Effect(args.result),
                details=args.details,
                source_ip=args.source_ip,
                user_agent=args.user_agent,
                session_id=args.session_id,
                request_id=args.request_id,
                correlation_id=args.correlation_id,
                tags=args.tags
            )
            return event.to_dict()

        elif args.audit_command == "query":
            events = engine.query_events(args.filters, args.limit)
            return {"events": [e.to_dict() for e in events]}

        elif args.audit_command == "trail":
            trail = engine.store.get_trail(args.entity_type, args.entity_id)
            return trail.to_dict() if trail else {"error": "Trail not found"}

        elif args.audit_command == "report":
            return engine.generate_report(args.start, args.end, args.subject_id)

        elif args.audit_command == "anomalies":
            anomalies = engine.detect_anomalies(args.subject_id, args.window)
            return {"anomalies": anomalies}

    return {"error": f"Unknown command: {args.command} {getattr(args, 'subcommand', '')}"}


if __name__ == "__main__":
    sys.exit(main())