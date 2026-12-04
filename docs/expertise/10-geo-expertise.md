# Geo Domain Expertise Model

**Foundation:** Geo
**Architecture Domain:** Foundations
**Canonical Owner:** Geo
**Registry Entry:** `_registry/business-domains.json` → foundation: "Geo"
**Status:** Documented
**Date:** 2026-12-02

---

## Purpose

This document defines the expertise model for the Geo foundation. The Geo foundation governs geography, spatial data, places, locations, territories, countries, regions, cities, addresses, coordinates, maps, planets, galaxies, cosmos, space, zones, sites, earth, mars, lunar, and oceans. Expertise in this domain covers the design, implementation, and governance of geospatial systems.

---

## Expertise Areas

### 1. Place & Location Hierarchy
- **Administrative boundaries**: Country, region, province, district, municipality
- **Postal geography**: Postal codes, delivery zones, routing
- **Statistical geography**: Census tracts, MSAs, NUTS, custom regions
- **Custom territories**: Sales territories, service areas, franchise zones

### 2. Coordinate Systems & Projections
- **Geodetic datums**: WGS84, NAD83, ETRS89, local datums
- **Projections**: Web Mercator, UTM, State Plane, equal-area
- **Coordinate formats**: Decimal degrees, DMS, MGRS, what3words
- **Precision & accuracy**: Survey-grade, consumer GPS, IP geolocation

### 3. Spatial Operations
- **Geocoding**: Forward, reverse, batch, autocomplete
- **Routing**: Shortest path, time-based, multi-modal, constraints
- **Proximity**: Radius, drive-time, isochrones, nearest neighbor
- **Spatial analysis**: Intersection, union, buffer, overlay, aggregation

### 4. Place Data Management
- **Place enrichment**: POI, demographics, economics, environment
- **Data sources**: Official, crowdsourced, commercial, derived
- **Quality metrics**: Completeness, accuracy, currency, coverage
- **Versioning**: Boundary changes, renames, merges, splits

### 5. Planetary & Extraterrestrial
- **Planetary coordinate systems**: Mars, Moon, Venus, moons
- **Space zones**: Orbital, Lagrange points, celestial mechanics
- **Time systems**: Solar time, mission elapsed time, UTC offsets
- **Interplanetary addressing**: Delay-tolerant networking

---

## Knowledge Primitives

| Primitive | Description | CKO Kind | Authority |
|-----------|-------------|----------|-----------|
| `PlaceSchema` | Place type definition and hierarchy | STANDARD | ARCHITECTURAL |
| `CoordinateSystem` | CRS definition with parameters | STANDARD | CONSTITUTIONAL |
| `BoundaryData` | Authoritative boundary geometries | FACT | ENGINEERING |
| `GeocodingPolicy` | Geocoding rules and fallback chains | POLICY | CONSTITUTIONAL |
| `SpatialIndex` | Spatial index configuration | STANDARD | ENGINEERING |

---

## Capabilities

| Capability ID | Description | Confidence Basis |
|---------------|-------------|------------------|
| `geo.resolve` | Resolve place to coordinates | Geocoding accuracy benchmarks |
| `geo.boundary` | Retrieve authoritative boundaries | Official source certification |
| `geo.route` | Calculate routes and isochrones | Routing engine validation |
| `geo.analyze` | Spatial analysis operations | GIS test suite compliance |
| `geo.enrich` | Enrich places with contextual data | Data source quality metrics |

---

## Evolution Rules

1. **Coordinate systems are immutable standards** — New CRS via registration (CEL-19)
2. **Boundary data versioned by effective date** — SUPERSESSION for changes
3. **Geocoding policies require constitutional authority** — CEL-05
4. **Place hierarchies follow official sources** — CEL-18 (registry)
5. **Planetary systems follow IAU standards** — CEL-19 (registration)

---

## Cross-Domain Contracts

| Domain | Contract | Description |
|--------|----------|-------------|
| **Context** | `geo.context` | Spatial context via Context foundation |
| **Value** | `geo.currency` | Currency by place via Value foundation |
| **Time** | `geo.timezone` | Timezone by place via Time foundation |
| **Party** | `geo.jurisdiction` | Jurisdiction by place via Party foundation |
| **Knowledge** | `geo.cko` | Place schemas as CKOs via Knowledge foundation |

---

## Registry Mapping

```json
{
  "foundation": "Geo",
  "domains": ["Foundations", "Geography", "Spatial", "Places", "Mapping", "Planetary"],
  "owner": "Geo",
  "primitives": ["PlaceSchema", "CoordinateSystem", "BoundaryData", "GeocodingPolicy", "SpatialIndex"],
  "capabilities": ["geo.resolve", "geo.boundary", "geo.route", "geo.analyze", "geo.enrich"]
}
```

---

## Implementation References

- **Python Engine**: `related/ucos-consolidation/engine/context/spatial.py`, `related/ucos-consolidation/engine/context/geo_bridge.py`
- **JS Platform**: `lib/geo.js`, `lib/places.js`
- **Routes**: `lib/routes/geo.js`
- **Tests**: `test/geo.test.js`

---

## Certification Requirements

| Requirement | Standard | Verification |
|-------------|----------|--------------|
| Boundary accuracy | CEL-18 | Official source verification |
| Geocoding precision | CEL-09 | Accuracy benchmark certification |
| Routing correctness | CEL-03 | Routing engine validation |
| CRS compliance | CEL-19 | EPSG/IAU registry alignment |
| Context resolution | CEL-21 | Downward resolution verification |

---

*This document is a projection of the registry. Run `npm run registry` after registry changes to regenerate.*