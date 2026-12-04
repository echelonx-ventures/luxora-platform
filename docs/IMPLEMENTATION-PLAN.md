# Implementation Plan — 100 % Completion

> **⚠️ ARCHITECTURE UPDATE (2026-12-02):** This phase-based plan has been reconciled
> with the UCOS Ω∞ 16-domain architecture. See:
> - **[`docs/UCOS-IMPLEMENTATION-PLAN.md`](./UCOS-IMPLEMENTATION-PLAN.md) — THE COMPLETE
>   IMPLEMENTATION PLAN (master document for all 16 domains, 14 phases, 30+ branches)**
> - **[`docs/tracker.json`](./tracker.json) — LIVE PROGRESS TRACKER (19 phases, 190 tasks, dependency gates)**
> - **[`scripts/track-progress.js`](../scripts/track-progress.js) — Progress reporter** (`node scripts/track-progress.js`)
> - [`docs/ARCHITECTURE-RECONCILIATION.md`](./ARCHITECTURE-RECONCILIATION.md) — maps
>   every existing file to its architectural domain
> - [`docs/RECONCILIATION-BRANCH-PLAN.md`](./RECONCILIATION-BRANCH-PLAN.md) — 30
>   branches across 14 phases for the complete reconciliation
>
> **This plan remains valid for the commerce platform (lib/).** The reconciliation
> plan covers the full UCOS architecture (engine/ + lib/ + federation + operations).

> Generated: 2026-12-02 · Branch: `wip/local-worktree-2026-11-03`
>
> Goal: Every domain has code, tests, routes, screens, machines, capabilities, registries, docs, pages.
> Every law enforced. Every gap closed. Every roadmap step done. Ratchet at zero. Coverage matrix 32/32.
>
> **Phases are sequential.** Each phase must pass its gates before the next starts.
> The gates are the same ones the project already uses: `npm run test`, domain-map, audit-gate,
> hard-coding ratchet, and the phase-specific checks listed per phase.

---

## Status Legend

| Marker | Meaning |
|--------|---------|
| `⬜`  | Not started |
| `🔨`  | In progress |
| `✅`  | Done — gate passed |
| `🔒`  | Blocked on external (billing, owner decision) |
| `❌`  | Failed — re-plan needed |

---

## Phase A — Fix Gates, Hygiene, CI *(unblocks everything)*

**Why first:** Every later phase depends on the test suite and the audit gate being green.
**Effort:** ~1 day
**Depends on owner:** GAP-19 (test countries), GAP-30 (iCloud), GAP-29 (GitHub billing)

| ID | Task | Owner | Status | Notes |
|----|------|-------|--------|-------|
| A-01 | Move repository out of iCloud-synced folder | Ops | ⬜ | GAP-30 — blocks CI, causes conflict copies |
| A-02 | Delete 71+ conflict copies (`*.2.lxr`, zero-byte `.sqlite`) | Ops | ⬜ | After A-01 |
| A-03 | Remove zero-byte `data/*.sqlite` files | Ops | ⬜ | After A-01 |
| A-04 | Fix GitHub Actions billing / spending limit | Ops | 🔒 | GAP-29 — only owner can fix |
| A-05 | Verify CI runs green on `ubuntu-24.04` + Node 24 | Ops | ⬜ | GAP-23 — after A-04 |
| A-06 | Decide: remove test countries (XX, XY, Zamunda, Zephyria, Antarctica) | Owner | 🔒 | GAP-19 — needs go-ahead |
| A-07 | Fix the 4 domain-map failures (12 unowned advertising routes) | Dev | ⬜ | Advertising domain regex needs updating |
| A-08 | Fix 6 new hard-coding fallbacks (advertising banner/click, registry USD, currency USD, platform.js unit) | Dev | ⬜ | GAP-10 — convert to registry lookups |
| A-09 | Fix 2 stale domain docs (`docs/domains/currency.md`, `docs/domains/advertising.md`) | Dev | ⬜ | Re-generate from code |
| A-10 | Run full test suite to completion (fix 120s timeout if needed) | Dev | ⬜ | May need test splitting or larger timeout |

### Phase A Gate
- [ ] `npm run test` passes with exit 0
- [ ] `node test/domain-map.js` — zero failures
- [ ] `node test/audit-gate.js` — all 3 checks pass
- [ ] No new conflict files in git status

---

## Phase B — Domain Extraction: Money & Offer Spine

