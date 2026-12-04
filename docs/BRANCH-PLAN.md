# Branch Implementation Plan

> **⚠️ SUPERSEDED (2026-12-02):** This phase-based branch plan has been replaced by
> [`docs/RECONCILIATION-BRANCH-PLAN.md`](./RECONCILIATION-BRANCH-PLAN.md) which maps
> the 16-domain UCOS Ω∞ architecture to individual reconciliation branches.
> The old phase-based approach (A→K) is retained here for reference only.
> **Use the reconciliation branch plan for all new work.**

**Purpose:** Each phase/task from `docs/IMPLEMENTATION-PLAN.md` is implemented on a
separate git branch. Branches are developed independently and merged to `master` in
sequence. This plan maps every phase to its branch(es), defines merge order, and
specifies what each branch must pass before merge.

**Status:** Superseded by `docs/RECONCILIATION-BRANCH-PLAN.md` (2026-12-02).

---

## Branch Naming Convention

```
impl/<phase>-<short-name>
```

Examples: `impl/a-gates`, `impl/b-pricing`, `impl/c-laws-batch1`

---

## Branch Map (25 branches for 174 tasks)

### Branch Group A — Gates & Hygiene (3 branches)

| Branch | Tasks | Files | Merge after |
|--------|-------|-------|-------------|
| `impl/a-gates` | A-01, A-02, A-03, A-04, A-05 | `test/audit-gate.js`, `.github/workflows/ci.yml`, `.gitignore`, `lib/routes/advertising.js`, `server.js` | — (first) |
| `impl/a-domain-cleanup` | A-06, A-07, A-09 | `docs/domains/currency.md`, `docs/domains/advertising.md`, `_registry/business-domains.json`, `test/domain-map.js` | `impl/a-gates` |
| `impl/a-finish` | A-08, A-10 | `lib/registry.js`, `lib/routes/currency.js`, `public/js/platform.js`, `test/audit-gate.js` | `impl/a-domain-cleanup` |

**Gate:** `npm run test` exit 0, `node test/domain-map.js` zero failures, `node test/audit-gate.js` all pass

### Branch Group B — Money & Offer Spine (4 branches)

| Branch | Tasks | Files | Merge after |
|--------|-------|-------|-------------|
| `impl/b-pricing` | B-01, B-02, B-03 | `lib/routes/pricing.js`, `public/js/admin/pricing.js`, `_registry/business-domains.json` | `impl/a-finish` |
| `impl/b-offer-extracts` | B-04, B-05, B-06 | `lib/routes/groupbuy.js`, `lib/routes/coupon.js`, `lib/routes/voucher.js` | `impl/b-pricing` |
| `impl/b-giftcard-settlement` | B-07, B-08, B-09, B-10 | `lib/giftcards.js`, `public/js/admin/returns.js`, `public/js/pages/settlement.js`, capability/machine seed files | `impl/b-offer-extracts` |
| `impl/b-baseline` | B-11 | `test/audit-gate.js` | `impl/b-giftcard-settlement` |

**Gate:** All new files pass `node --check`, domain-map shows zero doubly-owned, baseline is lower

### Branch Group C — Laws (2 branches)

| Branch | Tasks | Files | Merge after |
|--------|-------|-------|-------------|
| `impl/c-laws-batch1` | C-01, C-02, C-03, C-04, C-05, C-06, C-07, C-08, C-09, C-10 | `lib/{kernel,global,db,config,entity,brandreg,branding,cluster,compliance,compose}.js`, law-seed files | `impl/b-baseline` |
| `impl/c-laws-batch2` | C-11, C-12, C-13, C-14, C-15, C-16, C-17, C-18, C-19, C-20, C-21 | `lib/canonical.js`, `test/laws.js`, law declarations for LAW-011 to LAW-021 | `impl/c-laws-batch1` |

**Gate:** 21 laws verified, zero violations

### Branch Group D — Kernel + 12 Missing Domains (4 branches)

| Branch | Tasks | Files | Merge after |
|--------|-------|-------|-------------|
| `impl/d-kernel` | D-01, D-02, D-03, D-04 | `lib/kernel-context.js`, `lib/platform-master.js`, `lib/queue.js` | `impl/c-laws-batch2` |
| `impl/d-domains-batch1` | D-10, D-11, D-12, D-13 | `lib/reviews.js`, `lib/wishlist.js`, `lib/messaging.js`, `lib/reputation.js` | `impl/d-kernel` |
| `impl/d-domains-batch2` | D-14, D-15, D-16, D-17 | `lib/crm.js`, `lib/discounts.js`, `lib/returns.js`, `lib/collaboration.js` | `impl/d-domains-batch1` |
| `impl/d-domains-batch3` | D-0018, D-18, D-19, D-20, D-21 | `lib/loyalty.js`, `lib/reviews.js` (full), `lib/mrp.js`, `lib/mfa.js`, `lib/tell.js` | `impl/d-domains-batch2` |

**Gate:** 12 domains in 6 artifact types, coverage matrix 28/32, no unmapped files

### Branch Group E — Coverage Matrix (4 branches)

