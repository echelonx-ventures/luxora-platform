# Production readiness plan

Reviewed 2026-12-24, on the working tree at `f29f0a6f` plus its uncommitted changes.

> This repository is public. This file lists unfixed weaknesses, so make the repository private (step 0.1) before committing it.

## Verdict: not ready to launch

**Update, 2026-12-24:** B1 to B4 are fixed and tested in a real container. B5 is fixed in the file, but CI has not run on GitHub yet. Steps 0.3, 0.4, 1.1 and 1.3 are done, and 1.2 and 1.4 mostly. None of it is committed.

The application itself is in good shape. What surrounds it was not: the container image did not build or start, CI had never run, and a Postgres install still cannot be upgraded to a new release. Most of the "done" work in Phase 0 (scaling, canary, failover, drills) has never run.

The shortest safe route to real customers is **one server, using the existing Docker Compose setup with SQLite**. Everything needed for that is in stages 0 to 3. Postgres, several servers and automated failover come after launch, in stage 4.

## What already works

| Area | Evidence |
|---|---|
| Refuses to start in production with default passwords | Started it without passwords: exits with an explanation |
| Browser security headers, CSRF, rate limits, 1 MB body limit | Seen in responses and in `server.js` |
| Metrics need a token; error text is not sent to clients | `/metrics` answers 401; `lib/api.js` |
| Payments | Signed webhooks, amount check, each status change applied once, periodic lookup when a webhook is lost (`lib/api.js`, `lib/spec.js`). Read, not tested against a live gateway |
| Secrets at rest | AES-256-GCM with key rotation (`lib/security.js`) |
| First migration from SQLite to Postgres | Ran on a real Postgres 16: 376 tables, 157,765 statements, no failures |
| Go-live checklist | `npm run preflight` reports what is still missing |

## Blockers

"Seen" means I reproduced it. "Read" means it follows from the code but was not run.

| # | Problem | Evidence | Needed for |
|---|---|---|---|
| B1 | ✅ Fixed. **The image does not build.** The build runs `npm test`, but `.dockerignore` leaves out `test/`. It also copies `.github/`, which is left out too. | Read (Docker was not running) | Launch |
| B2 | ✅ Fixed. **The image would crash at start.** `_registry/` is never copied in. | Seen: with the image's file layout, start fails on `_registry/domains.json`; adding the folder fixes it | Launch |
| B3 | ✅ Fixed. **The health check can never pass.** It asks for `/health`; the app has `/healthz` and `/readyz`. In Compose the proxy waits for a healthy app, so the site would never open. | Seen: `/health` answers 404 | Launch |
| B4 | ✅ Fixed. **The data folder is probably not writable in the container.** The app runs as a normal user, but the image never creates `/app/data`. | Read | Launch |
| B5 | 🟡 Fixed in the file, not yet run on GitHub. **CI has never run a job.** `ci.yml` is invalid: `ports` must be a list. | Seen: recent runs all fail after 0 s | Launch |
| B6 | **Nothing protects `main`.** There is no branch protection, and the repository is public with secret scanning off. | Seen on GitHub | Launch |
| B7 | **Postgres installs cannot be upgraded.** Schema changes are applied only on SQLite. | Seen: a database missing a column and a table started, reported ready, and stayed incomplete | Postgres |
| B8 | **The second staging deploy would fail.** It re-runs the first-time migration, which refuses a database that already has tables. | Seen | Postgres |
| B9 | **The recovery scripts cannot start.** `pitr-restore`, `verify-backup`, `auto-failover` and `chaos-drill` need the package `pg`, which is not installed. | Seen | Postgres |
| B10 | **The master key backup does not work.** `keyring-backup.js` expects a different file format, and its key-splitting code is a placeholder. | Seen: `split` fails on a real keyring | Launch: use the simple method in 2.3 |

## Other findings

- **Canary and rollback cannot work as written.** They set `JWT_SECRET` and `ENCRYPTION_KEY`, which the app never reads, and omit the passwords, pepper and master key it needs. `canary-validate.js` ignores `--name=value` options, so its limits are never applied. The post-deploy smoke test ignores `--url` and tests a local copy instead.
- **The alerts would never fire.** They watch metrics such as `http_request_duration_seconds`; the app publishes `luxora_*` names. Auto-rollback depends on the same missing metrics.
- ✅ Fixed. **Session IDs were sent to the tracing system** (`server.js`), and so were query strings. Tracing is now off unless `OTEL_EXPORTER_OTLP_ENDPOINT` is set.
- ✅ Removed. **`lib/horizontal.js` (1,296 lines) and `lib/tracing.js` were used by nothing**, and `tracing.js` could not load.
- **Postgres backups cannot run in the container**: `pg_dump` is not in the image.
- **The Oracle Cloud script** starts the app on Postgres without migrating it, which the app refuses. It also prints every secret to the screen. Its domain, `luxora.echelonxventures.org`, points to a server that did not answer.
- **Dependencies:** there were 18 known issues, 2 of them high. After updating the tracing packages, 4 moderate ones remain.
- **A new installation answers only at `luxora.localhost`.** The proxy gets certificates only for addresses the platform knows, so the real address must be set before the console can be reached over HTTPS from outside. Settle how in step 2.1.
- **The staging and canary deploys no longer start by themselves.** They would have started, and failed, after the first green CI run. They can still be started by hand.
- **There are four competing ways to deploy** (Compose, systemd, Oracle script, AWS). None has been proven.

## Tests and speed

I ran all 267 commands of `npm test` in separate copies. After rerunning the ones my copies had broken, **three tests failed**. All three now pass:

