# Modules and capabilities

> Generated from `_registry/business-domains.json`, the code and `docs/source/modules.md` — edit those, then run `node scripts/domain-docs.js`.

## Overview

What a store has switched on: the modules the platform sells to stores, the capabilities inside them, their parameters, presets and availability rules.

**Foundation domain:** Offering · **Used by:** Store administrator, Platform administrator

## Switches and settings

Each is switched on per store under ⚙️ Capabilities; its parameters are that store's settings.

### Admin portal link (`admin_portal`)

The 'Admin Console' link shown to a store's own staff on the storefront.

## Architecture

| Module | What it is |
|---|---|
| `lib/capabilities.js` | The Capability Layer. -------------------------------------------------------------------------- "Configure types, standards, quality, features and functionalities of any platform or service" — this module is that statement made literal. |
| `lib/features.js` | shopper features: the frame every feature of a store stands in. |
| `lib/gates.js` | feature gates: an engine asks a binding point, never another engine's capability by name. Checkout does not ask "is the `wallet` module capability on?"; it asks `checkout.wallet`, and the featureGates registry row says which capability opens that point and where it comes from (`source: "module"` — an installed module's capability, through the rules engine's module.cap gate — or `"capability"` — the capability catalogue). A row may also carry the setting it reads from the providing module's config (`config`) and the message a refusal shows. Moving a feature to another module, or splitting a Pro bundle, is a row edit. An engine naming the capability it *is* (the ride engine's `ride_hailing`) is identity, not a gate, and stays as it is. |
| `lib/modules.js` | Capability Marketplace. EVERYTHING is a product: identity, gid, geo, billing, seo, recommendations, cart, listing, checkout, tax, offers, wallet, logistics, payment rails, catalog packs, themes. Modules are catalog rows with price + manifest; manifests declare capabilities/features/ gateways/catalog actions; the platform auto-applies free baselines at provisioning ("purchase"). |
| `lib/routes/modules.js` | modules domain routes (moved from lib/api.js; _registry/business-domains.json). Each handler answers one route of the modules domain. What it needs from the shared HTTP kit (lib/api.js) is passed in as `kit`. |

## Data model

### `modules`

| Column | Type |
|---|---|
| `id` | TEXT PRIMARY KEY |
| `name` | TEXT NOT NULL |
| `category` | TEXT |
| `summary` | TEXT |
| `price_type` | TEXT DEFAULT 'one_time' |
| `price` | REAL DEFAULT 0 |
| `currency` | TEXT |
| `version` | TEXT DEFAULT '1.0' |
| `vendor` | TEXT DEFAULT 'LUXORA' |
| `manifest` | TEXT DEFAULT '{}' |
| `status` | TEXT DEFAULT 'active' |
| `position` | INTEGER DEFAULT 0 |
| `uid` | TEXT |

### `tenant_modules`

| Column | Type |
|---|---|
| `tenant_id` | INTEGER NOT NULL |
| `module_id` | TEXT NOT NULL |
| `status` | TEXT DEFAULT 'installed' |
| `config` | TEXT DEFAULT '{}' |
| `installed_at` | TEXT NOT NULL DEFAULT (datetime('now')) |
| `installed_by` | TEXT DEFAULT '' |
| `uid` | TEXT |

### `capabilities`

| Column | Type |
|---|---|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `tenant_id` | INTEGER NOT NULL |
| `key` | TEXT NOT NULL |
| `category` | TEXT NOT NULL DEFAULT 'feature' |
| `name` | TEXT NOT NULL |
| `description` | TEXT DEFAULT '' |
| `version` | TEXT DEFAULT '1.0.0' |
| `schema` | TEXT DEFAULT '{}' |
| `config` | TEXT DEFAULT '{}' |
| `dependencies` | TEXT DEFAULT '[]' |
| `status` | TEXT DEFAULT 'active' |
| `enabled` | INTEGER DEFAULT 1 |
| `created_at` | TEXT NOT NULL DEFAULT (datetime('now')) |
| `updated_at` | TEXT |

### `applicability_rules`

| Column | Type |
|---|---|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `tenant_id` | INTEGER |
| `subject_type` | TEXT NOT NULL |
| `subject` | TEXT NOT NULL DEFAULT '*' |
| `effect` | TEXT NOT NULL DEFAULT 'allow' |
| `priority` | INTEGER NOT NULL DEFAULT 0 |
| `scope` | TEXT NOT NULL DEFAULT '{}' |
| `params` | TEXT NOT NULL DEFAULT '{}' |
| `note` | TEXT DEFAULT '' |
| `active` | INTEGER NOT NULL DEFAULT 1 |
| `created_by` | TEXT |
| `created_at` | TEXT NOT NULL DEFAULT (datetime('now')) |
| `updated_at` | TEXT |

### `platform_capabilities`

| Column | Type |
|---|---|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `key` | TEXT NOT NULL UNIQUE |
| `/*` | buy_box |
| `trade_assurance` |  |
| `qr_pay` | … */ label TEXT NOT NULL |
| `/*` | "Buy-box competition" */ domain TEXT NOT NULL |
| `/*` | marketplace \| fintech \| qc \| trade */ icon TEXT |
| `/*` | for the console */ description TEXT |
| `params` | TEXT NOT NULL DEFAULT '{}' |
| `/*` | the tunables |
| `each` | {type |
| `default` |  |
| `...}` | */ sections TEXT NOT NULL DEFAULT '[]' |
| `/*` | the store console leaves this atom lights */ enabled INTEGER DEFAULT 1 |
| `/*` | platform-level switch */ position INTEGER DEFAULT 0 |
| `seeded_from` | TEXT |
| `/*` | self-heal marker |
| `never` | clobbers an edit */ edited INTEGER DEFAULT 0 |
| `/*` | 1 once an operator owns this row */ depends_on TEXT NOT NULL DEFAULT '[]' |
| `/*` | JSON array of capability keys this capability depends on */ created_at TEXT NOT NULL DEFAULT (datetime('now')) |

### `capability_dependencies`

| Column | Type |
|---|---|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `capability` | TEXT NOT NULL |
| `/*` | the dependent capability */ depends_on TEXT NOT NULL |
| `/*` | the capability it depends on */ type TEXT NOT NULL DEFAULT 'hard' |
| `/*` | 'hard' (required) \| 'soft' (recommended) \| 'conflict' (mutually exclusive) */ UNIQUE(capability, depends_on) |

### `capability_values`

| Column | Type |
|---|---|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `tenant_id` | INTEGER NOT NULL |
| `capability` | TEXT NOT NULL |
| `enabled` | INTEGER DEFAULT 1 |
| `params` | TEXT NOT NULL DEFAULT '{}' |
| `/*` | overrides merged onto the defaults */ notes TEXT |

### `capability_presets`

| Column | Type |
|---|---|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `key` | TEXT NOT NULL UNIQUE |
| `label` | TEXT NOT NULL |
| `description` | TEXT |
| `capabilities` | TEXT NOT NULL DEFAULT '{}' |
| `/*` | {key: {enabled |
| `params}}` | */ universes TEXT |
| `/*` | JSON [universe key] a new store opens with; NULL = none declared */ created_at TEXT NOT NULL DEFAULT (datetime('now')) |

### `capability_preset_assignments`

| Column | Type |
|---|---|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `tenant_id` | INTEGER NOT NULL |
| `preset_key` | TEXT NOT NULL |

### `capability_version_history`

| Column | Type |
|---|---|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `tenant_id` | INTEGER NOT NULL |
| `event_type` | TEXT NOT NULL |
| `/*` | 'preset_assign' \| 'preset_unassign' \| 'capability_enable' \| 'capability_disable' \| 'capability_param' \| 'bulk_apply' \| 'rollback' */ preset_key TEXT |
| `/*` | preset involved (if applicable) */ capability_key TEXT |
| `/*` | capability involved (if applicable) */ previous_state TEXT |
| `/*` | JSON: previous composition/params */ new_state TEXT |
| `/*` | JSON: new composition/params */ actor TEXT |
| `/*` | who made the change (admin email, system, etc.) */ notes TEXT |
| `/*` | human-readable description */ created_at TEXT NOT NULL DEFAULT (datetime('now')) |

### `feature_rows`

| Column | Type |
|---|---|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `tenant_id` | INTEGER NOT NULL |
| `feature` | TEXT NOT NULL |
| `data` | TEXT NOT NULL DEFAULT '{}' |

### `feature_records`

| Column | Type |
|---|---|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `tenant_id` | INTEGER NOT NULL |
| `feature` | TEXT NOT NULL |
| `owner` | TEXT NOT NULL DEFAULT '' |
| `about` | TEXT NOT NULL DEFAULT '' |
| `state` | TEXT NOT NULL DEFAULT '' |
| `data` | TEXT NOT NULL DEFAULT '{}' |
| `created_at` | TEXT NOT NULL DEFAULT (datetime('now')) |

## API reference

Every call is JSON over HTTPS; store calls carry the store (`?store=`) and the session; mutating calls accept an `Idempotency-Key` header where noted.

| Method and path | Handler | What it does |
|---|---|---|
| `GET /api/platform/capabilities` | `apiPlatformCapabilities` | every capability atom of the platform |
| `POST /api/platform/capabilities/bulk-apply-preset` | `apiBulkApplyPreset` | applies a preset to the stores named |
| `GET /api/platform/capabilities/export` | `apiExportCapabilities` | the capability configuration of the stores named, or of every store |
| `POST /api/platform/capabilities/export` | `apiExportCapabilities` | the capability configuration of the stores named, or of every store |
| `POST /api/platform/capabilities/import` | `apiImportCapabilities` | brings exported configurations into the stores they name |
| `GET /api/platform/capabilities/presets/export` | `apiExportPresets` | every preset, as a file another platform can import |
| `POST /api/platform/capabilities/presets/import` | `apiImportPresets` | brings presets in from such a file |
| `GET /api/platform/capabilities/:key` | `apiPlatformCapability` | one capability atom: what it is, and retitling or switching it for every store |
| `POST /api/platform/capabilities/:key` | `apiPlatformCapability` | one capability atom: what it is, and retitling or switching it for every store |
| `POST /api/platform/capabilities` | `apiPlatformCapabilityDefine` | declares a capability atom of the operator's own |
| `DELETE /api/platform/capabilities/:key` | `apiPlatformCapabilityUndefine` | deletes an atom the operator declared |
| `GET /api/platform/presets` | `apiPlatformPresets` | every capability preset |
| `POST /api/platform/presets` | `apiPlatformPresetSave` | writes a preset: a named set of capabilities |
| `DELETE /api/platform/presets/:key` | `apiPlatformPresetDelete` | deletes a preset; stores keep the capabilities it gave them |
| `GET /api/features` | `apiFeaturesMine` | what the shopper has of each feature: shown on their account |
| `GET /api/features/:key` | `apiFeatureOpen` | what a feature shows anyone |
| `POST /api/features/:key/:action` | `apiFeatureAct` | something a shopper does with a feature |
| `GET /api/admin/features/:key` | `apiAdminFeature` | a feature's rows and records, with the fields the console asks for |
| `POST /api/admin/features/:key` | `apiAdminFeatureSave` | adds or changes one of a feature's rows |
| `DELETE /api/admin/features/:key/:id` | `apiAdminFeatureDelete` | removes one of a feature's rows |
| `POST /api/admin/features/:key/:action/:id` | `apiAdminFeatureAct` | something staff do with one of a feature's records |
| `GET /api/capabilities` | `apiCapabilities` | one read renders the entire console: the catalog (what is configurable), the archetypes, and the selected tenant's live composition |
| `POST /api/capabilities/platform/:key` | `apiCapPlatform` | platform-level: switch a capability off for every store, or retitle it |
| `POST /api/capabilities/enable` | `apiCapEnable` | switch a capability ON for a tenant, with optional param overrides |
| `POST /api/capabilities/disable` | `apiCapDisable` | switches a capability off for a store |
| `POST /api/capabilities/param` | `apiCapParam` | tune ONE declared parameter — coerced to its declared type, and refused if the capability or parameter is unknown to the catalog |
| `POST /api/capabilities/preset/apply` | `apiCapPresetApply` | apply a named archetype to a tenant |
| `POST /api/capabilities/preset` | `apiCapPresetSave` | author or rewrite an archetype — a platform-owned vocabulary |
| `POST /api/capabilities/preset/delete` | `apiCapPresetDelete` | deletes a preset |
| `POST /api/capabilities/catalog` | `apiCapDefine` | author a capability the seed never knew about — the open-ended catalog. This is what makes the platform any platform: surge pricing for mobility, creator payouts for video, lead scoring for a CRM, all as typed data |
| `DELETE /api/capabilities/catalog/:key` | `apiCapUndefine` | deletes a capability the operator declared |
| `GET /api/capabilities/:key/deps` | `apiCapDeps` | get dependencies for a capability |
| `POST /api/capabilities/dep/add` | `apiCapDepAdd` | says one capability needs another |
| `POST /api/capabilities/dep/remove` | `apiCapDepRemove` | says one capability no longer needs another |
| `POST /api/capabilities/preset/validate` | `apiCapPresetValidate` | validate preset dependencies |
| `POST /api/capabilities/preset/resolve` | `apiCapPresetResolve` | auto-resolve preset dependencies |
| `POST /api/capabilities/can` | `apiCapCanToggle` | check if capability can be enabled/disabled |
| `POST /api/capabilities/preview` | `apiCapPreview` | preview capability toggle |
| `GET /api/capabilities/sort` | `apiCapTopologicalSort` | topological sort of capabilities |
| `GET /api/capabilities/history` | `apiCapVersionHistory` | get version history for a tenant |
| `GET /api/capabilities/history/:id` | `apiCapVersion` | get a specific version |
| `POST /api/capabilities/rollback` | `apiCapRollback` | rollback to a previous version |
| `GET /api/platform/flags` | `apiFlags` | — |
| `PUT /api/platform/flags/:name` | `apiFlagSet` | — |
| `DELETE /api/platform/flags/:name` | `apiFlagDelete` | — |
| `GET /api/platform/modules` | `apiPlatformModules` | — |
| `POST /api/platform/modules/:id/install` | `apiModuleInstall` | — |
| `POST /api/platform/modules/:id/uninstall` | `apiModuleUninstall` | — |
| `POST /api/platform/modules/:id/configure` | `apiModuleConfigure` | — |
| `GET /api/modules` | `apiStoreModules` | — |
| `GET /api/market` | `apiMarket` | store-facing marketplace: the store itself purchases modules |
| `POST /api/modules/purchase` | `apiModulePurchase` | — |
| `POST /api/modules/release` | `apiModuleRelease` | — |

## Process flows

Each record's life is a declared state machine (`lib/seed/states.json`): the moves it may make, and the actions that make them.

### Marketplace module (`module`)

```mermaid
stateDiagram-v2
  [*] --> active
  note right of active : free — no moves declared, any state may follow any other
```

| State | Shown as | Means |
|---|---|---|
| `active` |  | listed |
| `inactive` |  |  |

Actions: 

## Data flow

```mermaid
flowchart LR
  U([Store administrator / Platform administrator]) --> UI[store console, platform console]
  UI --> API[53 API routes]
  API --> ENG[capabilities.js, features.js, gates.js, modules.js, modules.js]
  ENG --> DB[(modules, tenant_modules, capabilities, applicability_rules, platform_capabilities, capability_dependencies, …)]
  ENG --> SM{{1 state machines}}
```

## User interface

**Store console:** ⚙️ Capability Composer · 🧭 Availability Rules · 🧩 Modules · 🏷️ Sale events · 🎟️ Club pricing · 🎥 Live selling · 💳 Payment offers · 🗓️ Instalments without cost · 🛃 Duties at checkout · 📄 Customs declarations · 📦 Consolidated shipping · 🏭 Supplier direct · 🤝 Reseller margins · 🔗 Affiliate commissions · 🎯 Daily rewards · 🚀 Funding goals · 💺 Seat maps · 🧳 Travel itineraries · 🚗 Fitment · ⚕️ Schedule rules · 💊 Generic alternatives · 🔔 Refill reminders · 🍳 Kitchen hours · 📅 Batch expiry · 🥬 Freshness windows · ❄️ Cold chain · 🛋️ Large item delivery · 🎁 Dated delivery · ⚖️ Sell by weight · 🗃️ Records

**Platform console:** ⚙️ Capabilities · 🧭 Availability Rules · 🌳 Capability Tree · 🗄️ Capability Registry · 🧩 Capability Composition · 🧭 Capability Discovery · 🧩 Module Marketplace

## User flows

_Not yet written — `docs/source/modules.md`, section `## Flows`._

## Manuals

### Store administrator

_Not yet written — `docs/source/modules.md`, section `## Manual: store_admin`._

### Platform administrator

_Not yet written — `docs/source/modules.md`, section `## Manual: platform_admin`._

