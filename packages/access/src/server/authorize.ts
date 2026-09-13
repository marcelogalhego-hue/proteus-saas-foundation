import type { AuthenticatedActor } from "@proteus/auth";
import {
  createAccessRepository,
  ForgedTenantScopeError,
  getPlatformAdminEligibility,
  isEligiblePlatformAdmin,
} from "@proteus/database/access";
import type { TenantContext } from "@proteus/tenancy";

import { AccessError } from "../errors.js";
import { normalizePermission } from "../permissions.js";
import type { AccessDecision } from "../reason-codes.js";
import { getActivePermissionRegistry } from "../registry.js";
import { logAccessDeny } from "./audit.js";

/**
 * The pure Access decision (ADR-005, ADR-012 §9). Returns a value; it does NOT
 * throw for a normal "not allowed" — that is `{ allowed: false, reason }`. It
 * throws `AccessError` only for a caller/deployment fault (malformed permission,
 * missing/forged `TenantContext`, actor/context mismatch, unregistered
 * permission in dev/test).
 *
 * Default deny is structural: the only three ALLOW paths are an assigned role
 * with `grantsAllInTenant` (OWNER), the requested permission being in the
 * union of the actor's role permissions, or the actor being the installation's
 * 2FA-verified Platform Admin (Platform Admin Semantics v1 — a global
 * superuser override, checked independently of any Role/RoleAssignment in
 * this tenant). Everything else, and every unexpected error, denies.
 * Environment never changes an ALLOW outcome (ADR-012 §7).
 *
 * Tenant isolation order (ADR-012 §14): Auth resolved the actor, Tenancy
 * resolved and validated the `TenantContext` (incl. an ACTIVE membership, OR
 * the Platform Admin override — see `@proteus/tenancy`'s `resolve.ts`), and
 * only then is this called. `authorize` does not re-resolve tenancy; it
 * requires the opaque context and reads Access data scoped to it. Even a wrong
 * ALLOW here cannot cross tenants — the caller's tenant-bound repository still
 * filters by the same `TenantContext`.
 *
 * The Platform Admin check here is INDEPENDENT of `TenantContext.accessBasis`
 * — it re-verifies live eligibility (current Platform Admin + current 2FA
 * state) rather than trusting a flag set at resolution time, so the override
 * holds even when the context was resolved through an ordinary
 * `TenantMembership` (e.g. the Platform Admin also happens to be a
 * low-privilege member of this tenant). This is the ONE centralized place the
 * override is decided — no other call site may special-case Platform Admin.
 */

export interface AuthorizeInput {
  /** Already-resolved identity — Access never calls Auth. */
  actor: { userId: string } | AuthenticatedActor;
  /** REQUIRED. Opaque; only `@proteus/tenancy` can mint one. */
  tenant: TenantContext;
  /** Canonical dotted string, or `{ namespace, resource, action }`. */
  permission: string | { namespace: string; resource: string; action: string };
  /** Optional INSTANCE descriptor. v1: type-consistency check + audit only. */
  resource?: { type: string; id?: string };
  /** Optional attributes — threaded to the audit log; not used for the v1 decision. */
  context?: Readonly<Record<string, string | number | boolean | null>>;
  correlationId?: string;
}

function resolveActorUserId(actor: AuthorizeInput["actor"]): string {
  if ("user" in actor && actor.user && typeof actor.user.id === "string") return actor.user.id;
  if ("userId" in actor && typeof actor.userId === "string") return actor.userId;
  throw new AccessError("ACTOR_CONTEXT_MISMATCH", "authorize(): actor has no resolvable user id.");
}

function isProductionEnv(): boolean {
  return process.env.NODE_ENV === "production";
}

export async function authorize(input: AuthorizeInput): Promise<AccessDecision> {
  const permission = normalizePermission(input.permission);

  if (!input.tenant || typeof input.tenant !== "object") {
    throw new AccessError("NO_TENANT_CONTEXT", "authorize(): a resolved TenantContext is required.");
  }
  const actorUserId = resolveActorUserId(input.actor);
  if (input.tenant.actor?.userId !== actorUserId) {
    throw new AccessError(
      "ACTOR_CONTEXT_MISMATCH",
      "authorize(): the TenantContext was resolved for a different user than `actor`.",
    );
  }

  // resource-type consistency (a mismatch is a caller bug, not a deny)
  if (input.resource?.type) {
    const segments = permission.split(".");
    const permissionResource = segments[segments.length - 2];
    if (permissionResource !== input.resource.type) {
      throw new AccessError(
        "MALFORMED_PERMISSION",
        `authorize(): resource.type "${input.resource.type}" does not match permission "${permission}".`,
      );
    }
  }

  const tenantId = input.tenant.tenantId;

  // fail closed on an unregistered permission (ADR-012 §7): throw in dev/test,
  // DENY + loud audit in production — never ALLOW either way.
  if (!getActivePermissionRegistry().has(permission)) {
    if (!isProductionEnv()) {
      throw new AccessError(
        "UNREGISTERED_PERMISSION",
        `Permission "${permission}" is not in the active permission registry. Declare it in ` +
          `code and run the permission-registry sync — this is a deployment error.`,
      );
    }
    logAccessDeny({
      reason: "UNREGISTERED_PERMISSION",
      permission,
      actorUserId,
      tenantId,
      correlationId: input.correlationId,
      resourceType: input.resource?.type,
      resourceId: input.resource?.id,
    });
    return { allowed: false, reason: "UNREGISTERED_PERMISSION" };
  }

  try {
    const platformAdminEligibility = await getPlatformAdminEligibility();
    if (isEligiblePlatformAdmin(platformAdminEligibility, actorUserId)) {
      return { allowed: true, reason: "PLATFORM_ADMIN_OVERRIDE", matchedRoleKeys: [] };
    }

    const repo = createAccessRepository(input.tenant); // assertTenantScope -> ForgedTenantScopeError
    const effective = await repo.readEffectiveAccess(actorUserId);

    if (effective.grantsAllInTenant) {
      return {
        allowed: true,
        reason: "OWNER_ROLE",
        matchedRoleKeys: effective.roles.filter((r) => r.grantsAllInTenant).map((r) => r.key),
      };
    }
    if (effective.assignmentCount === 0) {
      logAccessDeny({
        reason: "NO_ROLE_ASSIGNMENT",
        permission,
        actorUserId,
        tenantId,
        correlationId: input.correlationId,
        resourceType: input.resource?.type,
        resourceId: input.resource?.id,
      });
      return { allowed: false, reason: "NO_ROLE_ASSIGNMENT" };
    }
    if (effective.permissionIds.includes(permission)) {
      return {
        allowed: true,
        reason: "ROLE_PERMISSION",
        matchedRoleKeys: effective.roles
          .filter((r) => r.permissionIds.includes(permission))
          .map((r) => r.key),
      };
    }
    logAccessDeny({
      reason: "PERMISSION_NOT_GRANTED",
      permission,
      actorUserId,
      tenantId,
      correlationId: input.correlationId,
      resourceType: input.resource?.type,
      resourceId: input.resource?.id,
    });
    return { allowed: false, reason: "PERMISSION_NOT_GRANTED" };
  } catch (err) {
    if (err instanceof ForgedTenantScopeError || err instanceof AccessError) throw err;
    logAccessDeny({
      reason: "ACCESS_EVALUATION_ERROR",
      permission,
      actorUserId,
      tenantId,
      correlationId: input.correlationId,
      resourceType: input.resource?.type,
      resourceId: input.resource?.id,
    });
    return { allowed: false, reason: "ACCESS_EVALUATION_ERROR" };
  }
}