- `gtable-tmp.js`: passes on the committed code and fails with the uncommitted changes. The new import window (`public/js/platform/studio.js`) works in different steps and renamed its buttons, and the test was not updated. The feature is probably fine, but nothing else confirmed that here.
- `laws.js` and `audit-gate.js`: `lib/horizontal.js`, `lib/tracing.js` and `scripts/chaos-drill.js` break the project's own rules. These fail on the committed code too.

Speed on this Mac, one server process, 20 connections, about 3,000 products:

| Request | SQLite | Postgres (same machine) |
|---|---|---|
| Product list | 284 per second, slowest 1% over 148 ms | 66 per second, slowest 1% over 1,942 ms |
| Session | 322 per second, slowest 1% over 119 ms | 90 per second, slowest 1% over 326 ms |

These are short local runs, useful for comparison only. A likely reason Postgres is slower: each server process sends one query at a time and waits for the answer (`lib/pgbridge.js`). The 10,000 requests per second in `LAUNCH_CHECKLIST.md` is far out of reach with this design.

## The plan

Each stage ends with a check. Do not start the next until it passes.

### Stage 0: make the ground safe

| Step | Work | Size |
|---|---|---|
| 0.1 | Make the repository private, or decide it is meant to be public and add a licence. Turn on secret scanning. | Small |
| 0.2 | Commit the pending work (43 changed files plus new ones) on a branch, in reviewable parts. | Medium |
| 0.3 | ✅ Fix `ci.yml`: the ports list, the test time limit (10 minutes is too short; use `scripts/test-shard.js`), and pin the third-party actions. | Small |
| 0.4 | ✅ Delete `lib/horizontal.js` and `lib/tracing.js`, and get the three failing tests passing. | Small |
| 0.5 | Protect `main`: require CI to pass. Run the 38 `ucos-*` checks only when `related/` changes. | Small |

**Done when:** a pull request runs the full suite and cannot merge while it is red.

### Stage 1: a container that runs

| Step | Work | Size |
|---|---|---|
| 1.1 | ✅ Fix the Dockerfile: run tests in CI rather than in the build, copy `_registry/` and `docs/api/`, create a writable `/app/data`, check `/readyz`. | Small |
| 1.2 | 🟡 Written and passes on this Mac (`scripts/image-check.sh`); not yet run on GitHub. Have CI build the image, start the Compose setup, and wait for `/readyz` through the proxy. | Medium |
| 1.3 | ✅ Stop sending session IDs to tracing, and leave tracing off unless an address is configured. | Small |
| 1.4 | 🟡 High ones fixed, 4 moderate left. Update or remove the packages with known issues. | Medium |

**Done when:** `docker compose up` on a clean machine serves the site over HTTPS, and data survives a restart.

### Stage 2: a real staging server

| Step | Work | Size |
|---|---|---|
| 2.1 | Choose one host and one deploy method. Remove the others. | Small |
| 2.2 | Deploy by image version. Rolling back means starting the previous version, after a backup taken before each deploy. | Medium |
| 2.3 | Back up hourly to storage off the machine. Keep the master key and pepper in a password manager, separate from the backups. | Small |
| 2.4 | Restore a backup onto an empty machine and time it. | Medium |
| 2.5 | Point an outside uptime monitor at `/readyz`. Send alerts to a phone, not only email. Rewrite the alert rules for the metrics that exist. | Medium |

**Done when:** a deploy, a rollback and a full restore have each been done on staging, with times written down.

### Stage 3: ready for customers

| Step | Work | Size |
|---|---|---|
| 3.1 | Connect a live payment gateway and an email sender. Make one real purchase and refund. | Medium |
| 3.2 | Test the buying journey on a phone and a desktop: sign up, buy, pay, track, return, reset password. | Medium |
| 3.3 | Load test staging at the expected traffic, with real catalogue sizes. | Medium |
| 3.4 | Get an independent security test, focused on one store reaching another store's data. | Large |
| 3.5 | Have the legal pages, tax invoices and data-deletion process reviewed. | Medium |
| 3.6 | Reach "Ready" in `npm run preflight`, then launch with one or two friendly stores. | Small |

**Done when:** preflight says "Ready" and the first stores have run for two weeks without a serious incident.

### Stage 4: grow, only when traffic needs it

1. Build versioned schema upgrades that run on both databases (fixes B7 and B8). **Do not put customer data on Postgres before this exists.**
2. Move to managed Postgres, whose provider handles point-in-time recovery and failover. That replaces most of the custom recovery scripts (B9).
3. Run two servers using `lib/cluster.js`, which already coordinates through the database.
4. Add gradual rollouts once there are at least two servers.

## Leave out of the launch

GraphQL, the GOIP, Wallet and Kernel consoles, wallet sharding, 10,000 requests per second, SOC 2, HIPAA, ISO 27001, and the Phase 2 and 3 domains. `LAUNCH_CHECKLIST.md` ties launch to some of these, but no first customer needs them. If payments use the gateway's own hosted page, PCI work stays small.

## Decisions needed

1. **Launch on one server with SQLite?** Recommended. The cost is a short outage if the server fails, and up to an hour of lost data with hourly backups.
2. **Which host?** The Oracle Cloud server is already set up in DNS; the AWS pipeline has no account behind it.
3. **Should the repository be public?**

## Not checked

- The CI workflow on GitHub itself: each of its commands was run on this Mac instead.
- Live payment gateways, email and SMS providers.
- The site in a real browser, and accessibility.
- Whether every route keeps stores apart; step 3.4 covers this.
- Projects under `related/`. Six of their checks are failing on `main`.