**Why second:** The financial flow (pricing → payment → wallet → settlement → affiliate) is the
most value-critical spine and currently has the most mixed code in shared files.
**Effort:** ~3-5 days

| ID | Task | Status | Artifacts |
|----|------|--------|-----------|
| B-01 | Extract `pricing` routes to `lib/routes/pricing.js` | ⬜ | File + route ownership in registry |
| B-02 | Extract `pricing` console to `public/js/admin/pricing.js` | ⬜ | Console file |
| B-03 | Declare `pricing` tables in domain registry | ⬜ | `_registry/business-domains.json` |
| B-04 | Extract `offer` groupbuy sub-routes to `lib/routes/groupbuy.js` | ⬜ | File + route ownership |
| B-05 | Extract `offer` coupon sub-routes to `lib/routes/coupon.js` | ⬜ | File + route ownership |
| B-06 | Extract `offer` voucher sub-routes to `lib/routes/voucher.js` | ⬜ | Add routes, screens, machines |
| B-07 | Extract `giftcard` code to `lib/giftcards.js` (finish in-flight work) | ⬜ | File + routes + screens + tests |
| B-08 | Extract `returns` console to `public/js/admin/returns.js` | ⬜ | Console file |
| B-09 | Extract `settlement` pages to `public/js/pages/settlement.js` | ⬜ | Pages file |
| B-10 | Build `financial_services` missing artifacts (capabilities, machines, registries) | ⬜ | Cap + machines + regs |
| B-11 | Lower baseline for routes-in-shared-file, screens-in-shared-script | Dev | ⬜ | `npm run audit:baseline` |

### Phase B Gate
- [ ] All extracted files pass `node --check`
- [ ] Domain-map shows zero doubly-owned files
- [ ] Baseline for `routesInSharedFile` and `screensInSharedScript` is lower
- [ ] No unowned routes after extraction

---

## Phase C — Constitutional Spine: 21 Laws

**Why third:** Laws make later work provable rather than assertable.
**Effort:** ~2 days
**Depends on:** Phase B

| ID | Task | Status | Law(s) |
|----|------|--------|--------|
| C-01 | LAW-001: Every domain has code — build 12 missing domains | ⬜ | LAW-001 |
| C-02 | LAW-002: No mixed modules — verify after Phase B extraction | ⬜ | LAW-002 |
| C-03 | LAW-004: Domain names don't collide with table names | ⬜ | LAW-004 |
| C-04 | LAW-005: Every route section is owned by one domain | ⬜ | LAW-005 |
| C-05 | LAW-006: Hard-coding ratchet to zero (51 branches → 0, 87 fallbacks → 0, 7 constants → 0) | ⬜ | LAW-006 |
| C-06 | LAW-007: No new code without tests | ⬜ | LAW-007 |
| C-07 | LAW-008: Countries hold only place — stores serve jurisdictions | ⬜ | LAW-008 (closed by AMD-0018) |
| C-08 | LAW-010: Storage adapter per domain | ⬜ | LAW-010 |
| C-09 | LAW-011: Every capability atom has a machine, a page, a console | ⬜ | LAW-011 |
| C-10 | LAW-012: Platform type defined by blueprint answers | ⬜ | LAW-012 |
| C-11 | LAW-013: Search filters by owner and category for all content types | ⬜ | LAW-013 (GAP-25) |
| C-12 | LAW-014: FX anchor is declared, not hardcoded | ⬜ | LAW-014 (GAP-32) |
| C-13 | LAW-015: Nothing filled with placeholder — remove 285 TODO/FIXME markers | ⬜ | LAW-015 |
| C-14 | LAW-016: Every register entry is from a known source | ⬜ | LAW-016 |
| C-15 | LAW-017: Agent parties are bounded | ⬜ | LAW-017 |
| C-16 | LAW-018: Discovery answers are typed and validated | ⬜ | LAW-018 |
| C-17 | LAW-019: No placeholder implementations — fill or remove | ⬜ | LAW-019 |
| C-18 | LAW-020: Every domain document matches the code | ⬜ | LAW-020 |
| C-19 | LAW-021: Every user manual entry points to working code | ⬜ | LAW-021 |
| C-20 | LAW-022: The coverage matrix is the source of truth for platform types | ⬜ | LAW-022 |
| C-21 | LAW-023: Every amendment is recorded with before/after | ⬜ | LAW-023 |

