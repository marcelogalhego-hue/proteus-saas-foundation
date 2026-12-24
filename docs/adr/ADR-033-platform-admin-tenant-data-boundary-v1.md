# ADR-033 — Platform Admin Tenant-Data Boundary v1

Status: ACCEPTED (architect decision FQ-1, 2026-12-24)
Implementation: PENDING. The code at `1139f77` still contains the override
this ADR removes: `packages/tenancy/src/resolve.ts` (step 5 of
`resolveTenantContextForActor` and the matching check in
`validateTenantSelection`), `packages/access/src/server/authorize.ts`
(`PLATFORM_ADMIN_OVERRIDE` before the role lookup),
`packages/tenancy/src/context.ts` (`accessBasis`), and
`packages/access/src/reason-codes.ts`. Until it is implemented, the deployed
behavior is still ADR-019's.
Supersedes in part: ADR-019 — §6 (global superuser), the override at both
call sites in §8, §9 (override scope), and the Invariants and Agent Guidance
bullets that describe the override. ADR-019 §1–§5, §7, and §10 stay in force.
Relates to: ADR-012 (RBAC), ADR-015 and ADR-028 (invitations), ADR-027
(bootstrap gate), ADR-030 and ADR-031 (member and role management).
Date: 2026-12-24
Revised: 2026-12-24 — the Context now states precisely what is logged today,
and the Decision covers the elevation of permissions inside a legitimate
membership, found after the first version of this ADR. The decision itself
did not change.

## Context

ADR-019 §6 made the Platform Admin the installation's superuser. Two
separate behaviors follow from it in the code:

- **Access without a membership.** An eligible Platform Admin resolves any
  ACTIVE tenant without a membership (`resolve.ts`, both
  `resolveTenantContextForActor` and `validateTenantSelection`).
- **Elevation inside a membership.** `authorize()` checks Platform Admin
  eligibility *before* reading the actor's roles, and returns
  `PLATFORM_ADMIN_OVERRIDE` for every registered permission. This applies
  even in a tenant where the Platform Admin is a legitimate member with a
  limited role: the assigned roles are never consulted.

What is recorded today: the operational structured log on stdout carries
`tenant.resolution` and `tenant.selection` events with
`accessBasis: "PLATFORM_ADMIN_OVERRIDE"`. There is **no durable audit
record** (`AuditEvent` or `SystemAuditEvent`) of the override, and
`authorize()` logs only denials, so a permission granted by the override is
not logged at all.

The foundation adherence audit recorded this as R7 and asked the architect
for a decision (FQ-1 in `docs/audits/FOUNDATION-ADHERENCE.md`).

For products that hold confidential tenant data, routine and unrecorded
platform-level access to that data is not acceptable. Platform administration
and tenant administration are different authorities.

## Decision

### 1. No implicit access to tenant data

The Platform Admin has **no implicit or unrestricted access** to a tenant's
private data. Being the Platform Admin grants no tenant membership, no role,
and no permission inside any tenant. Both behaviors described in the Context
end:

- no access to a tenant without a membership; and
- no implicit elevation inside a membership: a Platform Admin who is a member
  of a tenant has exactly the permissions of the roles that tenant assigned,
  like any other member.

### 2. Platform authority stays separate

The Platform Admin keeps its **platform** authority, which does not touch
tenant data: being the single accountable account of the installation
(ADR-019 §5, ADR-027), changing a user's access scope (ADR-019 §3), and the
operator command-line operations that already go through `SystemDataAccess`
(for example `workspace:create` and `platform-admin:set`). The mandatory 2FA
for the Platform Admin (ADR-019 §7) is unchanged.

### 3. Support uses the conventional mechanisms

When a tenant needs support involving its private data, the tenant's
administrator invites the support professional's **individual account** with a
normal invitation (ADR-015, ADR-028), assigns an appropriate role (ADR-029,
ADR-030), and later revokes the access. Identity, membership, invitations,
RBAC, and audit apply to that account exactly as to any other member. The
Platform Admin's own account may be invited this way too; once this ADR is
implemented, it then holds only the roles the tenant assigned. **Until then,
inviting the Platform Admin's account does not limit it:** the current
override grants every permission regardless of the assigned role.

Revoking that access requires removing the member from the tenant, which does
not exist yet (`TenantMembershipStatus.REVOKED` exists in the schema, but no
operation sets it). It is a dependency of this ADR's implementation.

### 4. Not built at this stage

Impersonation, a dedicated support portal, a special approval flow,
break-glass access, and access timers are **not** part of this decision and
must not be built now.

## Consequences

### Implementation (pending)

- Remove the membership exemption from `resolve.ts` (both call sites) and the
  `PLATFORM_ADMIN_OVERRIDE` branch from `authorize()`, so that the role lookup
  applies to every actor.
- Remove the `PLATFORM_ADMIN_OVERRIDE` value from `TenantContext.accessBasis`
  and from `ACCESS_ALLOW_REASONS`, or keep `accessBasis` with only
  `TENANT_MEMBERSHIP`. Either choice is a public-contract change; record it as
  a breaking change in `CHANGELOG.md` (ADR-034).
- Update the tests that assert the override (`packages/access/test/platform-admin.test.mjs`,
  `packages/tenancy/test/resolve.test.mjs`,
  `packages/database/test/user-access-lifecycle.test.mjs`,
  `packages/directory/test/query.test.mjs`,
  `packages/audit/test/product-test-support.test.mjs`, and the `apps/web`
  workspace tests that mention it). Add negative tests: a Platform Admin with
  no membership is denied tenant resolution; a Platform Admin who is a member
  with a limited role is denied a permission that role does not grant.
- No database migration is needed: the `PlatformAdmin` table and its
  constraints are unchanged.
- Update `docs/PRODUCT_CAPABILITIES.md` when the change ships, not before.

### Impact on products already derived

This ADR does not change any derived product's repository. A product derived
before the implementation keeps the override until it adopts that foundation
release (ADR-032). When it does:

- any operational routine that relies on the Platform Admin acting inside a
  tenant without a membership stops working; the account must be invited as
  described in §3;
- product code that reads `accessBasis` or `PLATFORM_ADMIN_OVERRIDE` must be
  adjusted;
- no data migration is needed.

### Positive

- Tenant data is reachable only through membership, roles, and audit.
- One access path for every account; fewer special cases in
  `resolve.ts` and `authorize()`.

### Negative / Trade-offs

- Support needs an explicit invitation and revocation, done by the tenant.
- Administering `SUSPENDED` / `ARCHIVED` tenants remains an undesigned
  lifecycle capability (as ADR-019 §9 already deferred).

## Earlier ADRs that describe the override

ADR-023 (directory under the override), ADR-024 (override ordering in
`authorize()`), ADR-027 (eligibility and the superuser override), and ADR-030
and ADR-031 ("no membership is fabricated for a Platform Admin override
target") describe the ADR-019 behavior. They stay as history; for the
override itself, this ADR prevails once implemented.

## Validation (required when implemented)

- Negative tests listed above pass in CI.
- A manual check that a Platform Admin without membership is refused on
  `/workspace` pages and server actions.

## References

- `docs/adr/ADR-019-user-access-lifecycle-platform-admin-v1.md`
- `docs/audits/FOUNDATION-ADHERENCE.md` — R7, FQ-1, section 5
- `docs/BACKLOG_FOUNDATION.md` — SEC-ID-01, SEC-ID-02, SEC-ID-04
