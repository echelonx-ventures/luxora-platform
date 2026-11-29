# Stores and organisation

> Generated from `_registry/business-domains.json`, the code and `docs/source/stores.md` — edit those, then run `node scripts/domain-docs.js`.

## Overview

The stores on the platform and how each is organised: creating and configuring a store from its setup answers, its departments and org units, its tenancy tree and its look.

**Foundation domain:** Party · **Used by:** Store administrator, Platform administrator

## Architecture

| Module | What it is |
|---|---|
| `lib/branding.js` | Branding System - Platform & Store Hierarchy |
| `lib/compose.js` | ════════════════════════════════════════════════════════════════════════════ UCOS Ω∞ — THE COMPOSITION ENGINE Application = Capability Composition. NOT Application = Custom Code. ════════════════════════════════════════════════════════════════════════════ |
| `lib/platform-discovery.js` | discovery: the capabilities a platform needs, derived from what it answered at setup (GLOBAL_MASTER.md §4, roadmap P29; owner Package). |
| `lib/platform-setup.js` | configuring a platform by its setup steps (GLOBAL_MASTER.md §4, roadmap P29; owner Package). |
| `lib/store-domains.js` | the addresses a store answers at. |
| `lib/stores.js` | stores on the kernel (P09, owners Party and Relationship). |
| `lib/tenancy.js` | universal tenancy hierarchy Platform → Tenant → Organization → Business Unit → Brand → Store → Channel. Every node is one row; the materialized `path` makes subtree queries a LIKE away, mirroring GOIP's hierarchy paths (earth.in.bihar.patna) so operators think one way. The hierarchy is also the *config cascade*: a setting resolved at a Store inherits from Store → Brand → Business Unit → Organization → Tenant → Platform, deepest wins. |
| `lib/routes/stores.js` | stores domain routes (moved from lib/api.js; _registry/business-domains.json). Each handler answers one route of the stores domain. What it needs from the shared HTTP kit (lib/api.js) is passed in as `kit`. |

## Data model

### `tenants`

| Column | Type |
|---|---|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `slug` | TEXT NOT NULL UNIQUE |
| `name` | TEXT NOT NULL |
| `domain` | TEXT DEFAULT '' |
| `status` | TEXT NOT NULL DEFAULT 'active' |
| `created_at` | TEXT NOT NULL DEFAULT (datetime('now')) |
| `mode` | TEXT NOT NULL DEFAULT 'marketplace' |
| `industries` | TEXT DEFAULT '[]' |
| `profile` | TEXT DEFAULT '{}' |
| `region` | TEXT DEFAULT 'global' |
| `sso_provider` | TEXT DEFAULT '' |
| `cdn` | TEXT DEFAULT '' |
| `uid` | TEXT |

### `tenant_state`

| Column | Type |
|---|---|
| `sid` | TEXT NOT NULL |
| `tenant_id` | INTEGER NOT NULL |
| `zip` | TEXT NOT NULL DEFAULT '98109' |
| `gift_balance` | REAL NOT NULL DEFAULT 0 |
| `coupon` | TEXT DEFAULT '' |
| `place` | TEXT DEFAULT '' |
| `currency` | TEXT DEFAULT '' |
| `uid` | TEXT |

### `departments`

| Column | Type |
|---|---|
| `tenant_id` | INTEGER NOT NULL DEFAULT 1 |
| `key` | TEXT NOT NULL |
| `label` | TEXT NOT NULL |
| `icon` | TEXT DEFAULT '🏷️' |
| `active` | INTEGER NOT NULL DEFAULT 1 |
| `position` | INTEGER NOT NULL DEFAULT 0 |
| `deleted_at` | TEXT |
| `uid` | TEXT |

### `tenant_entities`

| Column | Type |
|---|---|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `tenant_id` | INTEGER NOT NULL |
| `entity` | TEXT NOT NULL |
| `enabled` | INTEGER NOT NULL DEFAULT 1 |
| `requirement` | TEXT NOT NULL DEFAULT 'optional' |
| `custom_name` | TEXT |
| `config` | TEXT NOT NULL DEFAULT '{}' |
| `created_at` | TEXT NOT NULL DEFAULT (datetime('now')) |

### `tenancy_nodes`

| Column | Type |
|---|---|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `tenant_id` | INTEGER NOT NULL |
| `kind` | TEXT NOT NULL |
| `/*` | organization · business_unit · brand · store · channel · … */ parent_id INTEGER |
| `/*` | NULL = the tenant root |
| `which` | is created once and immortal */ slug TEXT NOT NULL |
| `name` | TEXT NOT NULL |
| `path` | TEXT NOT NULL |
| `/*` | root.child.grandchild — UNIQUE within a tenant */ status TEXT NOT NULL DEFAULT 'active' |
| `/*` | active · suspended (a suspended node blocks creates beneath it) */ profile TEXT DEFAULT '{}' |
| `/*` | free-form JSON: addresses |
| `contacts` |  |
| `legal` | entity facts */ config TEXT DEFAULT '{}' |
| `/*` | inline config; tenancy_config rows are the typed overrides */ uid TEXT |
| `created_at` | TEXT NOT NULL DEFAULT (datetime('now')) |