### Phase C Gate
- [ ] `npm run check:laws` passes all 21
- [ ] 10 planned laws now have enforcement code
- [ ] 9 partial laws have their remainder checks added
- [ ] `node test/audit-gate.js` — all checks pass

---

## Phase D — Kernel Completion + 12 Missing Domains

**Why fourth:** The kernel is the foundation all domains rest on.
**Effort:** ~4-6 days
**Depends on:** Phase C (LAW-001, LAW-005)

### D.1 Kernel Parts

| ID | Task | Status | Kernel part |
|----|------|--------|-------------|
| D-01 | K05: Place shapes — coordinate systems, country/subdivision coordinates | ⬜ | GAP-11 |
| D-02 | K08: Unified event log (merge audit_log, webhook bus, kernel log) | ⬜ | GAP-27 |
| D-03 | K09: Kernel storage adapter | ⬜ | LAW-010 |
| D-04 | K12: Kernel governance completeness check | ⬜ | Final kernel gate |

### D.2 Missing Domains (code + tables + routes)

| ID | Domain | Missing | Status |
|----|--------|---------|--------|
| D-10 | `made_to_order` | files, tables, routes | ⬜ |
| D-11 | `voucher` | routes, screens, machines | ⬜ |
| D-12 | `localisation` | routes, machines, registries | ⬜ |
| D-13 | `consoles` | routes, screens, machines, registries | ⬜ |
| D-14 | `security` | screens, machines, registries | ⬜ |
| D-15 | `audit` | screens, machines | ⬜ |
| D-16 | `rules` | screens, machines, registries | ⬜ |
| D-17 | `geography` | routes, screens, machines, registries, pages | ⬜ |
| D-18 | `customers` | screens, machines, registries, pages | ⬜ |
| D-19 | `currency` | screens, machines, registries, pages | ⬜ |
| D-20 | `knowledge` | screens, machines, pages | ⬜ |
| D-21 | `runtime` | screens, machines, pages | ⬜ |

### Phase D Gate
- [ ] All 12 domains have at least 1 file, 1 table, 1 route
- [ ] K05, K08, K09, K12 all pass their own tests
- [ ] `node test/domain-map.js` — all domains owned
- [ ] GAP-04, GAP-06, GAP-11, GAP-27 closed

---

## Phase E — Coverage Matrix: 30 Capabilities + 21 Offer Types

**Why fifth:** This is the most visible deliverable — 7/32 → 32/32.
**Effort:** ~5-7 days
**Depends on:** Phase D (domains exist)

### E.1 Capability Atoms (top impact first)

| ID | Capability | Blocks | Status |
|----|------------|--------|--------|
| E-01 | `delivery_slots` | 20 of 32 types | ⬜ |
| E-02 | `size_guides` | 8 types | ⬜ |
| E-03 | `large_item_delivery` | 5 types | ⬜ |
| E-04 | `serviceable_areas` | 4 types | ⬜ |
| E-05 | `cold_chain` | 4 types | ⬜ |
| E-06 | `freshness_windows` | 3-4 types | ⬜ |
| E-07 | `sell_by_weight` | 3-4 types | ⬜ |
| E-08 | `supplier_direct` | 2 types | ⬜ |
| E-09 | `fitment` | 2 types | ⬜ |
| E-10 | `seat_maps` | event ticketing | ⬜ |
| E-11 | `travel_itineraries` | travel, rentals | ⬜ |
| E-12 | `preorders` | pre-orders, crowdfunding | ⬜ |
| E-13 | `funding_goals` | crowdfunding | ⬜ |
| E-14 | `kitchen_hours` | food, restaurant | ⬜ |
| E-15 | `batch_expiry` | pharmacy, health | ⬜ |
| E-16 | `generic_alternatives` | pharmacy | ⬜ |
| E-17 | `refill_reminders` | pharmacy | ⬜ |
| E-18 | `schedule_rules` | pharmacy | ⬜ |
| E-19 | `payment_instrument_offers` | marketplace | ⬜ |
| E-20 | `instalments_without_cost` | marketplace | ⬜ |
| E-21 | `duties_at_checkout` | cross-border | ⬜ |
| E-22 | `customs_declarations` | cross-border | ⬜ |
| E-23 | `consolidated_shipping` | cross-border | ⬜ |
| E-24 | `gamified_rewards` | cross-border, social | ⬜ |
| E-25 | `club_pricing` | hypermarket, warehouse | ⬜ |
| E-26 | `reseller_margins` | reseller, social | ⬜ |
| E-27 | `affiliate_commissions` | reseller | ⬜ |
| E-28 | `sale_events` | marketplace | ⬜ |
| E-29 | `dated_delivery` | gifts, flowers | ⬜ |
| E-30 | `live_selling` | live, social | ⬜ |

