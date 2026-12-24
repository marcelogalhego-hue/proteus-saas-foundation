# ADR-003 — Tenant Enforcement

Status: ACCEPTED  
Date: 2026-09-04

Language: translated from Portuguese into English on 2026-12-24 (architect decision FQ-6). The decision, status, date, and history are unchanged; this is an editorial translation only.

## Context

The biggest multi-tenant risk is a valid query that forgets the scope. Route guards like BoxyHQ's help, but functions that accept only an ID/slug remain reachable and depend on human or agent memory.

## Decision

Tenant enforcement will be server-only and fail-closed. `TenantContext` will be an opaque/nominal type that only the authorized resolver can construct after validating the session, the active/candidate Organization, a current Membership, the binding, and the Tenant's state.

Tenant-owned operations will be exposed through repositories/factories created with a `TenantContext`. The repository retains the validated `tenantId`, and its operations do not let the caller replace that scope. IDs received from the client never form a context by themselves.

Fail-closed means:

1. no authenticated session: deny;
2. no candidate organization: deny or require explicit selection, with no arbitrary fallback;
3. no valid membership: deny;
4. no binding or active Tenant: deny;
5. on any resolution inconsistency/error: deny and record a safe event;
6. only after these steps issue an immutable `TenantContext` for the request/operation.

Tenant-inclusive composite constraints will be used when relationships or uniqueness are tenant-scoped. RLS will be prepared, but disabled until there is an ADR for a safe connection/transaction context.

Cross-tenant operations will use a separate API, unambiguously named `SystemDataAccess`, unavailable to ordinary feature packages. Its use requires an actor/reason/correlation context, system-operation authorization, and audit.

## Rationale

The type and the API turn tenant scope into a precondition, while constraints and tests provide additional defense. This reduces the room for error without creating a generic repository for every table.

## Alternatives Considered

- Middleware only: does not protect internal calls or new queries.
- Manual `where: { tenantId }`: correct when remembered, unsafe as a system.
- An automatic global Prisma extension: useful as reinforcement, but can fail on relations, raw queries, and administrative operations; it will not be the only defense.
- Immediate RLS: deferred because of pooling/context-leakage risks.

## Consequences

### Positive

- An operation without a valid context fails before the query.
- The administrative escape hatch is visible and auditable.
- Tests can prove isolation at each boundary.

### Negative / Trade-offs

- More types/factories and explicit context passing.
- System jobs need their own flow.
- Not all cross-table tenant integrity can be expressed by a simple FK without additional composite keys.

## Invariants

- The client/browser never creates a `TenantContext`.
- A tenant-owned repository does not accept an arbitrary per-method `tenantId`.
- Raw Prisma and raw SQL do not reach feature/app code.
- Absence, ambiguity, or error always results in deny.
- `SystemDataAccess` is never a fallback to get around typing.
- Every new tenant-owned repository has a negative cross-tenant test.

## Agent Guidance

Do not fix a type error by exposing Prisma or adding an optional tenant parameter. Do not use `SystemDataAccess` to speed up an ordinary feature. When adding raw SQL, isolate it in the database package, document its scope, and create a leakage test.

## Validation

- Boundary lint prevents imports of the raw client outside the allowlists.
- Type tests prove that tenant-owned operations do not compile without a `TenantContext`.
- Integration tests create two tenants and attempt cross-tenant read/update/delete.
- CI requires tests for revoked membership and tenant switching.
- Use of `SystemDataAccess` is searchable, allowlisted, and covered by an audit test.

## References

- `boxyhq-saas-starter-kit/models/team.ts` and its disciplinary limits.
- `openstarterkit/prisma/schema.prisma` as an example without tenant enforcement.
- `ARCHITECTURE_MATRIX.md`, sections B and D.
