# packages/tenancy — Scoped Instructions

Read the root `AGENTS.md` first. This file only adds what is specific to this boundary. Full rationale: [ADR-002](../../docs/adr/ADR-002-tenant-model.md), [ADR-003](../../docs/adr/ADR-003-tenant-enforcement.md), and [ADR-011](../../docs/adr/ADR-011-tenancy-foundation-v1.md) (Tenancy Foundation v1 — the authoritative detail).

## What's built (Tenancy Foundation v1)

- The fail-closed `TenantContext` resolver, minted from a branded `TenantScope` obtained via `@proteus/database/tenancy` — this package is the ONLY authorized minting site.
- `resolveTenantContextForActor` / `resolveTenantContextForRequest` (pure core, no `@proteus/auth` import) and the `resolveTenantContext(headers)` wrapper in `http.ts` (imports `@proteus/auth/server`). `validateTenantSelection` for the active-tenant server action. `provisionTenant` for orchestrated tenant creation via `SystemDataAccess`.
- `ACTIVE_TENANT_COOKIE_NAME` (`proteus_active_tenant`) — a **candidate** only, revalidated every request.

## Rules

- `Organization` (Better Auth) and `Tenant` (Proteus) are distinct. Never collapse them or treat `organizationId` as `tenantId`, even where their values happen to coincide.
- **Do not add `Organization` here.** `Tenant` + `TenantMembership` are self-sufficient; `Organization` is a separate, optional, PLANNED capability with its own future ADR. No `organizationId`, no binding, no Organization resolution step.
- `TenantMembership` is association only — it carries no role, permission, entitlement, or access decision. Authorization is `packages/access` (ADR-005), not this package. Do not read membership to make an allow/deny decision beyond "is an ACTIVE member".
- `TenantContext` is opaque/nominal. Only this package's resolver may mint one, and only after validating, in order: **authenticated actor → candidate tenant selection → tenant exists → tenant is `ACTIVE` → actor has an `ACTIVE` `TenantMembership` → mint.** No Organization step, no binding step.
- Any missing, ambiguous, or errored step ⇒ **deny** with a stable reason code from the closed set in `reason-codes.ts` — never a fallback or a best-effort guess, never a partial context.
- Exactly one `ACTIVE` membership auto-resolves deterministically (still fully validated); zero ⇒ `NO_TENANT_MEMBERSHIP`; two or more with no selector ⇒ `TENANT_SELECTION_REQUIRED`.
- A client-supplied tenant id / cookie value never forms a `TenantContext` by itself — steps 3–5 always re-run server-side.
- Cross-tenant / system access does not belong here — that is `SystemDataAccess`, owned by `packages/database`. This package only orchestrates tenant-only provisioning through it. `SystemDataAccess.provisionTenant` now also writes a durable `proteus.tenant.provisioned` `SystemAuditEvent` in the same transaction (ADR-013) — handled inside `packages/database`; `@proteus/tenancy` never imports `@proteus/audit`.
- **Access / RBAC bootstrap is not this package's job** (ADR-012). `@proteus/tenancy` never depends on `@proteus/access`. The composed "Tenant + owner membership + OWNER role + owner assignment" flow is one atomic `SystemDataAccess.provisionTenantWithOwnerAccess` transaction in `packages/database`, invoked from `@proteus/access/server` / the application — not from here.
- Dependencies: `@proteus/auth` (facade only, in `http.ts`), `@proteus/database` (`/tenancy` and `/system` internal subpaths), `server-only`. This package never depends on `apps/*`.
