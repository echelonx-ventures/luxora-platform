#!/usr/bin/env python3
"""CLI for the UCOS Governance Engine.

Provides commands for:
- evaluate: Evaluate all 5 governance principles
- decision-tree: Build deterministic decision tree
- audit-trail: Create and seal audit trail
- govern: Run full governance pipeline
- status: Check governance status
- export-docs: Export governance documentation
- verify: Verify integrity of artifacts
"""

import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

# Ensure engine is on path
sys.path.insert(0, str(Path(__file__).parent.parent.parent))

from engine.governance.governance import (
    GOVERNANCE_PRINCIPLES,
    evaluate_all_principles,
    GovernanceReport,
)
from engine.governance.decision_tree import (
    build_decision_tree,
    DecisionTree,
    serialize_tree,
    validate_decision_tree,
    deserialize_tree,
)
from engine.governance.audit import (
    AuditTrailBuilder,
    AuditAction,
    DecisionOutcome,
    AuditSeverity,
    get_audit_store,
)
from engine.governance.pipeline import govern_repository
from engine.governance.contracts import (
    GovernanceUnit,
    GovernanceInput,
    GovernanceStatus,
    StageOutcome,
    RepositoryDecision,
)
from engine.uckp.canonical import content_hash


def create_default_checkers():
    """Create default invariant checker and evidence collector for CLI."""

    def default_invariant_checker(invariant_id: str) -> bool:
        """Default invariant checker - in production, connect to actual registry."""
        # For CLI demo, return True (pass) - real implementation checks registry
        return True

    def default_evidence_collector(invariant_id: str) -> dict[str, Any]:
        """Default evidence collector."""
        return {"check": invariant_id, "source": "cli_default", "timestamp": datetime.now(timezone.utc).isoformat()}

    return default_invariant_checker, default_evidence_collector


def cmd_evaluate(args):
    """Evaluate all governance principles."""
    checker, collector = create_default_checkers()

    # Read input from stdin if provided (for bridge integration)
    input_data = {}
    if not sys.stdin.isatty():
        try:
            input_data = json.load(sys.stdin)
        except:
            pass

    repository_id = input_data.get("repository_id") or args.repository_id

    # Override with provided checkers if any
    if args.invariant_checker:
        # Could load custom checker module
        pass

    report = evaluate_all_principles(
        repository_id=repository_id,
        invariant_checker=checker,
        evidence_collector=collector,
    )

    output = {
        "repository_id": report.repository_id,
        "overall_passed": report.overall_passed,
        "total_violations": report.total_violations,
        "principles": [
            {
                "principle_id": p.principle_id,
                "name": p.principle_name,
                "passed": p.passed,
                "violations": list(p.violations),
                "invariant_results": p.invariant_results,
                "evidence": p.evidence,
            }
            for p in report.principles
        ],
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }

    print(json.dumps(output, indent=2))


def cmd_decision_tree(args):
    """Build the governance decision tree."""
    checker, collector = create_default_checkers()

    # Read input from stdin if provided (for bridge integration)
    input_data = {}
    if not sys.stdin.isatty():
        try:
            input_data = json.load(sys.stdin)
        except:
            pass

    repository_id = input_data.get("repository_id") or args.repository_id

    # Convert boolean gate flags to callables
    validation_gate = (lambda: True) if args.validation_gate else None
    certification_gate = (lambda: True) if args.certification_gate else None
    acceptance_gate = (lambda: True) if args.acceptance_gate else None

    tree = build_decision_tree(
        repository_id=repository_id,
        invariant_checker=checker,
        evidence_collector=collector,
        validation_gate=validation_gate,
        certification_gate=certification_gate,
        acceptance_gate=acceptance_gate,
    )

    output = serialize_tree(tree)
    # serialize_tree already returns canonical JSON string, just print it
    print(output)


def cmd_audit_trail(args):
    """Create and seal an audit trail."""
    # Read events from stdin or file
    if args.events_file:
        with open(args.events_file) as f:
            events = json.load(f)
    else:
        events = json.load(sys.stdin)

    builder = AuditTrailBuilder(args.repository_id)

    for event in events:
        builder.add_record(
            action=AuditAction(event["action"]),
            actor=event["actor"],
            subject=event["subject"],
            outcome=DecisionOutcome(event["outcome"]),
            severity=AuditSeverity(event.get("severity", "info")),
            description=event["description"],
            evidence_refs=event.get("evidence_refs", []),
            metadata=event.get("metadata", {}),
            timestamp=event.get("timestamp"),
        )

    trail = builder.close()

    # Verify integrity
    if not trail.verify_integrity():
        print(json.dumps({"error": "Trail integrity verification failed"}), file=sys.stderr)
        sys.exit(1)

    output = trail.to_dict()
    print(json.dumps(output, indent=2))


