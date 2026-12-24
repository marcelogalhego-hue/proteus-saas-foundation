# ADR-007 — Migration and ID Strategy

Status: ACCEPTED  
Date: 2026-09-04

Language: translated from Portuguese into English on 2026-12-24 (architect decision FQ-6). The decision, status, date, and history are unchanged; this is an editorial translation only.

## Context

Proteus may be installed and updated by third parties. IDs and migrations become distributed contracts; rewriting applied history breaks consumers, and exposed sequential IDs make enumeration easier.

## Decision

Proteus's own domain entities will use UUIDv7, generated in the application, stored in a native PostgreSQL `uuid` column, and represented as a string in TypeScript contracts. UUIDv7 offers opacity, stability, and better temporal index locality than UUIDv4. The implementation will use a small, standards-compliant library centralized in the database/config boundary; there will be no divergent local generators.

Tables controlled by Better Auth will keep the ID format officially supported by the adapter. References to those IDs will be explicitly typed and stored in a compatible type; they will not be converted into Tenant IDs. All public IDs will be treated as non-authorizing: knowing an ID never grants access.

Tenant-owned entities will have a real `tenantId` FK. Per-tenant business uniqueness will be `UNIQUE(tenantId, ...)`; relationships between tenant-owned resources will use constraints able to prevent cross-tenant association where applicable, including auxiliary composite keys/uniques.

Prisma migrations will be versioned in the repository. After merge/publication they are append-only: fixes come in a new migration. Production changes follow expand → migrate/backfill → contract; deploys do not depend on retroactive edits. Indexes reflect real queries; potentially blocking operations will have a deploy-safe plan before consumable releases.

## Rationale

UUIDv7 balances a distributable opaque identifier with index behavior. Keeping auth-owned IDs separate avoids depending on behavior Better Auth does not guarantee. An append-only history is mandatory for reliable upgrades.

## Alternatives Considered

- Auto-increment integer: efficient, but enumerable and unsuitable as a distributed public ID.
- UUIDv4: secure/opaque, but worse locality; technically acceptable, not chosen.
- CUID2/ULID in `text`: portable, but lose the native `uuid` type; ULID exposes a timestamp and ordering.
- UUID generated only by the database: consistent, but makes it harder to create the identity before persistence/outbox; UUIDv7 will be app-generated.
- Editing old migrations: rejected once anything has been shared.

## Consequences

### Positive

- Opaque IDs, generable before the transaction, and index-friendly.
- Migrations that consumers can upgrade with a reliable history.
- Constraints reinforce isolation beyond code.

### Negative / Trade-offs

- Better Auth and the domain may use different ID representations.
- UUIDv7 requires a compatible library/runtime and central validation.
- Expand/contract makes some changes slower and requires intermediate releases.

## Invariants

- One single UUIDv7 generator for Proteus-owned entities.
- No internal sequential ID is exposed as a public identifier.
- Every tenant-owned entity has a Tenant FK.
- Tenant-local uniqueness includes `tenantId`.
- A shared/merged migration is never silently rewritten or removed.
- An FK/index is omitted only with a documented decision.

## Agent Guidance

Do not use `autoincrement()` for public IDs, ad hoc `cuid()`, or v4 `uuid()` in new Proteus-owned models. Do not change a historical migration to make a test pass; create a corrective migration. Before a destructive change, propose expand/contract and a verifiable backfill.

## Validation

- Schema lint tests ID types, FKs, and tenant-inclusive uniques.
- Tests validate the UUIDv7 version/format and concurrent generation.
- CI computes/checks the integrity of published migrations and forbids retroactive modification.
- Migration tests start from the previous release and reach HEAD with sample data.
- A review gate requires a plan for drop/rename/not-null/backfill/blocking index.

## References

- `openstarterkit/prisma/schema.prisma` and versioned migrations.
- `boxyhq-saas-starter-kit/prisma/schema.prisma` for compound uniques/FKs.
- `trigger-dev/internal-packages/database/CLAUDE.md` for deploy-safe migrations.
- `openmeter/.github/workflows/pr-checks.yaml` for the append-only checksum.
