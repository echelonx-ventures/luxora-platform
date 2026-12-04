"""UKDA Part 13 — Knowledge Layer CLI (EPIC-UKDA).

The single command-line surface over the Universal Knowledge & Decision
Architecture. It is the operational entry point for repository integration
(``make verify`` governance, CI, pre-commit, developer/agent onboarding):

    python -m engine.knowledge.cli init       # author the seed canonical store
    python -m engine.knowledge.cli validate    # Part 10 gate (exit 1 on invalid)
    python -m engine.knowledge.cli certify      # Part 11 gate (exit 1 on not-certified)
    python -m engine.knowledge.cli search TERMS  # Part 09 institutional-memory search
    python -m engine.knowledge.cli impact CKO    # Part 09 reverse-dependency impact
    python -m engine.knowledge.cli docs          # Part 07/08 generate handbooks
    python -m engine.knowledge.cli portal         # EPIC-DOC-002 generate the knowledge portal
    python -m engine.knowledge.cli bootstrap      # Part 06/14 agent/developer digest
    python -m engine.knowledge.cli stats           # Part 09 coverage/consistency
    python -m engine.knowledge.cli capabilities     # Part 04/09 Repository Self-Awareness

Canonical-home resolution is deliberately NOT here. Ownership determination has exactly one
implementation — the Universal Ownership Framework (``platform.universal_ownership``), invoked
as ``ucos-ownership`` / ``make homing`` — and this CLI holding a second one would be a parallel
constitutional authority (UCOS-UFC-001 UFC-15).

Every command loads the canonical store when present, else falls back to the seed
base, so the tool is useful on a fresh clone. Output is deterministic JSON/Markdown.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any

from engine.knowledge.bootstrap import build_digest
from engine.knowledge.capability import (
    DEFAULT_CATALOG_PATH,
    assimilate_capabilities,
    load_catalog,
)
from engine.knowledge.capability import coverage as capability_coverage
from engine.knowledge.certification import certify_base
from engine.knowledge.docs import DocumentationEngine
from engine.knowledge.errors import KnowledgeError
from engine.knowledge.intelligence import KnowledgeIntelligence
from engine.knowledge.portal import KnowledgePortal
from engine.knowledge.seed import build_seed_base
from engine.knowledge.store import KnowledgeBase, KnowledgeStore
from engine.knowledge.validation import validate_base
from engine.knowledge.knowledge import EvolutionType, KnowledgeEvolution


def _emit(payload: Any) -> None:
    print(json.dumps(payload, sort_keys=True, indent=2, ensure_ascii=False))


def _load_base(store_dir: str | None) -> KnowledgeBase:
    """Load the canonical store if present, else the authored-once seed base."""
    store = KnowledgeStore(store_dir)
    if store.exists():
        return store.load()
    return build_seed_base()


def _cmd_init(args: argparse.Namespace) -> int:
    store = KnowledgeStore(args.store)
    if store.exists() and not args.force:
        print(f"canonical store already exists at {store.directory} (use --force)")
        return 1
    canon, decisions = store.save(build_seed_base())
    print(f"wrote {canon}")
    print(f"wrote {decisions}")
    return 0


def _cmd_validate(args: argparse.Namespace) -> int:
    report = validate_base(_load_base(args.store))
    _emit(report.to_dict())
    return 0 if report.accepted else 1


def _cmd_certify(args: argparse.Namespace) -> int:
    report = certify_base(_load_base(args.store))
    _emit(report.to_dict())
    return 0 if report.certified else 1


def _cmd_search(args: argparse.Namespace) -> int:
    intel = KnowledgeIntelligence(_load_base(args.store))
    hits = intel.search(" ".join(args.terms), limit=args.limit)
    _emit([h.to_dict() for h in hits])
    return 0


def _cmd_impact(args: argparse.Namespace) -> int:
    intel = KnowledgeIntelligence(_load_base(args.store))
    _emit(
        {
            "cko_id": args.cko_id,
            "direct_dependents": list(intel.dependents_of(args.cko_id)),
            "transitive_impact": list(intel.impact_analysis(args.cko_id)),
        }
    )
    return 0


def _cmd_docs(args: argparse.Namespace) -> int:
    base = _load_base(args.store)
    out_dir = Path(args.out) if args.out else (KnowledgeStore(args.store).directory / "handbooks")
    written = DocumentationEngine(base).write_all(out_dir)
    for path in written:
        print(f"wrote {path}")
    return 0


def _cmd_portal(args: argparse.Namespace) -> int:
    base = _load_base(args.store)
    out_dir = Path(args.out) if args.out else (KnowledgeStore(args.store).directory / "portal")
    written = KnowledgePortal(base).write_all(out_dir)
    for path in written:
        print(f"wrote {path}")
    return 0


def _cmd_bootstrap(args: argparse.Namespace) -> int:
    digest = build_digest(_load_base(args.store))
    if args.format == "md":
        print(digest.to_markdown(), end="")
    else:
        _emit(digest.to_dict())
    return 0


def _cmd_stats(args: argparse.Namespace) -> int:
    intel = KnowledgeIntelligence(_load_base(args.store))
    _emit(intel.coverage().to_dict())
    return 0


def _cmd_capabilities(args: argparse.Namespace) -> int:
    """Project discovered capabilities into canonical knowledge (Repository Self-Awareness).

    Read-only by default: it reports what *would* change, so the projection can be run in
    a gate to detect that the canonical layer has fallen behind the repository. ``--write``
    persists. Exit 1 when ``--gate`` is set and the layer is stale, so a capability added
    without its canonical knowledge fails closed.
    """
    records = load_catalog(args.catalog)
    store = KnowledgeStore(args.store)
    base = _load_base(args.store)
    result = assimilate_capabilities(base, records)
    payload: dict[str, Any] = {
        "catalog": args.catalog,
        "discovered": len(records),
        "assimilation": result.to_dict(),
        "coverage_before": capability_coverage(records, base),
        "coverage_after": capability_coverage(records, result.base),
    }
    if args.write:
        canon, decisions = store.save(result.base)
        payload["wrote"] = [str(canon), str(decisions)]
    _emit(payload)
    if args.gate and result.changed:
        return 1
    return 0


def _cmd_get(args: argparse.Namespace) -> int:
    """Get a single CKO by ID."""
    base = _load_base(args.store)
    obj = base.get_object(args.cko_id)
    if obj is None:
        _emit({"error": "not found", "cko_id": args.cko_id})
        return 1
    _emit(obj.to_dict())
    return 0


def _cmd_list(args: argparse.Namespace) -> int:
    """List CKOs with optional filters."""
    base = _load_base(args.store)
    objects = base.objects()

    # Apply filters
    if args.kind:
        objects = tuple(o for o in objects if o.kind.value == args.kind)
    if args.authority:
        objects = tuple(o for o in objects if o.authority.value == args.authority)
    if args.lifecycle:
        objects = tuple(o for o in objects if o.lifecycle.value == args.lifecycle)
    if args.owner:
        objects = tuple(o for o in objects if o.owner == args.owner)
    if args.universe:
        objects = tuple(o for o in objects if o.universe == args.universe)
    if args.active_only:
        objects = tuple(o for o in objects if o.is_active)
    if args.min_confidence is not None:
        objects = tuple(o for o in objects if o.confidence >= args.min_confidence)
    if args.max_uncertainty is not None:
        objects = tuple(o for o in objects if o.uncertainty <= args.max_uncertainty)

    # Limit results
    if args.limit:
        objects = objects[:args.limit]

    _emit({
        "count": len(objects),
        "objects": [o.to_dict() for o in objects],
    })
    return 0


def _cmd_contradictions(args: argparse.Namespace) -> int:
    """Find and report contradictions in the knowledge base."""
    base = _load_base(args.store)
    report = base.contradiction_report()
    _emit(report)
    if args.fail_on_contradiction and report["count"] > 0:
        return 1
    return 0


def _cmd_evolution(args: argparse.Namespace) -> int:
    """Show evolution history for a CKO (requires history file)."""
    store = KnowledgeStore(args.store)
    base = _load_base(args.store)

    if not store._path("canonical-knowledge-history.json").is_file():
        _emit({"error": "no evolution history available", "cko_id": args.cko_id})
        return 1

    history = store.history(args.cko_id)
    if not history:
        _emit({"cko_id": args.cko_id, "history": []})
        return 0

    _emit({
        "cko_id": args.cko_id,
        "history": [h.to_dict() for h in history],
    })
    return 0


def _cmd_confidence(args: argparse.Namespace) -> int:
    """Validate confidence/uncertainty for CKOs."""
    base = _load_base(args.store)
    objects = base.objects()

    if args.cko_id:
        objects = tuple(o for o in objects if o.cko_id == args.cko_id)

    results = []
    for obj in objects:
        validation = {
            "cko_id": obj.cko_id,
            "confidence": obj.confidence,
            "uncertainty": obj.uncertainty,
            "confidence_basis": obj.confidence_basis,
            "effective_confidence": max(0.0, obj.confidence - obj.uncertainty),
            "valid": 0.0 <= obj.confidence <= 1.0
                and 0.0 <= obj.uncertainty <= 1.0
                and (obj.confidence + obj.uncertainty) <= 1.0,
        }
        if not validation["valid"]:
            validation["errors"] = []
            if not (0.0 <= obj.confidence <= 1.0):
                validation["errors"].append("confidence out of range [0, 1]")
            if not (0.0 <= obj.uncertainty <= 1.0):
                validation["errors"].append("uncertainty out of range [0, 1]")
            if (obj.confidence + obj.uncertainty) > 1.0:
                validation["errors"].append("confidence + uncertainty exceeds 1.0")
        results.append(validation)

    _emit({
        "count": len(results),
        "results": results,
    })
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="ucos-knowledge",
        description="UCOS Ω∞ Universal Knowledge & Decision Architecture (UKDA) CLI.",
    )
    parser.add_argument(
        "--store",
        default=None,
        help="canonical knowledge store directory (default: <repo>/knowledge)",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    p_init = sub.add_parser("init", help="author the seed canonical store")
    p_init.add_argument("--force", action="store_true", help="overwrite an existing store")
    p_init.set_defaults(func=_cmd_init)

    sub.add_parser("validate", help="validate the canonical base (Part 10)").set_defaults(
        func=_cmd_validate
    )
    sub.add_parser("certify", help="certify the canonical base (Part 11)").set_defaults(
        func=_cmd_certify
    )

    p_search = sub.add_parser("search", help="search canonical knowledge (Part 09)")
    p_search.add_argument("terms", nargs="+", help="search terms")
    p_search.add_argument("--limit", type=int, default=20)
    p_search.set_defaults(func=_cmd_search)

    p_impact = sub.add_parser("impact", help="reverse-dependency impact (Part 09)")
    p_impact.add_argument("cko_id", help="canonical object id")
    p_impact.set_defaults(func=_cmd_impact)

    p_docs = sub.add_parser("docs", help="generate handbooks (Part 07/08)")
    p_docs.add_argument("--out", default=None, help="output directory")
    p_docs.set_defaults(func=_cmd_docs)

    p_portal = sub.add_parser("portal", help="generate the knowledge portal (EPIC-DOC-002)")
    p_portal.add_argument("--out", default=None, help="output directory")
    p_portal.set_defaults(func=_cmd_portal)

    p_boot = sub.add_parser("bootstrap", help="agent/developer digest (Part 06/14)")
    p_boot.add_argument("--format", choices=("json", "md"), default="json")
    p_boot.set_defaults(func=_cmd_bootstrap)

    sub.add_parser("stats", help="coverage/consistency snapshot (Part 09)").set_defaults(
        func=_cmd_stats
    )

    p_caps = sub.add_parser(
        "capabilities",
        help="project discovered capabilities into canonical knowledge (self-awareness)",
    )
    p_caps.add_argument(
        "--catalog",
        default=DEFAULT_CATALOG_PATH,
        help=f"capability catalogue to project (default: {DEFAULT_CATALOG_PATH})",
    )
    p_caps.add_argument("--write", action="store_true", help="persist the projection")
    p_caps.add_argument(
        "--gate", action="store_true", help="exit 1 when the canonical layer is stale"
    )
    p_caps.set_defaults(func=_cmd_capabilities)

    # New commands for KA.1-4, CB.1-4
    p_get = sub.add_parser("get", help="get a single CKO by ID")
    p_get.add_argument("cko_id", help="canonical object id")
    p_get.set_defaults(func=_cmd_get)

    p_list = sub.add_parser("list", help="list CKOs with optional filters")
    p_list.add_argument("--kind", help="filter by knowledge kind")
    p_list.add_argument("--authority", help="filter by authority tier")
    p_list.add_argument("--lifecycle", help="filter by lifecycle stage")
    p_list.add_argument("--owner", help="filter by owner")
    p_list.add_argument("--universe", help="filter by universe")
    p_list.add_argument("--active-only", action="store_true", help="only active objects")
    p_list.add_argument("--min-confidence", type=float, help="minimum confidence [0, 1]")
    p_list.add_argument("--max-uncertainty", type=float, help="maximum uncertainty [0, 1]")
    p_list.add_argument("--limit", type=int, help="limit results")
    p_list.set_defaults(func=_cmd_list)

    p_contradictions = sub.add_parser("contradictions", help="find contradictions in knowledge base")
    p_contradictions.add_argument("--fail-on-contradiction", action="store_true", help="exit 1 if contradictions found")
    p_contradictions.set_defaults(func=_cmd_contradictions)

    p_evolution = sub.add_parser("evolution", help="show evolution history for a CKO")
    p_evolution.add_argument("cko_id", help="canonical object id")
    p_evolution.set_defaults(func=_cmd_evolution)

    p_confidence = sub.add_parser("confidence", help="validate confidence/uncertainty for CKOs")
    p_confidence.add_argument("--cko-id", help="specific CKO ID to validate")
    p_confidence.set_defaults(func=_cmd_confidence)

    return parser


def main(argv: list[str] | None = None) -> int:
    """CLI entry point: ``python -m engine.knowledge.cli <command>``."""
    parser = build_parser()
    args = parser.parse_args(argv)
    try:
        return int(args.func(args))
    except KnowledgeError as exc:
        print(json.dumps(exc.to_dict(), sort_keys=True, ensure_ascii=False))
        return 2


if __name__ == "__main__":  # pragma: no cover
    raise SystemExit(main())


__all__ = ["build_parser", "main"]
