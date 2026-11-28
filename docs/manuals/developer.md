# Manual — Developer

Everything a developer does on the platform, domain by domain. Generated from each domain's documentation.

## Identity

Who someone is: accounts, sign-in by every method (password, one-time code, magic link, passkey, single sign-on), sessions, provisioning from directories, and platform administrators' own accounts.

_Not yet written._

More: [Identity](../domains/identity.md)

## Payment gateways

Taking money: the gateways a store accepts and their methods, payment attempts and captures, gateway callbacks, payment links, QR and instant-bank collection, mandates, escrow and split payments.

- **Gateways**: `GET /api/admin/gateways` lists them with masked credentials. `PUT /api/admin/gateways`
  takes `{ gateways: [{ id, enabled, primary, mode, config }] }`. The list replaces the store's
  whole list: send every gateway, or the ones left out are deleted with their credentials. A masked or
  empty value keeps the stored one. An `id` the platform does not declare is refused (400).
- **Payments**: `GET /api/admin/payments` returns `{ payments, owed }`.
  - `POST /api/admin/payments/:id/refund` takes `{ amount?, reason?, manual? }`; leave out `amount`
    for all that is left.
  - `POST /api/admin/payments/:id/reconcile` asks the gateway (live payments only; 409 otherwise, 502
    when the gateway cannot be reached).
  - `POST /api/admin/payments/:id/received` records an offline payment (409 for a gateway payment).
- **Webhooks**: providers post to `POST /api/webhooks/inbound/:provider?store=…`, checked against the
  webhook secret in the gateway's credentials where the provider signs its events.
- **Rails** under `/api/fintech/…` answer 404 where the store has not switched the capability on.
  Errors come back as `{ error }` with status 400.

More: [Payment gateways](../domains/payments.md)

## Security

Protecting the platform: encryption and key rotation, the security policy and scorecard, idempotency and request protection.

_Not yet written._

More: [Security](../domains/security.md)

## Integrations and webhooks

Connecting outside systems: connectors and providers registered as data, custom providers, outgoing webhooks and their deliveries, incoming events.

_Not yet written._

More: [Integrations and webhooks](../domains/integration.md)

## Kernel and registries

The foundation every domain is built on: kinds, entities, identifiers, hierarchies, versions in time, settings resolved by context, the event log, and the registries and entity definitions the console edits.

_Not yet written._

More: [Kernel and registries](../domains/kernel.md)

## Platform knowledge

The platform describing itself: the constitution, its foundations, universes, catalogue, coverage, traceability and documents.

_Not yet written._

More: [Platform knowledge](../domains/knowledge.md)

## Runtime and operations

Running the platform: environments, configuration, the database and its migrations, queues, monitoring, metrics, logs, backup and restore; and running it on more than one server — the servers alive and their versions, jobs on a clock run on one of them per period, locks across servers, caches kept in step, the keyring every server shares, and sign-in failures counted for all.

_Not yet written._

More: [Runtime and operations](../domains/runtime.md)

