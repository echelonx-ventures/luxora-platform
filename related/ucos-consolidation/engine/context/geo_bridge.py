"""UCXI-000001 Geo Bridge — JS ↔ Python spatial context bridge.

This module provides the bridge between the JS platform's place/country system
(lib/places.js, lib/geo.js) and the Python context engine's spatial/location axis.

The JS platform stores places in the kernel with ISO 3166-1 country codes and
subdivision codes. The Python context engine provides the spatial context kind
with location-derived resolution of calendar, timezone, currency, language,
jurisdiction, and other axes.

This bridge allows:
1. JS to request spatial context resolution from Python
2. Python to register JS place data as reference frames
3. Synchronization of place hierarchies between both systems
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any

from engine.context.location import (
    LOCATION,
    AXIS_DERIVATION,
    UNRESOLVED,
    ReferenceFrame,
    FrameRegistry,
    LocationResolution,
    build_frame_registry,
    frames_from_catalog,
    location_determined_axes,
    axis_order,
    derivation_path,
    load_catalog,
)
from engine.context.location_assurance import validate_location, certify_location
from engine.context.ontology import UNIVERSAL_ONTOLOGY
from engine.context.taxonomy import ContextKind, UNIVERSAL_TAXONOMY
from engine.context.registry import ContextRegistry
from engine.context.catalog import bootstrap_registry
from engine.uckp.canonical import content_hash


@dataclass(frozen=True, slots=True)
class GeoBridgeConfig:
    """Configuration for the geo bridge."""
    js_places_path: str = "lib/seed/places.json"
    frame_namespace: str = "ucos.context.frame"
    enable_auto_sync: bool = True


@dataclass(frozen=True, slots=True)
class PlaceFrame:
    """A place expressed as a reference frame for the context engine."""
    place_code: str
    place_name: str
    place_path: str
    country_code: str
    subdivision_code: str | None
    currency_code: str
    locale: str
    timezone: str
    calendar: str = "gregorian"
    jurisdiction: str | None = None
    tax_model: str | None = None
    language: str | None = None
    coordinate_system: str | None = None
    active: bool = True


def places_json_to_frames(places_json: dict[str, Any]) -> list[PlaceFrame]:
    """Convert JS places.json seed data to Python reference frames."""
    frames = []

    # Get country and subdivision schemes
    kind = places_json.get("kind", {})
    country_scheme = None
    subdivision_scheme = None
    for scheme in kind.get("schemes", []):
        if scheme.get("key") == "country":
            country_scheme = scheme.get("code", "country")
        elif scheme.get("key") == "subdivision":
            subdivision_scheme = scheme.get("code", "subdivision")

    # Process declared places
    for declared in places_json.get("declared", []):
        code = declared.get("code")
        if not code:
            continue

        # Determine if country or subdivision
        is_country = code in [c.get("code") for c in places_json.get("countries", [])]

        # Get country info
        country_code = code if is_country else code.split("-")[0] if "-" in code else code[:2].upper()

        # Find currency from countries list
        currency_code = "USD"
        locale = "en-US"
        timezone = "UTC"
        for c in places_json.get("countries", []):
            if c.get("code") == country_code:
                currency_code = c.get("currency", "USD")
                locale = c.get("locale", "en-US")
                break

        frame = PlaceFrame(
            place_code=code.upper(),
            place_name=declared.get("name", code),
            place_path=declared.get("path", code.lower()),
            country_code=country_code,
            subdivision_code=code.upper() if not is_country else None,
            currency_code=currency_code,
            locale=locale,
            timezone=timezone,
        )
        frames.append(frame)

    return frames


def frames_to_reference_frames(frames: list[PlaceFrame]) -> dict[str, Any]:
    """Convert PlaceFrame objects to reference-frames.json format."""
    reference_frames = {}

    for frame in frames:
        if not frame.active:
            continue

        frame_key = f"{frame.place_code.lower()}"

        reference_frames[frame_key] = {
            "key": frame_key,
            "name": frame.place_name,
            "location": frame.place_path,
            "axes": {
                "currency": frame.currency_code,
                "language": frame.locale.split("-")[0] if "-" in frame.locale else frame.locale,
                "locale": frame.locale,
                "timezone": frame.timezone,
                "calendar": frame.calendar,
                "jurisdiction": frame.jurisdiction or frame.country_code.lower(),
                "tax_model": frame.tax_model or "standard",
            },
            "metadata": {
                "source": "js_places_bridge",
                "place_code": frame.place_code,
                "country_code": frame.country_code,
                "subdivision_code": frame.subdivision_code,
            }
        }

    return {"frames": reference_frames}


def register_js_places_in_python_context(places_json: dict[str, Any]) -> ContextRegistry:
    """Register JS places as reference frames in the Python context registry."""
    registry = bootstrap_registry()
    frames = places_json_to_frames(places_json)
    ref_frames = frames_to_reference_frames(frames)

    # Build frame registry with JS places
    frame_registry = build_frame_registry(ref_frames.get("frames", {}))

    # Build context registry with frames
    context_registry = build_context_registry(frame_registry)

    return context_registry


def resolve_spatial_context_for_place(
    place_code: str,
    axes: list[str] | None = None
) -> dict[str, Any]:
    """Resolve spatial context axes for a given place code.

    Args:
        place_code: ISO 3166-1 country code or subdivision code
        axes: Optional list of axes to resolve (currency, timezone, locale, calendar, jurisdiction, tax_model)

    Returns:
        Dict with resolved axes and derivation path
    """
    registry = bootstrap_registry()
    frame_registry = build_frame_registry({})
    context_registry = build_context_registry(frame_registry)

    # Resolve location context
    result = resolve_location(
        context_registry,
        location=place_code.lower(),
        axes=axes
    )

    return result.to_dict() if hasattr(result, 'to_dict') else {"location": place_code, "resolved": result}


def validate_js_geo_against_python(places_json: dict[str, Any]) -> dict[str, Any]:
    """Validate JS geo data against Python context engine rules."""
    registry = register_js_places_in_python_context(places_json)

    # Run location validation
    validation_result = validate_location(registry)

    # Run location certification
    cert_result = certify_location(registry)

    return {
        "validation": validation_result.to_dict() if hasattr(validation_result, 'to_dict') else str(validation_result),
        "certification": cert_result.to_dict() if hasattr(cert_result, 'to_dict') else str(cert_result),
        "registry_digest": registry.digest() if hasattr(registry, 'digest') else None,
    }


def get_universal_spatial_ontology() -> dict[str, Any]:
    """Get the universal spatial ontology for JS consumption."""
    return {
        "spatial_kind": ContextKind.SPATIAL.value,
        "dimensions": UNIVERSAL_ONTOLOGY.get_kind_shape(ContextKind.SPATIAL).to_dict() if hasattr(UNIVERSAL_ONTOLOGY.get_kind_shape(ContextKind.SPATIAL), 'to_dict') else str(UNIVERSAL_ONTOLOGY.get_kind_shape(ContextKind.SPATIAL)),
        "taxonomy": UNIVERSAL_TAXONOMY.to_dict(),
        "location_axis": LOCATION,
    }


def create_geo_bridge_cli() -> int:
    """CLI entry point for geo bridge operations."""
    import argparse
    import sys

    parser = argparse.ArgumentParser(description="UCOS Geo Bridge CLI")
    subparsers = parser.add_subparsers(dest="command", required=True)

    # validate command
    validate_parser = subparsers.add_parser("validate", help="Validate JS places against Python context")
    validate_parser.add_argument("--places", default="lib/seed/places.json", help="Path to places.json")

    # resolve command
    resolve_parser = subparsers.add_parser("resolve", help="Resolve spatial context for a place")
    resolve_parser.add_argument("place_code", help="ISO country or subdivision code")
    resolve_parser.add_argument("--axes", nargs="+", help="Axes to resolve")

    # frames command
    frames_parser = subparsers.add_parser("frames", help="Generate reference frames from JS places")
    frames_parser.add_argument("--places", default="lib/seed/places.json", help="Path to places.json")
    frames_parser.add_argument("--out", help="Output file for reference frames")

    # ontology command
    subparsers.add_parser("ontology", help="Get universal spatial ontology")

    args = parser.parse_args()

    if args.command == "validate":
        with open(args.places) as f:
            places = json.load(f)
        result = validate_js_geo_against_python(places)
        print(json.dumps(result, indent=2, sort_keys=True))
        return 0

    elif args.command == "resolve":
        result = resolve_spatial_context_for_place(args.place_code, args.axes)
        print(json.dumps(result, indent=2, sort_keys=True))
        return 0

    elif args.command == "frames":
        with open(args.places) as f:
            places = json.load(f)
        frames = places_json_to_frames(places)
        ref_frames = frames_to_reference_frames(frames)
        if args.out:
            with open(args.out, "w") as f:
                json.dump(ref_frames, f, indent=2, sort_keys=True)
        else:
            print(json.dumps(ref_frames, indent=2, sort_keys=True))
        return 0

    elif args.command == "ontology":
        result = get_universal_spatial_ontology()
        print(json.dumps(result, indent=2, sort_keys=True))
        return 0

    return 1


if __name__ == "__main__":
    import sys
    sys.exit(create_geo_bridge_cli())