### `tenancy_config`

| Column | Type |
|---|---|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `tenant_id` | INTEGER NOT NULL |
| `node_id` | INTEGER NOT NULL |
| `key` | TEXT NOT NULL |
| `value` | TEXT DEFAULT '{}' |
| `updated_at` | TEXT NOT NULL DEFAULT (datetime('now')) |

### `platform_branding`

| Column | Type |
|---|---|
| `id` | INTEGER PRIMARY KEY |
| `name` | TEXT |
| `logo` | TEXT |
| `tagline` | TEXT |
| `colors` | TEXT NOT NULL DEFAULT '{}' |
| `fonts` | TEXT NOT NULL DEFAULT '{}' |
| `updated_at` | TEXT NOT NULL DEFAULT (datetime('now')) |

### `store_branding`

| Column | Type |
|---|---|
| `tenant_id` | INTEGER PRIMARY KEY |
| `name` | TEXT |
| `logo` | TEXT |
| `tagline` | TEXT |
| `colors` | TEXT NOT NULL DEFAULT '{}' |
| `fonts` | TEXT NOT NULL DEFAULT '{}' |
| `updated_at` | TEXT NOT NULL DEFAULT (datetime('now')) |

### `store_branding_perms`

| Column | Type |
|---|---|
| `tenant_id` | INTEGER PRIMARY KEY |
| `can_change_name` | INTEGER NOT NULL DEFAULT 0 |
| `can_change_logo` | INTEGER NOT NULL DEFAULT 0 |
| `can_change_colors` | INTEGER NOT NULL DEFAULT 0 |
| `can_change_fonts` | INTEGER NOT NULL DEFAULT 0 |
| `can_change_footer` | INTEGER NOT NULL DEFAULT 0 |
| `can_change_nav` | INTEGER NOT NULL DEFAULT 0 |

### `store_domains`

| Column | Type |
|---|---|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `tenant_id` | INTEGER NOT NULL |
| `host` | TEXT NOT NULL |
| `token` | TEXT NOT NULL |
| `verified_at` | TEXT |
| `is_primary` | INTEGER NOT NULL DEFAULT 0 |
| `checked_at` | TEXT |
| `failing_since` | TEXT |
| `error` | TEXT DEFAULT '' |
| `created_at` | TEXT NOT NULL DEFAULT (datetime('now')) |

## API reference

Every call is JSON over HTTPS; store calls carry the store (`?store=`) and the session; mutating calls accept an `Idempotency-Key` header where noted.

