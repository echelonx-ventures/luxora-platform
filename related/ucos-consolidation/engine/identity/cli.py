#!/usr/bin/env python3
"""
Identity Engine CLI for UCOS Ω∞
Provides command-line interface for identity resolution and verification.
"""

import argparse
import json
import sys
import os
from typing import Dict, Any, List, Optional

# Add engine to path
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from engine.identity.resolution import (
    Identity, IdentityKind, IdentityStatus, VerificationLevel,
    IdentityAttribute, IdentityResolutionEngine, InMemoryIdentityStore,
    get_identity_resolution_engine, mint_identity, resolve_identity
)
from engine.identity.verification import (
    IdentityVerificationEngine, VerificationMethod, VerificationStatus,
    AttestationType, VerificationPolicy, Attestation,
    get_identity_verification_engine
)


def main():
    parser = argparse.ArgumentParser(description="UCOS Ω∞ Identity Engine CLI")
    subparsers = parser.add_subparsers(dest="command", help="Commands")

    # ===== RESOLUTION COMMANDS =====
    resolution_parser = subparsers.add_parser("identity", help="Identity management")
    resolution_sub = resolution_parser.add_subparsers(dest="identity_command")

    # identity mint
    mint_parser = resolution_sub.add_parser("mint", help="Mint or get identity")
    mint_parser.add_argument("--kind", required=True, choices=[k.value for k in IdentityKind])
    mint_parser.add_argument("--namespace", required=True)
    mint_parser.add_argument("--natural-key", required=True)
    mint_parser.add_argument("--display-name", default="")

    # identity resolve
    resolve_parser = resolution_sub.add_parser("resolve", help="Resolve identity by ID")
    resolve_parser.add_argument("--identity-id", required=True)

    # identity resolve-by-key
    resolve_key_parser = resolution_sub.add_parser("resolve-by-key", help="Resolve by natural key")
    resolve_key_parser.add_argument("--kind", required=True, choices=[k.value for k in IdentityKind])
    resolve_key_parser.add_argument("--namespace", required=True)
    resolve_key_parser.add_argument("--natural-key", required=True)

    # identity update
    update_parser = resolution_sub.add_parser("update", help="Update identity")
    update_parser.add_argument("--identity-id", required=True)
    update_parser.add_argument("--display-name")
    update_parser.add_argument("--status", choices=[s.value for s in IdentityStatus])
    update_parser.add_argument("--metadata", type=json.loads, default="{}")

    # identity attribute
    attr_parser = resolution_sub.add_parser("attribute", help="Attribute management")
    attr_sub = attr_parser.add_subparsers(dest="attr_action")
    attr_sub.add_parser("add", help="Add attribute").add_argument("--identity-id", required=True).add_argument("--attribute", type=json.loads, required=True)
    attr_sub.add_parser("verify", help="Verify attribute").add_argument("--identity-id", required=True).add_argument("--attribute-id", required=True).add_argument("--level", required=True, choices=[l.value for l in VerificationLevel]).add_argument("--verified-by", required=True)

    # identity relationship
    rel_parser = resolution_sub.add_parser("relationship", help="Relationship management")
    rel_sub = rel_parser.add_subparsers(dest="rel_action")
    rel_sub.add_parser("add", help="Add relationship").add_argument("--identity-id", required=True).add_argument("--type", required=True).add_argument("--target-id", required=True)
    rel_sub.add_parser("remove", help="Remove relationship").add_argument("--identity-id", required=True).add_argument("--type", required=True).add_argument("--target-id", required=True)
    rel_sub.add_parser("get", help="Get relationships").add_argument("--identity-id", required=True).add_argument("--type")

    # identity search
    search_parser = resolution_sub.add_parser("search", help="Search identities")
    search_parser.add_argument("--filters", type=json.loads, default="{}")
    search_parser.add_argument("--limit", type=int, default=100)

    # identity status
    status_parser = resolution_sub.add_parser("status", help="Change identity status")
    status_parser.add_argument("--identity-id", required=True)
    status_parser.add_argument("--action", required=True, choices=["activate", "deactivate", "suspend"])

    # identity tree
    tree_parser = resolution_sub.add_parser("tree", help="Get identity relationship tree")
    tree_parser.add_argument("--identity-id", required=True)
    tree_parser.add_argument("--depth", type=int, default=3)

    # ===== VERIFICATION COMMANDS =====
    verify_parser = subparsers.add_parser("verification", help="Verification management")
    verify_sub = verify_parser.add_subparsers(dest="verify_command")

    # verification start
    start_parser = verify_sub.add_parser("start", help="Start verification")
    start_parser.add_argument("--identity-id", required=True)
    start_parser.add_argument("--attribute", required=True)
    start_parser.add_argument("--method", required=True, choices=[m.value for m in VerificationMethod])
    start_parser.add_argument("--metadata", type=json.loads, default="{}")

    # verification complete
    complete_parser = verify_sub.add_parser("complete", help="Complete verification")
    complete_parser.add_argument("--challenge-id", required=True)
    complete_parser.add_argument("--response", type=json.loads, required=True)

    # verification policy
    policy_parser = verify_sub.add_parser("policy", help="Policy management")
    policy_sub = policy_parser.add_subparsers(dest="policy_action")
    policy_sub.add_parser("create", help="Create policy").add_argument("--policy", type=json.loads, required=True)
    policy_sub.add_parser("evaluate", help="Evaluate identity against policy").add_argument("--identity-id", required=True).add_argument("--policy-id", required=True)

    # verification attestation
    attest_parser = verify_sub.add_parser("attestation", help="Attestation management")
    attest_sub = attest_parser.add_subparsers(dest="attest_action")
    attest_sub.add_parser("issue", help="Issue attestation").add_argument("--type", required=True, choices=[a.value for a in AttestationType]).add_argument("--subject-id", required=True).add_argument("--issuer-id", required=True).add_argument("--claims", type=json.loads, required=True).add_argument("--expires-at", type=float)
    attest_sub.add_parser("revoke", help="Revoke attestation").add_argument("--attestation-id", required=True).add_argument("--reason", required=True)
    attest_sub.add_parser("get", help="Get attestations for subject").add_argument("--subject-id", required=True)

    # verification status
    verify_sub.add_parser("status", help="Get verification status").add_argument("--identity-id", required=True)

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

    # --- IDENTITY RESOLUTION ---
    if args.command == "identity":
        engine = get_identity_resolution_engine()

        if args.identity_command == "mint":
            kind = IdentityKind(args.kind)
            identity = engine.mint_or_get(kind, args.namespace, args.natural_key, args.display_name)
            return identity.to_dict()

        elif args.identity_command == "resolve":
            identity = engine.resolve(args.identity_id)
            return identity.to_dict() if identity else {"error": "Identity not found"}

        elif args.identity_command == "resolve-by-key":
            kind = IdentityKind(args.kind)
            identity = engine.resolve_by_natural_key(kind, args.namespace, args.natural_key)
            return identity.to_dict() if identity else {"error": "Identity not found"}

        elif args.identity_command == "update":
            identity = engine.resolve(args.identity_id)
            if not identity:
                return {"error": "Identity not found"}
            if args.display_name:
                identity.display_name = args.display_name
            if args.status:
                identity.status = IdentityStatus(args.status)
            if args.metadata:
                identity.metadata.update(args.metadata)
            engine.update_identity(identity)
            return identity.to_dict()

        elif args.identity_command == "attribute":
            if args.attr_action == "add":
                identity = engine.resolve(args.identity_id)
                if not identity:
                    return {"error": "Identity not found"}
                attr_data = args.attribute
                attribute = IdentityAttribute(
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
                identity.add_attribute(attribute)
                engine.update_identity(identity)
                return {"success": True, "attribute_id": attribute.attribute_id}

            elif args.attr_action == "verify":
                success = engine.verify_attribute(
                    args.identity_id,
                    args.attribute_id,
                    VerificationLevel(args.level),
                    args.verified_by
                )
                return {"success": success}

        elif args.identity_command == "relationship":
            if args.rel_action == "add":
                success = engine.add_relationship(args.identity_id, args.type, args.target_id)
                return {"success": success}
            elif args.rel_action == "remove":
                success = engine.remove_relationship(args.identity_id, args.type, args.target_id)
                return {"success": success}
            elif args.rel_action == "get":
                return engine.get_relationships(args.identity_id, args.type)

        elif args.identity_command == "search":
            # Convert string filters to enums
            filters = args.filters.copy()
            if "kind" in filters:
                filters["kind"] = IdentityKind(filters["kind"])
            if "status" in filters:
                filters["status"] = IdentityStatus(filters["status"])
            if "verification_level" in filters:
                filters["verification_level"] = VerificationLevel(filters["verification_level"])
            identities = engine.search(filters, args.limit)
            return {"identities": [i.to_dict() for i in identities]}

        elif args.identity_command == "status":
            identity = engine.resolve(args.identity_id)
            if not identity:
                return {"error": "Identity not found"}
            if args.action == "activate":
                success = engine.activate(args.identity_id)
            elif args.action == "deactivate":
                success = engine.deactivate(args.identity_id)
            elif args.action == "suspend":
                success = engine.suspend(args.identity_id)
            return {"success": success, "identity": engine.resolve(args.identity_id).to_dict()}

        elif args.identity_command == "tree":
            return engine.get_identity_tree(args.identity_id, args.depth)

    # --- VERIFICATION ---
    elif args.command == "verification":
        resolution_engine = get_identity_resolution_engine()
        engine = get_identity_verification_engine(resolution_engine)

        # Register email OTP provider by default
        class MockEmailProvider:
            def __init__(self):
                self.codes = {}
            def send_email(self, to, subject, body):
                pass
        from engine.identity.verification import EmailOTPProvider
        provider = EmailOTPProvider(MockEmailProvider().send_email)
        engine.register_provider(provider)

        if args.verify_command == "start":
            method = VerificationMethod(args.method)
            challenge = engine.start_verification(args.identity_id, args.attribute, method, args.metadata)
            return challenge.to_dict() if challenge else {"error": "Failed to create challenge"}

        elif args.verify_command == "complete":
            success = engine.complete_verification(args.challenge_id, args.response)
            return {"success": success}

        elif args.verify_command == "policy":
            if args.policy_action == "create":
                policy_data = args.policy
                policy = VerificationPolicy(
                    policy_id=policy_data["policy_id"],
                    name=policy_data["name"],
                    description=policy_data["description"],
                    required_attributes=policy_data["required_attributes"],
                    required_attestations=policy_data.get("required_attestations", []),
                    max_verification_age=policy_data.get("max_verification_age", 365 * 24 * 3600),
                    metadata=policy_data.get("metadata", {})
                )
                engine.create_verification_policy(policy)
                return {"success": True, "policy_id": policy.policy_id}
            elif args.policy_action == "evaluate":
                result = engine.evaluate_policy(args.identity_id, args.policy_id)
                return result or {"error": "Identity or policy not found"}

        elif args.verify_command == "attestation":
            if args.attest_action == "issue":
                att_type = AttestationType(args.type)
                attestation = engine.issue_attestation(
                    att_type,
                    args.subject_id,
                    args.issuer_id,
                    args.claims,
                    args.expires_at
                )
                return attestation.to_dict()
            elif args.attest_action == "revoke":
                success = engine.revoke_attestation(args.attestation_id, args.reason)
                return {"success": success}
            elif args.attest_action == "get":
                attestations = engine.get_attestations_for(args.subject_id)
                return {"attestations": [a.to_dict() for a in attestations]}

        elif args.verify_command == "status":
            return engine.get_verification_status(args.identity_id)

    return {"error": f"Unknown command: {args.command} {getattr(args, 'subcommand', '')}"}


if __name__ == "__main__":
    sys.exit(main())