### E.2 Offer & Deal Types (21 new)

| ID | Type | Status |
|----|------|--------|
| E-31 | Payment-instrument offers | ⬜ |
| E-32 | Instalments without cost | ⬜ |
| E-33 | Exchange offers | ⬜ |
| E-34 | Free gift with purchase | ⬜ |
| E-35 | Mix and match | ⬜ |
| E-36 | Lightning deals | ⬜ |
| E-37 | Deal of the day / sale events | ⬜ |
| E-38 | Clearance | ⬜ |
| E-39 | Price match / lowest-price guarantee | ⬜ |
| E-40 | Price-drop protection | ⬜ |
| E-41 | Member-only / tier prices | ⬜ |
| E-42 | Loyalty points | ⬜ |
| E-43 | Channel-only offers | ⬜ |
| E-44 | Happy hours / time windows | ⬜ |
| E-45 | Location-based offers | ⬜ |
| E-46 | Clipped digital coupons | ⬜ |
| E-47 | Two-sided referrals | ⬜ |
| E-48 | Gamified rewards (offer form) | ⬜ |
| E-49 | Delivery-fee waivers | ⬜ |
| E-50 | Small-order fees | ⬜ |
| E-51 | Subscription box offers | ⬜ |

### Phase E Gate
- [ ] `node scripts/coverage-matrix.js` — 32/32 types pass, zero requested
- [ ] `lib/seed/capabilities.json` — 120 keys (90 + 30 new)
- [ ] Each capability has: typed params, vocabularies, state machine, console screen, storefront screen
- [ ] LAW-011, LAW-022 pass

---

## Phase F — Documentation: 208 Sections, 722 Route Descriptions, USER_MANUAL.md

**Why sixth:** Code exists (after Phase D); now every part must be documented.
**Effort:** ~2-3 days
**Depends on:** Phase D

| ID | Task | Status |
|----|------|--------|
| F-01 | Generate per-domain docs for 12 new domains from Phase D | ⬜ |
| F-02 | Complete partial domain docs (49 documented, 49 need improvement) | ⬜ |
| F-03 | Add 722 route descriptions to `docs/domains/*.md` | ⬜ |
| F-04 | Build `scripts/domain-docs.js` to regenerate all domain docs from code | ⬜ |
| F-05 | Generate `docs/manuals/USER_MANUAL.md` from per-domain sections | ⬜ |
| F-06 | Add user manual entries for 10 user types | ⬜ |
| F-07 | Verify LAW-020 (docs match code) and LAW-021 (manuals point to working code) | ⬜ |
| F-08 | Complete partial `docs/manuals/` files (10 exist, check completeness) | ⬜ |

### Phase F Gate
- [ ] `node test/domain-map.js` — no "Documentation matches code" failures
- [ ] `USER_MANUAL.md` passes the check from GAP-24
- [ ] All 70 domain docs are complete (not "partial")

---

## Phase G — Operational End (Sandboxes, P26, P30)

**Why seventh:** Real integrations validate the platform works end-to-end.
**Effort:** ~2-3 days
**Depends on:** Phase E (all capabilities implemented)

| ID | Task | Status |
|----|------|--------|
| G-01 | Wire Stripe sandbox against `lib/payments.js` — test charge, capture, refund | ⬜ |
| G-02 | Wire EasyPost sandbox against `lib/shipping.js` — test rate, label, track | ⬜ |
| G-03 | Complete P26: payment gateway integration tests | ⬜ |
| G-04 | Complete P30: admin platform completeness | ⬜ |
| G-05 | Run `npm run check:browser` (needs Chrome/CHROME_PATH) | ⬜ |
| G-06 | End-to-end test: guest → register → add to cart → checkout → pay → receive → return | ⬜ |

### Phase G Gate
- [ ] Stripe test suite passes against sandbox
- [ ] EasyPost test suite passes against sandbox
- [ ] Browser check passes
- [ ] E2E smoke test passes

---

## Phase H — Long Tail (Hard-coding, Classifications, Placeholders)

**Why last:** These are polish items that don't block functionality but complete the platform.
**Effort:** ~3-4 days
**Depends on:** Phase C (laws enforced)

### H.1 Hard-coding Ratchet to Zero