def cmd_govern(args):
    """Run full governance pipeline."""
    # Read governance input from file or stdin
    if args.input_file == "-":
        input_data = json.load(sys.stdin)
    else:
        with open(args.input_file) as f:
            input_data = json.load(f)

    # Convert to GovernanceInput
    from engine.validation.contracts import ValidationSubject
    from engine.certification.contracts import CertificationClass

    # For testing, create minimal ValidationSubject objects
    # Real implementation would use proper ValidationSubject from validation engine
    units = []
    for u in input_data["units"]:
        # Create a minimal ValidationSubject for testing
        # In production, this comes from the validation engine
        subject = ValidationSubject(
            target_id=u["subject"]["target_id"],
            blueprint_id=u["subject"].get("blueprint_id", "test-blueprint"),
            provenance_chain=tuple(u["subject"].get("provenance_chain", [])),
            signature=u["subject"].get("signature", {}),
            sbom=u["subject"].get("sbom", {}),
            dependency_closure=tuple(u["subject"].get("dependency_closure", [])),
            disclosure=u["subject"].get("disclosure", None),
            package_sha256=u["subject"].get("package_sha256", "test-sha256"),
            image_reference=u["subject"].get("image_reference", "test-image"),
            runtime_id=u["subject"].get("runtime_id", None),
            blueprint_class=u["subject"].get("blueprint_class", None),
        )
        units.append(GovernanceUnit(
            unit_id=u["unit_id"],
            version=u.get("version", "0.0.0"),
            owner=u.get("owner"),
            registered=u.get("registered", False),
            traceability=tuple(u.get("traceability", [])),
            certification_class=CertificationClass(u.get("certification_class", "ENGINEERING_READINESS")),
            subject=subject,
        ))

    governance_input = GovernanceInput(
        repository_id=input_data["repository_id"],
        epic_id=input_data["epic_id"],
        units=tuple(units),
        repository_facts=input_data.get("repository_facts", {}),
    )

    report = govern_repository(
        governance_input=governance_input,
    )

    output = {
        "repository_id": report.repository_id,
        "epic_id": report.epic_id,
        "governed": report.repository_decision.governed,
        "status": report.repository_decision.status.value,
        "validation_passed": report.repository_decision.validation_passed,
        "certification_passed": report.repository_decision.certification_passed,
        "acceptance_passed": report.repository_decision.acceptance_passed,
        "blocking_reasons": list(report.repository_decision.blocking_reasons),
        "governance_evidence": {
            "units": report.governance_evidence.counts.get("units", 0),
            "validated": report.governance_evidence.counts.get("validated", 0),
            "certified": report.governance_evidence.counts.get("certified", 0),
        },
        "decision_tree_sha256": report.repository_decision.decision_sha256,
        "audit_trail_sha256": None,  # Not part of this pipeline report
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }

    print(json.dumps(output, indent=2))


def cmd_status(args):
    """Check governance status."""
    # In a real implementation, this would check stored governance state
    # For now, return a basic status
    output = {
        "repository_id": args.repository_id,
        "governed": False,  # Would check actual state
        "last_evaluated": None,
        "principles_passed": 0,
        "principles_total": 5,
    }
    print(json.dumps(output, indent=2))


def cmd_export_docs(args):
    """Export governance documentation."""
    output = {
        "principles": {
            p.principle_id: {
                "id": p.principle_id,
                "name": p.name,
                "description": p.statement,
                "invariants": list(p.invariants),
                "refuses": p.refuses,
                "realized_by": p.realized_by,
                "clause_refs": list(p.clause_refs),
            }
            for p in GOVERNANCE_PRINCIPLES
        },
        "invariants": {
            "CEL-INV-01": "Artifacts without complete metadata = 0",
            "CEL-INV-02": "Unknown referents = 0",
            "CEL-INV-03": "Dependency cycles = 0",
            "CEL-INV-04": "Authority cycles = 0",
            "CEL-INV-05": "Certification cycles = 0",
            "CEL-INV-06": "Ownership cycles = 0",
            "CEL-INV-07": "Self-attestations = 0",
            "CEL-INV-08": "Illegal subjects = 0",
            "CEL-INV-09": "Unplaceable subjects = 0",
            "CEL-INV-10": "Duplicate capabilities = 0",
            "CEL-INV-11": "Duplicate owners = 0",
            "CEL-INV-12": "Subjects without identifier = 0",
            "CEL-INV-13": "Hard-coded literals = 0",
            "CEL-INV-16": "Behavior in code = 0",
            "CEL-INV-18": "Hand-written generatable artifacts = 0",
            "CEL-INV-19": "Unregistered executables = 0",
            "CEL-INV-20": "Code change required = 0",
            "CEL-INV-21": "Vendor dependencies outside adapter = 0",
        },
        "pipeline": "Validation -> Certification -> Acceptance",
        "generated_at": datetime.now(timezone.utc).isoformat(),
    }
    print(json.dumps(output, indent=2))