| Method and path | Handler | What it does |
|---|---|---|
| `GET /api/admin/places` | `apiAdminPlaces` | the places the store serves, each with its currency, and which is its jurisdiction |
| `POST /api/admin/places` | `apiAdminPlaceAdd` | the store starts serving a place (a country or region); shoppers there are sold in its currency |
| `DELETE /api/admin/places/:code` | `apiAdminPlaceRemove` | the store stops serving a place; never its jurisdiction |
| `GET /api/admin/addresses` | `apiStoreAddresses` | the addresses this store answers at, with the DNS record that proves each |
| `POST /api/admin/addresses` | `apiStoreAddressAdd` | adds an address, with the DNS record to publish |
| `POST /api/admin/addresses/:id/verify` | `apiStoreAddressVerify` | looks the DNS record up; a proven address starts answering for this store |
| `POST /api/admin/addresses/:id/primary` | `apiStoreAddressPrimary` | makes a proven address the one links and emails use |
| `DELETE /api/admin/addresses/:id` | `apiStoreAddressRemove` | stops answering at an address |
| `GET /api/stores` | `apiStores` | ---------------- public config & providers ---------------- |
| `GET /api/platform/tenant-entities` | `apiTenantEntityList` | — |
| `POST /api/platform/tenant-entities` | `apiTenantEntityConfig` | — |
| `POST /api/platform/tenant-fields` | `apiTenantFieldConfig` | — |
| `GET /api/platform/fanout` | `apiPlatformFanout` | — |
| `GET /api/tenancy/tree` | `apiTenancyTree` | ---------------- tenancy hierarchy (org → BU → brand → store → channel) ---------------- Every node is data; the materialized path makes a subtree one LIKE away and the tree is the config cascade. Reads + writes are store-admin scoped to the session's own tenant, so an operator reorganises their own business and the platform sees the same shape via the generic cross-store reader. |
| `GET /api/tenancy/nodes` | `apiTenancyList` | — |
| `POST /api/tenancy/node` | `apiTenancyCreate` | — |
| `PUT /api/tenancy/node/:id` | `apiTenancyUpdate` | — |
| `DELETE /api/tenancy/node/:id` | `apiTenancyDelete` | — |
| `GET /api/tenancy/resolve/:id` | `apiTenancyResolve` | resolve one config key up the cascade (Store → Brand → BU → Org → Tenant, deepest wins); the console's inspector shows an operator exactly which node a value came from |
| `POST /api/tenancy/config/:id/:key` | `apiTenancyConfigSet` | — |
| `GET /api/compose/candidates` | `apiComposeCandidates` | ---------------- the composition engine (Application = Capability Composition) ---------------- The constitution's central claim made mechanical: compose() takes ANY declared capability and materializes its full application surface — data model, API, workflow, UI, dashboard, security — with no per-capability code. This surface is the platform's build tool: reads are open to a platform operator, and only a platform operator composes, because a composed capability becomes platform-wide machinery the moment it exists. |
| `GET /api/compose/ledger` | `apiComposeLedger` | — |
| `GET /api/compose/:key` | `apiComposeManifest` | — |
| `POST /api/compose/:key` | `apiCompose` | — |
| `POST /api/compose/:key/recompose` | `apiRecompose` | — |
| `GET /api/admin/departments` | `apiAdminDepartments` | — |
| `POST /api/admin/departments` | `apiAdminDeptSave` | — |
| `DELETE /api/admin/departments/:key` | `apiAdminDeptDelete` | — |
| `GET /api/branding` | `apiStoreBranding` | — |
| `PUT /api/branding` | `apiStoreBranding` | — |
| `GET /api/platform/branding` | `apiPlatformBranding` | ========== Branding System APIs ========== |
| `PUT /api/platform/branding` | `apiPlatformBranding` | ========== Branding System APIs ========== |
| `GET /api/platform/regions` | `apiRegionsGet` | — |
| `PUT /api/platform/regions` | `apiRegionsSet` | — |
| `GET /api/platform/tenants` | `apiPlatformTenants` | — |
| `GET /api/platform/tenants/:id/setup` | `apiPlatformTenantSetup` | — |
| `POST /api/platform/tenants` | `apiPlatformTenantCreate` | — |
| `GET /api/platform/setup/steps` | `apiSetupSteps` | — |
| `POST /api/platform/setup/discover` | `apiSetupDiscover` | — |
| `GET /api/platform/tenants/:id/blueprint` | `apiTenantBlueprint` | — |
| `POST /api/platform/tenants/:id/blueprint` | `apiTenantBlueprint` | — |
| `POST /api/platform/tenants/:id/requests` | `apiTenantRequests` | — |
| `PUT /api/platform/tenants/:id` | `apiPlatformTenantUpdate` | — |
| `POST /api/platform/tenants/:id/sample-content` | `apiPlatformTenantSampleContent` | loads the sample products, home banners and cards into one store, for a demonstration — and the invented ratings and reviews only when the operator ticks them (body.reviews) |
| `DELETE /api/platform/tenants/:id` | `apiPlatformTenantDelete` | — |
| `POST /api/platform/tenants/:id/impersonate` | `apiPlatformImpersonate` | — |
| `POST /api/platform/tenants/:id/subscribe` | `apiPlatformSubscribe` | — |
| `POST /api/platform/tenants/:id/invoice` | `apiPlatformInvoiceGenerate` | — |
| `GET /api/admin/setup` | `apiAdminSetup` | the store's own view of its setup checklist — the same steps the platform sees (setupStatus) |

## Process flows

Each record's life is a declared state machine (`lib/seed/states.json`): the moves it may make, and the actions that make them.

### Platform (tenant) (`tenant`)

```mermaid
stateDiagram-v2
  [*] --> active
  note right of active : free — no moves declared, any state may follow any other
```

| State | Shown as | Means |
|---|---|---|
| `active` | active | operating |
| `suspended` | suspended | blocked |

Actions: 

### Org unit (`org_unit`)

```mermaid
stateDiagram-v2
  [*] --> active
  note right of active : free — no moves declared, any state may follow any other
```

| State | Shown as | Means |
|---|---|---|
| `active` |  | operating |
| `suspended` |  | blocked |

Actions: 

## Data flow

```mermaid
flowchart LR
  U([Store administrator / Platform administrator]) --> UI[store console, platform console]
  UI --> API[49 API routes]
  API --> ENG[branding.js, compose.js, platform-discovery.js, platform-setup.js, store-domains.js, stores.js, tenancy.js, stores.js]
  ENG --> DB[(tenants, tenant_state, departments, tenant_entities, tenancy_nodes, tenancy_config, …)]
  ENG --> SM{{2 state machines}}
```

## User interface

**Store console:** 🧭 Setup Wizard · 🏢 Org Structure · 🌐 Addresses

**Platform console:** 🏬 Platforms & Kinds · 🏢 Companies · 🗂️ Workspaces · 🌍 Environments · 🏬 Tenants · 🏷️ Brands · Manufacturers · 🧬 Composition Engine · 🛡️ Provisioning

## User flows

_Not yet written — `docs/source/stores.md`, section `## Flows`._

## Manuals

### Store administrator

_Not yet written — `docs/source/stores.md`, section `## Manual: store_admin`._

### Platform administrator

_Not yet written — `docs/source/stores.md`, section `## Manual: platform_admin`._