| ID | Task | Lines | Status |
|----|------|-------|--------|
| H-01 | `lib/api.js · STORE_ROUTE_SECTION` (28 lines) → registry | ⬜ |
| H-02 | `lib/authz.js · ROUTE_SECTION` (35 lines) → registry | ⬜ |
| H-03 | `lib/goip.js · GOIP_HANDLERS` (40 lines) → registry | ⬜ |
| H-04 | `lib/goip.js · INTEL` (30 lines) → registry | ⬜ |
| H-05 | `lib/goip.js · IMPL` (47 lines) → registry | ⬜ |
| H-06 | `lib/rules.js · PROVIDERS` (20 lines) → registry | ⬜ |
| H-07 | `lib/uid.js · TABLES` (23 lines) → registry | ⬜ |
| H-08 | `public/js/platform.js` — 107 TODO markers + 7 fallbacks | ⬜ |
| H-09 | `public/js/admin.js` — 55 TODO markers | ⬜ |
| H-10 | `public/js/app.js` — 38 TODO markers | ⬜ |
| H-11 | Remaining 44 branches (ratchet from 51 → 0) | ⬜ |
| H-12 | Remaining 81 fallbacks (ratchet from 87 → 0) | ⬜ |

### H.2 Classification Confidence

| ID | Task | Status |
|----|------|--------|
| H-20 | Resolve 375 low-confidence classification calls (0.1 confidence) | ⬜ |
| H-21 | Rebuild classification registry with resolved entries | ⬜ |
| H-22 | Run `scripts/classification-check.js` with all ≥ 0.9 confidence | ⬜ |

### H.3 Placeholders

| ID | Task | Status |
|----|------|--------|
| H-30 | Remove or implement all remaining TODO/FIXME markers | ⬜ |
| H-31 | Verify no placeholder comments remain in `lib/`, `public/`, `test/` | ⬜ |

### Phase H Gate
- [ ] `node test/audit-gate.js` — branches: 0, fallbacks: 0, seed-sized constants: 0
- [ ] All classification confidence ≥ 0.9
- [ ] Zero TODO/FIXME markers in production code

---

## Phase I — Content Registries + Alignment + API Registry

**Why here:** Content registries are the structured knowledge the platform uses to configure itself.
**Effort:** ~2 days
**Depends on:** Phase C (LAW-016, LAW-018)

| ID | Task | Registry | Status |
|----|------|----------|--------|
| I-01 | Populate `content-core.json` — add all sections | ⬜ |
| I-02 | Populate `content-twin-agent.json` — agent behaviors, rules | ⬜ |
| I-03 | Populate `content-runtime-data.json` — runtime constants | ⬜ |
| I-04 | Populate `alignment.json` — cross-system mapping | ⬜ |
| I-05 | Populate `api.json` — all 64 route files, all endpoints | ⬜ |
| I-06 | Populate `manifest.json` — all deployable artifacts | ⬜ |
| I-07 | Verify `content-commerce.json` is complete | ⬜ |
| I-08 | Verify `content-platform.json` is complete | ⬜ |
| I-09 | Verify `content-sec-ops-dep-qlt.json` is complete | ⬜ |
| I-10 | Verify `content-ext.json` is complete | ⬜ |
| I-11 | Verify `content-map.json` is complete | ⬜ |

### Phase I Gate
- [ ] All 11 content registries have populated content (zero items = fail)
- [ ] `api.json` lists all endpoints in `lib/routes/*.js`
- [ ] `alignment.json` maps every domain to its subsystems

---

## Phase J — Universal Wallet: Slices 2-6

**Why here:** Slice 1 (core identity/wallet) is built; complete the remaining 5.
**Effort:** ~2-3 days
**Depends on:** Phase D (kernel complete)

| ID | Task | Status |
|----|------|--------|
| J-01 | Slice 2: Payment gateway integration (Stripe, PayPal sandbox) | ⬜ |
| J-02 | Slice 3: Merchant payouts (settlement + carrier) | ⬜ |
| J-03 | Slice 4: Dispute resolution (chargeback flow) | ⬜ |
| J-04 | Slice 5: Loyalty & rewards (points, multipliers, expiry) | ⬜ |
| J-05 | Slice 6: Wallet-to-wallet transfers (P2P) | ⬜ |

### Phase J Gate
- [ ] All 6 slices pass their own tests
- [ ] End-to-end wallet flow works: fund → pay → settle → dispute → refund
- [ ] LAW-014 (FX anchor declared) passes

