# ADR-002 — Tenant Model

Status: ACCEPTED  
Date: 2026-09-04

Language: translated from Portuguese into English on 2026-12-24 (architect decision FQ-6). The decision, status, date, and history are unchanged; this is an editorial translation only.

## Context

Better Auth has Organization, Membership, and Invitation, but Proteus's data and runtime boundary is the Tenant. Collapsing the two concepts would make the core model dependent on the auth provider and would make new kinds of tenancy harder.

## Decision

Organization and Tenant are conceptually and persistently distinct entities. Better Auth owns User, Organization, Membership, and Invitation; Proteus owns Tenant.

In v0.0.1 there will be an explicit 1:1 binding. `Tenant` will have its own `id`; the binding will store `organizationId` with a UNIQUE constraint. An Organization ID will never be reused as a Tenant ID.

User will not have a fixed `tenantId`. The user participates in Organizations through Membership. The active Organization is only a candidate input for resolving the Tenant; the server revalidates the session, membership, and binding before issuing a `TenantContext`.

Every tenant-owned resource references `Tenant.id`. Tenant does not contain plan, subscription, credits, Stripe customer, or other billing concepts.

## Rationale

The distinction keeps auth replaceable at reasonable scale, makes data ownership explicit, and preserves the future possibility of another relationship between organization and tenant without migrating every business entity.

## Alternatives Considered

- `organizationId` as `tenantId`: simpler at first, but mixes two bounded contexts.
- `tenantId` directly on User: incompatible with multiple memberships.
- An N:N relationship from v0.0.1: flexible, but with no use case and unnecessary complexity.

## Consequences

### Positive

- Resources remain independent of the Better Auth model.
- Billing and tenancy do not contaminate each other.
- A future auth migration does not require re-identifying tenant-owned data.

### Negative / Trade-offs

- Provisioning must create and reconcile Organization, Tenant, and binding.
- Every resolution adds an explicit step.

## Invariants

- `Organization.id !== Tenant.id` by definition, even if their values could accidentally coincide.
- No tenant-owned resource references Organization as its owner.
- No User has a fixed tenant.
- The 1:1 binding is guaranteed in the database, not only in code.
- Tenant remains free of billing and of consuming-product concepts.

## Agent Guidance

Never rename `organizationId` to `tenantId`, copy one into the other, or remove the binding to "simplify". When creating a reusable domain resource, determine whether it is global, user-owned, or tenant-owned; in the last case, reference Tenant.

## Validation

- Schema/migration contains separate IDs, a binding FK, and UNIQUE on `organizationId` and `tenantId`.
- Tests prove multiple memberships per user and 1:1 resolution.
- Tests deny a nonexistent Organization, a missing/duplicated binding, and an invalid membership.
- A structural guard flags `organizationId` in tenant-owned models outside the binding/auth.

## References

- `boxyhq-saas-starter-kit/prisma/schema.prisma` as a Team=tenant counterpoint.
- `deesse-saas-template-multi-tenant/docs/guides/better-auth/org.md` as plugin documentation, not an implementation.
- `ARCHITECTURE_MATRIX.md`, section D.
