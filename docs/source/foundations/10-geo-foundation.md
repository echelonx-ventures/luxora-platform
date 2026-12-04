# UCOS Ω∞ — Geo Foundation

**Foundation:** Geo
**Architecture Domain:** Foundations
**Canonical Owner:** Geo
**Registry Entry:** `_registry/business-domains.json` → foundation: "Geo"
**Status:** Documented
**Date:** 2026-12-02

---

## Purpose

The Geo foundation defines geography, spatial data, places, locations, territories, countries, regions, cities, addresses, coordinates, maps, planets, galaxies, cosmos, space, zones, sites, earth, mars, lunar, oceans. Countries hold only the place (AMD-0017); stores serve a set of places with a jurisdiction among them (AMD-0018).

---

## Primitives

| Primitive | Description | Registry Key |
|-----------|-------------|--------------|
| Place | A geographic location with hierarchy | `place` |
| Country | A sovereign place (top-level) | `country` |
| Region | A subnational division | `region` |
| City | A populated place | `city` |
| Address | A structured location for delivery | `address` |
| Coordinate | A geographic coordinate (lat/lon/alt) | `coordinate` |
| Zone | A defined geographic area | `zone` |
| Territory | A governed geographic area | `territory` |

---

## Schemas

- **Place Schema:** `place_id`, `name`, `type`, `parent_id`, `country_id`, `coordinates`, `timezone_id`, `locale_id`, `currency_id`, `status`, `metadata{}`
- **Country Schema:** `country_id`, `place_id`, `iso_alpha2`, `iso_alpha3`, `iso_numeric`, `calling_code`, `tld`, `status`
- **Region Schema:** `region_id`, `place_id`, `country_id`, `code`, `type`, `level`, `status`
- **City Schema:** `city_id`, `place_id`, `region_id`, `population`, `elevation`, `status`
- **Address Schema:** `address_id`, `party_id`, `place_id`, `street`, `number`, `unit`, `postal_code`, `delivery_instructions`, `is_default`, `verified_at`
- **Coordinate Schema:** `coordinate_id`, `place_id`, `latitude`, `longitude`, `altitude`, `precision`, `source`, `captured_at`
- **Zone Schema:** `zone_id`, `name`, `type`, `geometry`, `places[]`, `rules[]`, `status`
- **Territory Schema:** `territory_id`, `name`, `jurisdiction_id`, `places[]`, `governance`, `status`

---

## Capabilities

| Capability | Description | Owner |
|------------|-------------|-------|
| `geo.place.resolve` | Resolve place hierarchy | Geo |
| `geo.country.list` | List countries | Geo |
| `geo.address.validate` | Validate address | Geo |
| `geo.coordinate.lookup` | Lookup place by coordinate | Geo |
| `geo.zone.query` | Query zones for a place | Geo |
| `geo.territory.resolve` | Resolve territory for a place | Geo |

---

## Laws & Invariants

- **LAW-008 (Independent Authorities):** Countries hold only the place; stores serve places, don't embed country.
- **LAW-014 (Infinite Extensibility):** New places, planets, galaxies by registration.
- **LAW-016 (Contextual Distribution):** Place settings resolve down hierarchy.
- **CEL-16 (Authorities Independent):** Geo doesn't embed Currency or Time primitives.
- **CEL-21 (Context Resolves Down):** Place configuration inherits down.

---

## UMB References

- **UMB-001:** Master Book Architecture (geo knowledge layer)
- **UMB-003:** Identity Architecture (place identity)
- **UMB-012:** Synchronization Architecture (geo data sync)

---

## Implementation References

- **Python Engine:** `related/ucos-consolidation/engine/context/spatial.py` (planned)
- **JS Platform:** `lib/geo.js`, `lib/places.js`, `lib/stores.js`, `lib/subdivisions.js`
- **Routes:** `lib/routes/geo.js`, `lib/routes/places.js`, `lib/routes/stores.js`
- **Tests:** `test/geo.js`, `test/places.js`, `test/stores.js`

---

## Registry Mapping

```json
{
  "foundation": "Geo",
  "domains": ["Geography", "Spatial Data", "Places", "Locations", "Territories", "Countries", "Regions", "Cities", "Addresses", "Coordinates", "Maps", "Planets", "Galaxies", "Cosmos", "Space", "Zones", "Sites", "Earth", "Mars", "Lunar", "Oceans"],
  "owner": "Geo",
  "primitives": ["place", "country", "region", "city", "address", "coordinate", "zone", "territory"],
  "capabilities": ["geo.place.resolve", "geo.country.list", "geo.address.validate", "geo.coordinate.lookup", "geo.zone.query", "geo.territory.resolve"]
}
```

---

*This document is a projection of the registry. Run `npm run registry` after registry changes to regenerate.*