# ADR-004 — Better Auth Boundary

Status: ACCEPTED  
Date: 2026-09-04

Language: translated from Portuguese into English on 2026-12-24 (architect decision FQ-6). The decision, status, date, and history are unchanged; this is an editorial translation only.

## Context

Better Auth was chosen for identity/authentication and has Organization features. Spreading its types and APIs around would make sessions, tenancy, and authorization dependent on provider details.

## Decision

`packages/auth` will own the Better Auth configuration, Prisma adapter, handlers, and server/client calls. It will expose neutral Proteus contracts whenever the caller does not need a provider-specific concept: `AuthenticatedActor`, `AuthSession`, `OrganizationIdentity`, `MembershipIdentity`, and login/logout/session/org/membership/invitation operations.

Better Auth will be responsible for identity, authentication, sessions, OAuth, organization lifecycle, memberships, invitations, and, in the future, 2FA/passkeys. It will not be responsible for Tenant, permissions, policies, or entitlements.

Only `packages/auth` and the authorized integration in `packages/database` may import Better Auth directly. Route handlers adapt requests to the facade; apps do not query auth tables to decide authorization. A future provider change does not need to be plug-and-play, but it must stay concentrated in the boundary.

## Rationale

Deesse and OpenStarterKit confirm that a small facade avoids repeated queries and leaking details. The separation preserves the rule "Better Auth authenticates; Proteus authorizes".

## Alternatives Considered

- Direct use throughout the application: less initial code, high coupling.
- A universal interface to swap auth effortlessly: premature abstraction, unable to hide provider-specific features.
- Using the Organization plugin's RBAC as the complete authorization: mixes auth and domain.

## Consequences

### Positive

- Better Auth evolution/configuration stays localized.
- Access receives a neutral, testable identity.
- Organizations are not confused with Tenant.

### Negative / Trade-offs

- Not every advanced API will fit generic contracts; specific adapters may be needed inside the package.
- Types will be mapped between the provider and Proteus.

## Invariants

- Better Auth authenticates; Proteus Access authorizes.
- A session/cookie never carries definitive permission/entitlement authority.
- Better Auth types do not freely cross packages.
- Membership is revalidated when resolving the TenantContext.
- Auth events that require durability do not depend only on fire-and-forget.

## Agent Guidance

Do not import `better-auth` outside the allowlists. Do not use `session.user.role` to authorize a tenant-owned resource. Do not add commercial fields to User/Organization just because the plugin allows metadata.

## Validation

- A dependency rule allows Better Auth imports only in the boundary.
- Contract tests cover the facade and the Prisma adapter.
- Tests cover revocation, a missing session, a revoked membership, and an invalid active Organization.
- CI looks for forbidden imports and authorization decisions based directly on the session.

## References

- `deesse-saas-template-multi-tenant/packages/auth/src/auth.ts`.
- `deesse-saas-template-multi-tenant/packages/api/src/index.ts`.
- `openstarterkit/src/auth.ts` and `src/lib/auth/index.ts`.
- `ARCHITECTURE_MATRIX.md`, section C.