| Branch | Tasks | Files | Merge after |
|--------|-------|-------|-------------|
| `impl/e-capabilities-1` | E-01, E-02, E-03, E-04, E-05, E-06, E-07, E-08, E-09, E-10 | 10 capability files in `_registry/` | `impl/d-domains-batch3` |
| `impl/e-capabilities-2` | E-11, E-12, E-13, E-14, E-15, E-16, E-17, E-18, E-19, E-20 | 10 capability files in `_registry/` | `impl/e-capabilities-1` |
| `impl/e-capabilities-3` | E-21, E-22, E-23, E-24, E-25, E-26 | 6 capability files in `_registry/` | `impl/e-capabilities-2` |
| `impl/e-offer-types` | E-27, E-28, E-29, E-30, E-31, E-32, E-33, E-34, E-35, E-36, E-37, E-38, E-39, E-40, E-41, E-42, E-43, E-44, E-45, E-46, E-47, E-48, E-49, E-50, E-51 | Offer type registry, coverage matrix file | `impl/e-capabilities-3` |

**Gate:** Coverage matrix 32/32, all 30 capabilities + 21 offer types declared

### Branch Group F — Documentation (1 branch)

| Branch | Tasks | Files | Merge after |
|--------|-------|-------|-------------|
| `impl/f-docs` | F-01, F-02, F-03, F-04, F-05, F-06, F-07, F-08 | Domain docs for remaining 12 domains, user manual, API docs, `docs/` | `impl/e-offer-types` |

**Gate:** 70/70 domain docs present

### Branch Group G — Operational End (1 branch)

| Branch | Tasks | Files | Merge after |
|--------|-------|-------|-------------|
| `impl/g-ops` | G-01, G-02, G-03, G-04, G-05, G-06 | Console tests, Dockerfile, healthcheck, error-page, deploy docs, browser tests | `impl/f-docs` |

**Gate:** Docker build, console tests, all 4 production checks pass

### Branch Group H — Long Tail (3 branches)

| Branch | Tasks | Files | Merge after |
|--------|-------|-------|-------------|
| `impl/h-longtail-batch1` | H-01, H-02, H-03, H-04, H-05, H-06, H-07, H-08 | Sub-domain registry, `lib/subdomain.js`, `lib/recommendations.js`, `lib/search.js` | `impl/g-ops` |
| `impl/h-longtail-batch2` | H-09, H-10, H-11, H-12, H-20, H-21, H-22 | `lib/loyalty.js`, `lib/reviews.js` (full), `lib/returns.js`, `lib/collaboration.js`, `lib/mrp.js` | `impl/h-longtail-batch1` |
| `impl/h-longtail-batch3` | H-30, H-31 | `lib/mfa.js`, `lib/tell.js`, additional long-tail artifacts | `impl/h-longtail-batch2` |

**Gate:** 17 long-tail artifacts built

### Branch Group I — Content Registries (1 branch)

| Branch | Tasks | Files | Merge after |
|--------|-------|-------|-------------|
| `impl/i-content` | I-01, I-02, I-03, I-04, I-05, I-06, I-07, I-08, I-09, I-10, I-11 | 5 content registries, `lib/` files (movies, music, books, etc.), `docs/` | `impl/h-longtail-batch3` |

**Gate:** 5 content registries, 32 files, 20 docs

### Branch Group J — Wallet Slices (1 branch)

| Branch | Tasks | Files | Merge after |
|--------|-------|-------|-------------|
| `impl/j-wallet` | J-01, J-02, J-03, J-04, J-05 | `lib/wallet.js`, `lib/wallet-payments.js`, `lib/wallet-features.js`, `public/js/pages/wallet.js` | `impl/i-content` |

**Gate:** 5 wallet files, 200+ tests, 6 feature files

### Branch Group K — Roadmap (2 branches)

| Branch | Tasks | Files | Merge after |
|--------|-------|-------|-------------|
| `impl/k-roadmap-batch1` | K-01, K-02, K-03, K-04, K-05, K-06, K-07, K-08 | `_registry/roadmap.json` (P13-P17), `lib/` files | `impl/j-wallet` |
| `impl/k-roadmap-batch2` | K-09, K-10, K-11, K-12, K-13, K-14, K-15, K-16, K-17 | `_registry/roadmap.json` (P18-P32), `lib/` files | `impl/k-roadmap-batch1` |

**Gate:** 32/32 roadmap steps, full test suite passes, zero gaps

---

## Merge Order (Linear Chain)

```
impl/a-gates              ← start here (branch from master)
  → impl/a-domain-cleanup
    → impl/a-finish
      → impl/b-pricing
        → impl/b-offer-extracts
          → impl/b-giftcard-settlement
            → impl/b-baseline
              → impl/c-laws-batch1
                → impl/c-laws-batch2
                  → impl/d-kernel
                    → impl/d-domains-batch1
                      → impl/d-domains-batch2
                        → impl/d-domains-batch3
                          → impl/e-capabilities-1
                            → impl/e-capabilities-2
                              → impl/e-capabilities-3
                                → impl/e-offer-types
                                  → impl/f-docs
                                    → impl/g-ops
                                      → impl/h-longtail-batch1
                                        → impl/h-longtail-batch2
                                          → impl/h-longtail-batch3
                                            → impl/i-content
                                              → impl/j-wallet
                                                → impl/k-roadmap-batch1
                                                  → impl/k-roadmap-batch2 ← end
```

