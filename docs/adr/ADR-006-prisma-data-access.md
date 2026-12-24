# ADR-006 — Prisma Data-Access Strategy

Status: ACCEPTED  
Date: 2026-09-04

Language: translated from Portuguese into English on 2026-12-24 (architect decision FQ-6). The decision, status, date, and history are unchanged; this is an editorial translation only.

## Context

Prisma will be the ORM, but a raw client available in apps/features makes it possible to forget tenant scope. A universal repository layer would also hide Prisma without representing real invariants.

## Decision

`packages/database` will be the exclusive owner of the Prisma schema, generated client, connection, migrations, and transaction primitives. The raw client will not be exported by the common public entrypoint.

The auth adapter/migrations and authorized infrastructure will have explicit internal entrypoints. Tenant-owned domains will use small repositories per aggregate/boundary. A factory receives a `TenantContext` and returns operations already bound to the tenant; methods receive the operation's IDs/data, not a replaceable `tenantId`.

Tenant-owned transactions will be opened by the database package, which hands the callback repositories scoped to the same tenant and transaction client. Raw queries stay in named, parameterized, tested internal modules.

Cross-tenant/system access will be exposed only through `SystemDataAccess`, in a separate entrypoint, with a `SystemOperationContext` containing the actor/service identity, reason, and correlation ID. Importers will be allowlisted; every mutation must emit audit.

There will be no `GenericRepository<T>` and no repository per table. Repositories exist where they encapsulate ownership, constraints, transactions, or access policy.

## Rationale

This makes scope part of how the API is built without losing Prisma's advantages. The visible escape hatch keeps admin jobs from contaminating the common path.

## Alternatives Considered

- Export Prisma and require `where tenantId`: rejected because it depends on discipline.
- A Prisma Client extension as the only protection: insufficient for raw SQL, relations, and system paths; it may be used as additional defense.
- A complete generic repository: a costly and inexpressive abstraction.
- Immediate RLS: deferred per ADR-003.

## Consequences

### Positive

- Tenant scope is structural in the common APIs.
- System access is searchable and auditable.
- Prisma remains available where it adds value.

### Negative / Trade-offs

- Requires internal entrypoints, factories, and some intentional duplication.
- Ad hoc queries must be promoted to named operations.

## Invariants

- Apps and feature packages do not import `PrismaClient` or the generated client.
- A scoped repository does not accept a tenant override.
- Every tenant-owned entity has explicit ownership.
- `SystemDataAccess` is not importable through the default entrypoint.
- Raw SQL does not interpolate input and has a tenant-scope test.

## Agent Guidance

Do not "simplify" by exporting `prisma`. Do not create a generic repository. If an operation does not fit the boundary, create a named operation with explicit invariants. The escape hatch requires a justification; typing errors are not a justification.

## Validation

- ESLint/a dependency-cruiser equivalent blocks forbidden imports.
- Type tests verify that the factory requires a TenantContext.
- Integration tests with two tenants cover CRUD and relations.
- CI lists/allowlists uses of `SystemDataAccess` and raw SQL.
- An audit test proves administrative mutations.

## References

- `boxyhq-saas-starter-kit/models/team.ts` as an example of the risks of unscoped methods.
- `openstarterkit/prisma/schema.prisma` as a Prisma/constraints reference.
- `deesse-saas-template-multi-tenant/packages/database/src/client.ts` and `test-utils.ts` for lifecycle/tests, adapted to Prisma.
- `ARCHITECTURE_MATRIX.md`, section B.
