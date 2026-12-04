# Advertising

> Generated from `_registry/business-domains.json`, the code and `docs/source/advertising.md` — edit those, then run `node scripts/domain-docs.js`.

## Overview

Paid placement: sellers' sponsored products and creatives competing in an auction for slots, and what each impression and click costs.

**Foundation domain:** Commerce · **Used by:** Seller, Store administrator

## Switches and settings

Each is switched on per store under ⚙️ Capabilities; its parameters are that store's settings.

### Sponsored products (`sponsored_ads`)

Sellers' ads compete in a second-price auction for slots in search results and other surfaces, targeted by keyword and paid per click, thousand impressions or sale. Budgets and schedules are enforced.

| Setting | Meaning | Default |
|---|---|---|
| `slots` | Sponsored slots per surface | `3` |
| `reserve_price` | Lowest bid that may serve (per charged unit) | `0` |
| `pctr_baseline` | Predicted click rate of a new ad | `0.05` |
| `pctr_spend_lift` | Most an ad's past spend can add to its predicted click rate | `0.05` |
| `spend_divisor` | Past spend is divided by this and added to the predicted click rate (up to the lift) | `10000` |
| `runner_up_factor` | Share of its own score the last ad pays when no one bids below it | `0.5` |
| `enforce_budget` | An ad stops serving once it has spent its budget | `true` |
| `enforce_schedule` | An ad serves only between its start and end | `true` |
| `record_impressions` | Serving an ad records an impression (charged under per-thousand bidding) | `true` |
| `impression_event` | Ad event recorded when an ad is served (an adEventKinds row) | `"impression"` |
| `label` | Label shown on an ad | `"Sponsored"` |

## Architecture

| Module | What it is |
|---|---|
| `lib/advertising.js` | Advertising Engine Ads, campaigns, placements, impressions, clicks, conversions, and reporting. Built on the same multi-tenant model as affiliate.js; every row is scoped by store_id. |
| `lib/routes/advertising.js` | advertising domain routes. Each handler answers one route of the advertising domain. What it needs from the shared HTTP kit (lib/api.js) is passed in as `kit`. |

**Registry lists** (editable in Data Studio): `mktAdKinds`, `mktCreativeStatuses`

## Data model

### `ad_events`

| Column | Type |
|---|---|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `tenant_id` | INTEGER NOT NULL |
| `ad_id` | INTEGER NOT NULL |
| `kind` | TEXT NOT NULL DEFAULT 'impression' |
| `ref` | TEXT |
| `cost` | REAL DEFAULT 0 |
| `at` | TEXT NOT NULL DEFAULT (datetime('now')) |

### `sponsored_creatives`

| Column | Type |
|---|---|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `tenant_id` | INTEGER NOT NULL |
| `ad_id` | INTEGER |
| `seller_id` | INTEGER |
| `kind` | TEXT NOT NULL DEFAULT 'sponsored_product' |
| `headline` | TEXT |
| `creative` | TEXT |
| `landing` | TEXT |
| `bid_model` | TEXT |
| `bid_amount` | REAL |
| `budget` | REAL |
| `spent` | REAL DEFAULT 0 |
| `status` | TEXT NOT NULL DEFAULT 'draft' |
| `start_at` | TEXT |
| `end_at` | TEXT |
| `created_at` | TEXT NOT NULL DEFAULT (datetime('now')) |

## API reference

Every call is JSON over HTTPS; store calls carry the store (`?store=`) and the session; mutating calls accept an `Idempotency-Key` header where noted.

| Method and path | Handler | What it does |
|---|---|---|
| `GET /api/marketplace/sponsored` | `apiSponsored` | sponsored results: the auction's winners for a surface (and a search), as product cards |
| `GET /api/marketplace/ads` | `apiMktAds` | the full ad book (bids, budgets, spend) is staff data; shoppers see ads through ranking |
| `POST /api/marketplace/ads/:id/event` | `apiMktEvent` | — |
| `GET /api/advertising/config` | `apiAdvertisingConfig` | ── Config ───────────────────────────────────────────── |
| `PUT /api/advertising/config` | `apiAdvertisingConfigUpdate` | changes the store's advertising settings (admins) |
| `GET /api/advertising/campaigns` | `apiAdvertisingCampaigns` | ── Campaigns ────────────────────────────────────────── |
| `POST /api/advertising/campaigns` | `apiAdvertisingCampaignCreate` | starts an ad campaign (admins) |
| `GET /api/advertising/campaigns/:id` | `apiAdvertisingCampaignGet` | one ad campaign (admins) |
| `PUT /api/advertising/campaigns/:id` | `apiAdvertisingCampaignUpdate` | changes an ad campaign's budget, bid, dates or creative (admins) |
| `POST /api/advertising/campaigns/:id/disable` | `apiAdvertisingCampaignsDisable` | stops an ad campaign from serving (admins) |
| `GET /api/advertising/placements` | `apiAdvertisingPlacements` | ── Placements ───────────────────────────────────────── |
| `POST /api/advertising/placements` | `apiAdvertisingPlacementCreate` | adds a place on the storefront where ads may show (admins) |
| `POST /api/advertising/track/impression` | `apiAdvertisingTrackImpression` | ── Tracking (public pixels — scoped by resolved store) ── |
| `POST /api/advertising/track/click` | `apiAdvertisingTrackClick` | records a shopper clicking an ad |
| `GET /api/advertising/reports` | `apiAdvertisingReport` | ── Reports ──────────────────────────────────────────── |
| `POST /api/advertising/conversions` | `apiAdvertisingConversionRecord` | ── Conversions ──────────────────────────────────────── |

## Process flows

Each record's life is a declared state machine (`lib/seed/states.json`): the moves it may make, and the actions that make them.

### Sponsored ad (`ad`)

```mermaid
stateDiagram-v2
  [*] --> active
  completed --> [*]
  note right of active : free — no moves declared, any state may follow any other
```

| State | Shown as | Means |
|---|---|---|
| `active` |  | serving |
| `draft` |  |  |
| `in_review` |  |  |
| `approved` |  |  |
| `rejected` |  |  |
| `live` |  | serving |
| `paused` |  |  |
| `completed` |  | terminal |

Actions: 

## Data flow

```mermaid
flowchart LR
  U([Seller / Store administrator]) --> UI[API]
  UI --> API[16 API routes]
  API --> ENG[advertising.js, advertising.js]
  ENG --> DB[(ad_events, sponsored_creatives)]
  ENG --> SM{{1 state machines}}
```

## User interface

## User flows

_Not yet written — `docs/source/advertising.md`, section `## Flows`._

## Manuals

### Seller

_Not yet written — `docs/source/advertising.md`, section `## Manual: seller`._

### Store administrator

_Not yet written — `docs/source/advertising.md`, section `## Manual: store_admin`._