**Total: 25 branches, 174 tasks, strictly sequential**

---

## How To Work — Step By Step

### 1. Start from clean master

```bash
git checkout master
git pull origin master          # ensure latest
```

### 2. Create the branch

```bash
git checkout -b impl/a-gates master
```

### 3. Implement the tasks assigned to this branch

For each task:
- Read the task description from `docs/IMPLEMENTATION-PLAN.md`
- Make the code changes in the listed files
- Run `node --check <file>` for every new/changed file
- Run `npm run registry` if you touched `_registry/` files
- Fix any security finding in the files you touch

### 4. Run the gate for this branch

```bash
# Phase gate (what the plan says this phase must pass)
npm run test

# Also always check:
node test/domain-map.js
node test/audit-gate.js
```

**The branch does NOT merge until all gates pass.**

### 5. Commit and push

```bash
git add -A
git commit -m "impl/a-gates: A-01..A-05 — Fix gates, hygiene, CI"
git push origin impl/a-gates
```

### 6. Merge to master

```bash
git checkout master
git merge impl/a-gates --no-ff -m "Merge: impl/a-gates (A-01..A-05)"
git push origin master
```

### 7. Create the next branch from the updated master

```bash
git checkout -b impl/a-domain-cleanup master
```

Repeat steps 3–7 for each branch in order.

---

## Branch Tracker

| # | Branch | Tasks | Count | Status |
|---|--------|-------|-------|--------|
| 1 | `impl/a-gates` | A-01–A-05 | 5 | ⬜ |
| 2 | `impl/a-domain-cleanup` | A-06, A-07, A-09 | 3 | ⬜ |
| 3 | `impl/a-finish` | A-08, A-10 | 2 | ⬜ |
| 4 | `impl/b-pricing` | B-01–B-03 | 3 | ⬜ |
| 5 | `impl/b-offer-extracts` | B-04–B-06 | 3 | ⬜ |
| 6 | `impl/b-giftcard-settlement` | B-07–B-10 | 4 | ⬜ |
| 7 | `impl/b-baseline` | B-11 | 1 | ⬜ |
| 8 | `impl/c-laws-batch1` | C-01–C-10 | 10 | ⬜ |
| 9 | `impl/c-laws-batch2` | C-11–C-21 | 11 | ⬜ |
| 10 | `impl/d-kernel` | D-01–D-04 | 4 | ⬜ |
| 11 | `impl/d-domains-batch1` | D-10–D-13 | 4 | ⬜ |
| 12 | `impl/d-domains-batch2` | D-14–D-17 | 4 | ⬜ |
| 13 | `impl/d-domains-batch3` | D-0018, D-18–D-21 | 5 | ⬜ |
| 14 | `impl/e-capabilities-1` | E-01–E-10 | 10 | ⬜ |
| 15 | `impl/e-capabilities-2` | E-11–E-20 | 10 | ⬜ |
| 16 | `impl/e-capabilities-3` | E-21–E-26 | 6 | ⬜ |
| 17 | `impl/e-offer-types` | E-27–E-51 | 25 | ⬜ |
| 18 | `impl/f-docs` | F-01–F-08 | 8 | ⬜ |
| 19 | `impl/g-ops` | G-01–G-06 | 6 | ⬜ |
| 20 | `impl/h-longtail-batch1` | H-01–H-08 | 8 | ⬜ |
| 21 | `impl/h-longtail-batch2` | H-09–H-12, H-20–H-22 | 7 | ⬜ |
| 22 | `impl/h-longtail-batch3` | H-30, H-31 | 2 | ⬜ |
| 23 | `impl/i-content` | I-01–I-11 | 11 | ⬜ |
| 24 | `impl/j-wallet` | J-01–J-05 | 5 | ⬜ |
| 25 | `impl/k-roadmap-batch1` | K-01–K-08 | 8 | ⬜ |
| 26 | `impl/k-roadmap-batch2` | K-09–K-17 | 9 | ⬜ |

**Total: 26 branches, 174 tasks**

---

## Risk Notes

1. **Strictly sequential.** Each branch builds on the previous. Do NOT create all branches at once — create each one from master after the previous is merged.

2. **D-0018 is a malformed ID.** In `docs/IMPLEMENTATION-PLAN.md` it appears as `D-0018` (AMD-0018). The branch plan keeps this exact ID to match the plan.

3. **Phase E is large** (51 tasks). It's split into 4 branches (3 × capabilities, 1 × offer types) so each stays manageable (~10–25 tasks per branch).

4. **Registry rebuild required.** Any branch that changes `_registry/` files must run `npm run registry` before committing.

5. **Security findings.** Fix any existing security issue in files you touch. Never add a new one.

---

## First Step

```bash
# Ensure clean state
git checkout master

# Create first branch
git checkout -b impl/a-gates
```

Then work on A-01 through A-05, run gates, commit, merge to master, repeat for each branch in order.