def cmd_verify(args):
    """Verify integrity of governance artifact."""
    if args.artifact_file:
        with open(args.artifact_file) as f:
            artifact = json.load(f)
    else:
        artifact = json.load(sys.stdin)

    artifact_type = args.artifact_type

    if artifact_type == "decision-tree":
        # Verify decision tree integrity using validate_decision_tree
        # Need to deserialize the tree from JSON
        tree_json = json.dumps(artifact, separators=(",", ":"), sort_keys=True)
        tree = deserialize_tree(tree_json)
        result = validate_decision_tree(tree)
        valid = result.is_valid

    elif artifact_type == "audit-trail":
        # Verify audit trail integrity
        from engine.governance.audit import AuditTrail, AuditRecord, AuditAction, AuditSeverity, DecisionOutcome
        records = []
        for r in artifact["records"]:
            records.append(AuditRecord(
                record_id=r["record_id"],
                timestamp=r["timestamp"],
                action=AuditAction(r["action"]),
                actor=r["actor"],
                subject=r["subject"],
                outcome=DecisionOutcome(r["outcome"]),
                severity=AuditSeverity(r["severity"]),
                description=r["description"],
                evidence_refs=tuple(r.get("evidence_refs", [])),
                metadata=r.get("metadata", {}),
                previous_hash=r.get("previous_hash", ""),
            ))
        trail = AuditTrail(
            repository_id=artifact["repository_id"],
            records=tuple(records),
            head_hash=artifact["head_hash"],
            trail_sha256=artifact["trail_sha256"],
            created_at=artifact["created_at"],
            closed=artifact["closed"],
        )
        valid = trail.verify_integrity()

    else:
        print(json.dumps({"error": f"Unknown artifact type: {artifact_type}"}), file=sys.stderr)
        sys.exit(1)

    output = {"valid": valid, "artifact_type": artifact_type}
    print(json.dumps(output, indent=2))


def main():
    parser = argparse.ArgumentParser(description="UCOS Governance Engine CLI")
    subparsers = parser.add_subparsers(dest="command", required=True)

    # evaluate
    p_eval = subparsers.add_parser("evaluate", help="Evaluate all governance principles")
    p_eval.add_argument("repository_id", nargs="?", help="Repository identifier (optional if provided via stdin)")
    p_eval.add_argument("--invariant-checker", help="Custom invariant checker module")
    p_eval.add_argument("--evidence-collector", help="Custom evidence collector module")

    # decision-tree
    p_tree = subparsers.add_parser("decision-tree", help="Build deterministic decision tree")
    p_tree.add_argument("repository_id", nargs="?", help="Repository identifier (optional if provided via stdin)")
    p_tree.add_argument("--validation-gate", action="store_true", default=True)
    p_tree.add_argument("--no-validation-gate", dest="validation_gate", action="store_false")
    p_tree.add_argument("--certification-gate", action="store_true", default=True)
    p_tree.add_argument("--no-certification-gate", dest="certification_gate", action="store_false")
    p_tree.add_argument("--acceptance-gate", action="store_true", default=True)
    p_tree.add_argument("--no-acceptance-gate", dest="acceptance_gate", action="store_false")

    # audit-trail
    p_audit = subparsers.add_parser("audit-trail", help="Create and seal audit trail")
    p_audit.add_argument("repository_id", nargs="?", help="Repository identifier (optional if provided via stdin)")
    p_audit.add_argument("--events-file", help="JSON file with events (default: stdin)")

    # govern
    p_govern = subparsers.add_parser("govern", help="Run full governance pipeline")
    p_govern.add_argument("input_file", nargs="?", default="-", help="JSON file with governance input (use - for stdin)")

    # status
    p_status = subparsers.add_parser("status", help="Check governance status")
    p_status.add_argument("repository_id", nargs="?", help="Repository identifier (optional if provided via stdin)")

    # export-docs
    p_export = subparsers.add_parser("export-docs", help="Export governance documentation")

    # verify
    p_verify = subparsers.add_parser("verify", help="Verify artifact integrity")
    p_verify.add_argument("artifact_type", choices=["decision-tree", "audit-trail"])
    p_verify.add_argument("--artifact-file", help="JSON file with artifact (default: stdin)")

    args = parser.parse_args()

    commands = {
        "evaluate": cmd_evaluate,
        "decision-tree": cmd_decision_tree,
        "audit-trail": cmd_audit_trail,
        "govern": cmd_govern,
        "status": cmd_status,
        "export-docs": cmd_export_docs,
        "verify": cmd_verify,
    }

    if args.command in commands:
        try:
            commands[args.command](args)
        except Exception as e:
            print(json.dumps({"error": str(e)}), file=sys.stderr)
            sys.exit(1)
    else:
        parser.print_help()
        sys.exit(1)


if __name__ == "__main__":
    main()