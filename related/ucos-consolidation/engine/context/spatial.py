"""UCXI-000001 — Spatial/Geospatial Domain Stub.

The spatial context domain provides geospatial dimensions:
coordinates, coordinate reference systems, geometries, spatial relationships,
administrative boundaries, spatial indexing, projection systems.

Ontological shape (from Part 03):
    - coordinates (mapping, required): The spatial coordinates
    - crs (string, required): Coordinate reference system
    - geometry_type (string, required): The geometry type
    - note (string, optional): Human rationale

This is a STUB implementation - to be completed per S.1 task.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import Enum
from typing import Any

from engine.context.model import ContextValue, ContextDeclaration, values_from_mapping
from engine.context.ontology import DimensionSpec
from engine.context.taxonomy import ContextKind, ContextAuthority


class CoordinateReferenceSystem(str, Enum):
    """Common coordinate reference systems (EPSG codes)."""

    WGS84 = "epsg:4326"  # World Geodetic System 1984 (GPS)
    WGS84_3D = "epsg:4979"  # WGS 84 3D
    WEB_MERCATOR = "epsg:3857"  # Web Mercator (Google Maps, OSM)
    UTM_ZONE_BASE = "epsg:32600"  # UTM Northern Hemisphere base
    UTM_ZONE_SOUTH_BASE = "epsg:32700"  # UTM Southern Hemisphere base
    NAD83 = "epsg:4269"  # North American Datum 1983
    ETRS89 = "epsg:4258"  # European Terrestrial Reference System 1989
    OSGB36 = "epsg:27700"  # Ordnance Survey Great Britain 1936
    JGD2011 = "epsg:6668"  # Japanese Geodetic Datum 2011
    GDA2020 = "epsg:7844"  # Geocentric Datum of Australia 2020
    CUSTOM = "custom"


class GeometryType(str, Enum):
    """GeoJSON geometry types."""

    POINT = "Point"
    MULTI_POINT = "MultiPoint"
    LINE_STRING = "LineString"
    MULTI_LINE_STRING = "MultiLineString"
    POLYGON = "Polygon"
    MULTI_POLYGON = "MultiPolygon"
    GEOMETRY_COLLECTION = "GeometryCollection"
    FEATURE = "Feature"
    FEATURE_COLLECTION = "FeatureCollection"


class SpatialRelationship(str, Enum):
    """Spatial relationship types (DE-9IM / OGC Simple Features)."""

    EQUALS = "equals"
    DISJOINT = "disjoint"
    INTERSECTS = "intersects"
    TOUCHES = "touches"
    CROSSES = "crosses"
    WITHIN = "within"
    CONTAINS = "contains"
    OVERLAPS = "overlaps"
    COVERS = "covers"
    COVERED_BY = "covered_by"


class AdministrativeLevel(str, Enum):
    """Administrative boundary levels."""

    COUNTRY = "country"
    STATE_PROVINCE = "state_province"
    COUNTY_DISTRICT = "county_district"
    MUNICIPALITY = "municipality"
    NEIGHBORHOOD = "neighborhood"
    PARCEL = "parcel"
    CUSTOM = "custom"


SPATIAL_DIMENSIONS: tuple[DimensionSpec, ...] = (
    DimensionSpec(
        name="coordinates",
        value_type="mapping",
        required=True,
        description="The spatial coordinates (GeoJSON-compatible)",
    ),
    DimensionSpec(
        name="crs",
        value_type="string",
        required=True,
        description="Coordinate reference system (EPSG code or custom)",
    ),
    DimensionSpec(
        name="geometry_type",
        value_type="string",
        required=True,
        description="The geometry type (Point, LineString, Polygon, ...)",
    ),
    DimensionSpec(
        name="note",
        value_type="string",
        required=False,
        description="Human rationale for this context assertion.",
    ),
    # Extended dimensions
    DimensionSpec(
        name="bbox",
        value_type="list",
        required=False,
        description="Bounding box [minx, miny, maxx, maxy] in CRS units",
    ),
    DimensionSpec(
        name="precision",
        value_type="string",
        required=False,
        description="Coordinate precision (e.g., 0.0001 degrees, 1 meter)",
    ),
    DimensionSpec(
        name="elevation",
        value_type="number",
        required=False,
        description="Elevation/height value",
    ),
    DimensionSpec(
        name="elevation_crs",
        value_type="string",
        required=False,
        description="Vertical CRS for elevation (e.g., epsg:5773 for EGM2008)",
    ),
    DimensionSpec(
        name="administrative_boundaries",
        value_type="list",
        required=False,
        description="Administrative units containing this location",
    ),
    DimensionSpec(
        name="spatial_index",
        value_type="string",
        required=False,
        description="Spatial index identifier (H3, S2, Quadkey, Geohash, ...)",
    ),
    DimensionSpec(
        name="spatial_resolution",
        value_type="string",
        required=False,
        description="Spatial resolution level for indexed grids",
    ),
    DimensionSpec(
        name="projection",
        value_type="string",
        required=False,
        description="Map projection used for display/analysis",
    ),
    DimensionSpec(
        name="datum_transformations",
        value_type="list",
        required=False,
        description="Datum transformations applied",
    ),
    DimensionSpec(
        name="spatial_relationships",
        value_type="list",
        required=False,
        description="Spatial relationships to other geometries",
    ),
)


@dataclass(frozen=True, slots=True)
class SpatialContext:
    """A spatial/geospatial context specification."""

    coordinates: dict[str, Any]  # GeoJSON geometry coordinates
    crs: str = "epsg:4326"
    geometry_type: str = "Point"
    bbox: list[float] | None = None
    precision: str | None = None
    elevation: float | None = None
    elevation_crs: str | None = None
    administrative_boundaries: list[str] | None = None
    spatial_index: str | None = None
    spatial_resolution: str | None = None
    projection: str | None = None
    datum_transformations: list[str] | None = None
    spatial_relationships: list[dict[str, Any]] | None = None
    note: str = ""

    def to_values(self, authority: ContextAuthority, source: str) -> tuple[ContextValue, ...]:
        values = {
            "coordinates": self.coordinates,
            "crs": self.crs,
            "geometry_type": self.geometry_type,
        }
        if self.bbox:
            values["bbox"] = self.bbox
        if self.precision:
            values["precision"] = self.precision
        if self.elevation is not None:
            values["elevation"] = self.elevation
        if self.elevation_crs:
            values["elevation_crs"] = self.elevation_crs
        if self.administrative_boundaries:
            values["administrative_boundaries"] = self.administrative_boundaries
        if self.spatial_index:
            values["spatial_index"] = self.spatial_index
        if self.spatial_resolution:
            values["spatial_resolution"] = self.spatial_resolution
        if self.projection:
            values["projection"] = self.projection
        if self.datum_transformations:
            values["datum_transformations"] = self.datum_transformations
        if self.spatial_relationships:
            values["spatial_relationships"] = self.spatial_relationships
        if self.note:
            values["note"] = self.note
        return values_from_mapping(values, authority=authority, source=source)

    def to_declaration(
        self,
        namespace: str,
        natural_key: str,
        authority: ContextAuthority = ContextAuthority.OPERATIONAL,
        source: str = "spatial_context",
        boundary: str = "universal",
        parent: str | None = None,
        description: str = "",
    ) -> ContextDeclaration:
        return ContextDeclaration(
            kind=ContextKind.SPATIAL.value,
            namespace=namespace,
            natural_key=natural_key,
            values=self.to_values(authority, source),
            authority=authority,
            boundary=boundary,
            parent=parent,
            description=description or self.note,
        )


__all__ = [
    "CoordinateReferenceSystem",
    "GeometryType",
    "SpatialRelationship",
    "AdministrativeLevel",
    "SPATIAL_DIMENSIONS",
    "SpatialContext",
]