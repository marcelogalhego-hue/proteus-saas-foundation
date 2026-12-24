# ADR-005 — Proteus Access V1

Status: ACCEPTED  
Date: 2026-09-04

Language: translated from Portuguese into English on 2026-12-24 (architect decision FQ-6). The decision, status, date, and history are unchanged; this is an editorial translation only.

## Context

Proteus needs reusable authorization without tying the core to the auth provider's RBAC or anticipating a complex policy engine. Permission, policy, and entitlement answer different questions.

## Decision

`packages/access` will be its own boundary. Its conceptual operation receives `actor`, `tenant`, `action`, `resource`, and `context`, and returns an explicit decision `{ allowed, reasonCode }`. Deny is the default; absence of information never produces an allow.

V1 pipeline:

1. authenticated actor;
2. valid TenantContext;
3. valid membership;
4. applicable system/organization role;
5. permission for the action/resource;
6. instance/context policy;
7. entitlement, only once the commercial capability exists;
8. allow/deny with a stable reason code.

A permission describes a capability granted by a role. A policy evaluates conditions/relationships of the instance. An entitlement describes commercial availability/limits. The three will not be stored or evaluated as a single concept.

In v0.0.1, contracts, minimal reason codes, and at least one real server-side decision for the dashboard/a tenant-owned resource will be implemented. There will be no DSL, no custom-role builder, and no generic ABAC engine.

## Rationale

BoxyHQ's simple matrix is understandable, while Unkey's explainable evaluation demonstrates the value of reason codes. Separating the concepts prevents billing or Better Auth from becoming the authorizer.

## Alternatives Considered

- A direct role check in handlers: spreads enforcement and does not cover resource policy.
- Better Auth's RBAC: coupled to the provider and insufficient for entitlements.
- A policy engine/DSL from the start: cost and risk without real requirements.

## Consequences

### Positive

- A uniform, testable, explainable contract.
- Future evolution toward policies/entitlements without rewriting handlers.
- Default deny reduces accidental permissions.

### Negative / Trade-offs

- The pipeline adds types and explicit decisions.
- Reason codes become a contract that needs governance.

## Invariants

- Every tenant-owned decision receives a valid TenantContext.
- Hiding in the UI does not replace server-side enforcement.
- No role grants access implicitly outside the matrix/policy.
- An entitlement never grants a missing permission.
- An evaluation failure results in deny.
- A reason code does not expose sensitive information to the client; full detail stays in a secure log/audit.

## Agent Guidance

Do not add `if (role === ...)` in a route/action to bypass Access. Do not mix plan/credit into Permission. When creating an action/resource/reason code, update the types, the matrix, and the positive and negative tests.

## Validation

- Unit tests cover every row of the permission matrix and default deny.
- Integration tests cover an unauthenticated actor, an invalid membership, and a resource from another tenant.
- Boundary lint forbids feature code from importing role/membership internals.
- CI requires at least one enforcement test per new protected action.

## References

- `boxyhq-saas-starter-kit/lib/permissions.ts`, `models/user.ts`, and `lib/rbac.ts`.
- `unkey/web/internal/rbac/src/permissions.ts` and `rbac.ts` (MIT package; conceptual influence).
- `ARCHITECTURE_MATRIX.md`, section E.