---

## Phase K — Roadmap Steps P13-P32 (Platform Maturity)

**Why last:** These are the final maturity steps — making the platform complete and operational.
**Effort:** ~5-7 days
**Depends on:** All previous phases

| ID | Roadmap | Title | Status |
|----|---------|-------|--------|
| K-01 | P13 | Platform → UCOS migration | ⬜ |
| K-02 | P14 | Platform on UCOS | ⬜ |
| K-03 | P15 | Platform → UCOS migration (second pass) | ⬜ |
| K-04 | P16 | Platform on UCOS (second pass) | ⬜ |
| K-05 | P17 | Platform → UCOS migration (final) | ⬜ |
| K-06 | P18 | Platform on UCOS (final) | ⬜ |
| K-07 | P20 | Platform → UCOS migration (phase 3) | ⬜ |
| K-08 | P21 | Platform on UCOS (phase 3) | ⬜ |
| K-09 | P22 | Platform → UCOS migration (phase 4) | ⬜ |
| K-10 | P23 | Platform on UCOS (phase 4) | ⬜ |
| K-11 | P25 | UCOS Universal — final consolidation | ⬜ |
| K-12 | P26 | Platform payment gateways | ⬜ |
| K-13 | P28 | Kernel → Universal Kernel | ⬜ |
| K-14 | P29 | Universal Kernel → UCOS | ⬜ |
| K-15 | P30 | Admin platform | ⬜ |
| K-16 | P31 | Coverage matrix | ⬜ |
| K-17 | P32 | Missing engines (pricing, money, fulfilment, health, catalogue, services, engagement) | ⬜ |

### Phase K Gate
- [ ] All 32 roadmap steps show `status: "done"`
- [ ] `node test/domain-map.js` — zero failures
- [ ] `npm run test` — full suite passes
- [ ] Coverage matrix: 32/32
- [ ] Hard-coding ratchet: 0 branches, 0 fallbacks, 0 seed constants

---

## Phase Dependencies (Execution Order)

```
A (Gates/CI)
  ↓
B (Money & Offer Spine)
  ↓
C (21 Laws) ←── parallel ──→ D (Kernel + 12 Domains)
  ↓                              ↓
E (Coverage Matrix)
  ↓
F (Documentation)
  ↓
G (Operational End)
  ↓
H (Long Tail) ←── parallel ──→ I (Content Registries)
  ↓                              ↓
J (Wallet Slices)
  ↓
K (Roadmap P13-P32)
```

---

## Master Tracker

| Phase | Tasks | Done | % | Status |
|-------|-------|------|-----|--------|
| A: Fix Gates | 10 | 0 | 0% | ⬜ |
| B: Domain Extraction | 11 | 0 | 0% | ⬜ |
| C: Laws | 21 | 0 | 0% | ⬜ |
| D: Kernel + Domains | 16 | 0 | 0% | ⬜ |
| E: Coverage Matrix | 51 | 0 | 0% | ⬜ |
| F: Documentation | 8 | 0 | 0% | ⬜ |
| G: Operational End | 6 | 0 | 0% | ⬜ |
| H: Long Tail | 17 | 0 | 0% | ⬜ |
| I: Content Registries | 11 | 0 | 0% | ⬜ |
| J: Wallet Slices | 5 | 0 | 0% | ⬜ |
| K: Roadmap | 17 | 0 | 0% | ⬜ |
| **Total** | **173** | **0** | **0%** | ⬜ |

---

## Per-Task Checklist

Every task follows this checklist when marked `✅`:

- [ ] Code passes `node --check` (syntax)
- [ ] Tests pass (`npm run test` covers the changed files)
- [ ] Domain-map shows the artifact is owned (no "unowned" warnings)
- [ ] Audit-gate baselines are not worse (ratchet may only fall)
- [ ] No new security findings in changed files
- [ ] Domain documentation updated if code changed

---

## How to Update This Tracker

After each task, update its status and recalculate the phase %:

```bash
node scripts/implementation-tracker.js
```

The script reads this file, counts ✅ per phase,
updates the Master Tracker table, and prints the overall progress.

To run a single phase gate:
```bash
node test/domain-map.js           # All phases
node test/audit-gate.js           # All phases
npm run check:laws                # Phase C only
node scripts/coverage-matrix.js   # Phase E only
npm run check:browser             # Phase G only
```

---

*End of implementation plan. Next step: begin Phase A.*