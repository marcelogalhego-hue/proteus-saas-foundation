import type { TenantStatus, UserAccessScope } from "@prisma/client";

import {
  bootstrapOwnerAccess,
  ensureDefaultTenantRoles as ensureDefaultTenantRolesCP,
  syncPermissionRegistry as syncPermissionRegistryCP,
  type DefaultTenantRolesResult,
  type PermissionRegistryEntry,
  type RegistrySyncSummary,
  type SystemAuditContext,
} from "./access-control-plane.js";
import type { SystemAuditWriteInput } from "./audit-control-plane.js";
import { emitAuditEvent } from "./audit.js";
import { getBasePrismaClient } from "./client.js";
import { newId } from "./id.js";
import {
  insertTenantWithOwner,
  insertTenantWithOwnerAndAccess,
  type TenantRow,
} from "./tenancy-control-plane.js";
import {
  assignPlatformAdmin as assignPlatformAdminCP,
  getPlatformAdminRow,
  getUserAccessScopeRow,
  setUserAccessScope as setUserAccessScopeCP,
  type PlatformAdminRow,
} from "./user-access-control-plane.js";

/**
 * `SystemDataAccess` (ADR-006, ADR-011 §21, ADR-012 §4/§5/§13) — the ONE
 * sanctioned path for cross-tenant / administrative / bootstrap data access.
 * Deliberately minimal: only the operations the foundation itself needs —
 * tenant provisioning (with or without OWNER Access bootstrap), a cross-tenant
 * tenant listing, the OWNER-Access bootstrap for an already-provisioned tenant,
 * and the idempotent permission-registry sync. It is NOT a general
 * admin/data-access framework.
 *
 * Every method:
 *  - requires a `SystemOperationContext` (actor/service identity, reason,
 *    correlation id) — constructing the accessor throws without a complete one;
 *  - runs on the UN-extended Prisma client (it must cross tenant boundaries);
 *  - emits one structured audit event.
 *
 * Importers are lint-allowlisted: only `@proteus/tenancy`, `@proteus/access`
 * (and package tests) may import `@proteus/database/system`.
 */

export interface SystemOperationContext {
  readonly actor: { readonly kind: "user" | "service"; readonly id: string };
  readonly reason: string;
  readonly correlationId: string;
}

export class InvalidSystemOperationContextError extends Error {
  constructor(missing: string) {
    super(
      `SystemDataAccess requires a complete SystemOperationContext; missing/invalid: ${missing}. ` +
        `Provide { actor: { kind, id }, reason, correlationId }.`,
    );
    this.name = "InvalidSystemOperationContextError";
  }
}

export function assertSystemOperationContext(
  ctx: unknown,
): asserts ctx is SystemOperationContext {
  const c = ctx as Partial<SystemOperationContext> | null | undefined;
  if (!c || typeof c !== "object") throw new InvalidSystemOperationContextError("context");
  const actor = c.actor as SystemOperationContext["actor"] | undefined;
  if (!actor || (actor.kind !== "user" && actor.kind !== "service")) {
    throw new InvalidSystemOperationContextError("actor.kind");
  }
  if (typeof actor.id !== "string" || actor.id.trim() === "") {
    throw new InvalidSystemOperationContextError("actor.id");
  }
  if (typeof c.reason !== "string" || c.reason.trim() === "") {
    throw new InvalidSystemOperationContextError("reason");
  }
  if (typeof c.correlationId !== "string" || c.correlationId.trim() === "") {
    throw new InvalidSystemOperationContextError("correlationId");
  }
}

export interface SystemDataAccess {
  /** Create a Tenant + its owner's ACTIVE membership, transactionally. */
  provisionTenant(input: {
    slug: string;
    name: string;
    ownerUserId: string;
    status?: TenantStatus;
  }): Promise<TenantRow>;
  /**
   * Create a Tenant + owner ACTIVE membership + the built-in OWNER Role +
   * the owner's OWNER RoleAssignment — all in ONE transaction (ADR-012 §4).
   * This is the sanctioned "new tenant" path for a product with Access.
   */
  provisionTenantWithOwnerAccess(input: {
    slug: string;
    name: string;
    ownerUserId: string;
    status?: TenantStatus;
  }): Promise<TenantRow>;
  /**
   * Restore a COMPLETE, usable OWNER state — ACTIVE `TenantMembership` AND the
   * built-in OWNER `Role` + `RoleAssignment` — for `ownerUserId` in a tenant
   * that currently has no valid owner (ADR-016 §26 recovery branch). Creates
   * only whatever is missing (membership, and/or role, and/or assignment);
   * never re-creates something that already exists. Transactional:
   * all-or-nothing. Fails closed (throws, no mutation) rather than guessing
   * when a DIFFERENT user already holds valid OWNER access, or when this
   * user's existing membership is not ACTIVE (e.g. REVOKED) — see
   * `OwnerRecoveryConflictError` / `AmbiguousOwnerStateError`.
   */
  bootstrapTenantOwnerAccess(input: {
    tenantId: string;
    ownerUserId: string;
  }): Promise<{ roleId: string; assignmentId: string }>;
  /** Cross-tenant list of all tenants (admin/support). */
  listAllTenants(): Promise<
    ReadonlyArray<{ id: string; slug: string; name: string; status: TenantStatus; createdAt: Date }>
  >;
  /**
   * Idempotently reconcile the GLOBAL `permission_definition` catalog with the
   * code registry: insert new entries, reactivate + refresh existing ones,
   * deactivate (never delete) entries no longer registered. Returns the
   * summary. This is a deployment/maintenance operation — it is NOT run
   * automatically on app boot (ADR-012 §13).
   */
  syncPermissionRegistry(
    entries: ReadonlyArray<PermissionRegistryEntry>,
  ): Promise<RegistrySyncSummary>;
  /**
   * The installation's Platform Admin (User Access Lifecycle v1), or `null`
   * if none has been assigned yet. Global to the installation — separate
   * from OWNER / tenant RBAC.
   */
  getPlatformAdmin(): Promise<PlatformAdminRow | null>;
  /**
   * Assign (if none exists) or replace (if one does) the installation's
   * SINGLE Platform Admin. Never auto-selects a user — `input.userId` must
   * already be a real, verified Better Auth user (the caller's
   * responsibility to check, mirroring the first Tenant/OWNER bootstrap).
   */
  assignPlatformAdmin(input: {
    userId: string;
    assignedBy: string | null;
  }): Promise<PlatformAdminRow>;
  /** A User's access scope. Absence of a profile means SINGLE_TENANT. */
  getUserAccessScope(userId: string): Promise<UserAccessScope>;
  /**
   * Set a User's access scope. Narrowing MULTI_TENANT -> SINGLE_TENANT fails
   * closed (`MultipleActiveMembershipsError`) if more than one ACTIVE
   * `TenantMembership` currently exists — it never revokes one to comply.
   */
  setUserAccessScope(input: { userId: string; accessScope: UserAccessScope }): Promise<void>;
  /**
   * Ensure a tenant's default ADMIN/MEMBER roles exist (Tenant Roles v1,
   * ADR-029) — idempotent and additive; never creates, changes, or removes a
   * `TenantMembership` or `RoleAssignment`. A NEW tenant already gets this
   * automatically from `provisionTenantWithOwnerAccess`; this is the
   * SANCTIONED, no-SQL backfill for a tenant provisioned before ADR-029 (or
   * one provisioned without Access at all via the bare `provisionTenant`).
   */
  ensureDefaultTenantRoles(input: { tenantId: string }): Promise<DefaultTenantRolesResult>;
}

export function createSystemDataAccess(ctx: SystemOperationContext): SystemDataAccess {
  assertSystemOperationContext(ctx);
  const base = () => getBasePrismaClient();
  const actorType: "USER" | "SERVICE" = ctx.actor.kind === "service" ? "SERVICE" : "USER";

  /** Operational structured stdout line (ADR-011/012 — kept alongside the
   *  durable SystemAuditEvent, not replaced by it). */
  const audit = (
    type: string,
    tenantId: string | undefined,
    detail?: Record<string, string | number | boolean | null>,
  ) =>
    emitAuditEvent({
      type,
      outcome: "ok",
      actor: ctx.actor,
      tenantId,
      reason: ctx.reason,
      correlationId: ctx.correlationId,
      ...(detail ? { detail } : {}),
    });

  /** Build a durable SystemAuditEvent from the SystemOperationContext (ADR-013 §17). */
  const sysEvent = (
    event: string,
    extra: Partial<SystemAuditWriteInput>,
  ): SystemAuditWriteInput => ({
    event,
    outcome: "SUCCESS",
    actorType,
    actorId: ctx.actor.id,
    reason: ctx.reason,
    correlationId: ctx.correlationId,
    ...extra,
  });

  const auditContext: SystemAuditContext = {
    actorType,
    actorId: ctx.actor.id,
    reason: ctx.reason,
    correlationId: ctx.correlationId,
  };

  return {
    async provisionTenant({ slug, name, ownerUserId, status = "ACTIVE" }) {
      const tenantId = newId();
      const tenant = await insertTenantWithOwner({
        tenantId,
        slug,
        name,
        status,
        ownerMembershipId: newId(),
        ownerUserId,
        systemAuditEvents: [
          sysEvent("proteus.tenant.provisioned", {
            targetTenantId: tenantId,
            resourceType: "tenant",
            resourceId: tenantId,
            resourceLabel: slug,
            metadata: { slug, status, ownerUserId },
          }),
        ],
      });
      audit("system.tenant.provisioned", tenantId, { slug, status, ownerUserId });
      return tenant;
    },

    async provisionTenantWithOwnerAccess({ slug, name, ownerUserId, status = "ACTIVE" }) {
      const tenantId = newId();
      const { tenant, ownerRoleId, ownerAssignmentId } = await insertTenantWithOwnerAndAccess({
        tenantId,
        slug,
        name,
        status,
        ownerMembershipId: newId(),
        ownerUserId,
        systemAuditEvents: [
          sysEvent("proteus.tenant.provisioned", {
            targetTenantId: tenantId,
            resourceType: "tenant",
            resourceId: tenantId,
            resourceLabel: slug,
            metadata: { slug, status, ownerUserId },
          }),
          sysEvent("proteus.access.owner.bootstrapped", {
            targetTenantId: tenantId,
            resourceType: "role",
            resourceLabel: "owner",
            metadata: { ownerUserId },
          }),
        ],
      });
      audit("system.tenant.provisioned", tenantId, { slug, status, ownerUserId });
      audit("system.access.owner.bootstrapped", tenantId, {
        ownerUserId,
        roleId: ownerRoleId,
        assignmentId: ownerAssignmentId,
      });
      return tenant;
    },

    async bootstrapTenantOwnerAccess({ tenantId, ownerUserId }) {
      const result = await bootstrapOwnerAccess({
        tenantId,
        ownerUserId,
        systemAuditEvents: [
          sysEvent("proteus.access.owner.bootstrapped", {
            targetTenantId: tenantId,
            resourceType: "role",
            resourceId: undefined,
            resourceLabel: "owner",
            metadata: { ownerUserId },
          }),
        ],
      });
      audit("system.access.owner.bootstrapped", tenantId, {
        ownerUserId,
        roleId: result.roleId,
        assignmentId: result.assignmentId,
      });
      return result;
    },

    async listAllTenants() {
      audit("system.tenant.list", undefined);
      return base().tenant.findMany({
        select: { id: true, slug: true, name: true, status: true, createdAt: true },
        orderBy: { createdAt: "asc" },
      });
    },

    async syncPermissionRegistry(entries) {
      const summary = await syncPermissionRegistryCP(entries, auditContext);
      audit("system.access.registry.synced", undefined, {
        registered: entries.length,
        added: summary.added,
        reactivated: summary.reactivated,
        deactivated: summary.deactivated,
        unchanged: summary.unchanged,
      });
      return summary;
    },

    async getPlatformAdmin() {
      return getPlatformAdminRow();
    },

    async assignPlatformAdmin({ userId, assignedBy }) {
      const row = await assignPlatformAdminCP({
        userId,
        assignedBy,
        systemAuditEvents: [
          sysEvent("proteus.platform.admin.assigned", {
            resourceType: "platform_admin",
            resourceId: userId,
            metadata: { userId, assignedBy },
          }),
        ],
      });
      audit("system.platform.admin.assigned", undefined, { userId, assignedBy: assignedBy ?? null });
      return row;
    },

    async getUserAccessScope(userId) {
      return getUserAccessScopeRow(userId);
    },

    async setUserAccessScope({ userId, accessScope }) {
      await setUserAccessScopeCP({
        userId,
        accessScope,
        systemAuditEvents: [
          sysEvent("proteus.platform.user_access_scope.changed", {
            resourceType: "user_access_profile",
            resourceId: userId,
            metadata: { userId, accessScope },
          }),
        ],
      });
      audit("system.platform.user_access_scope.changed", undefined, { userId, accessScope });
    },

    async ensureDefaultTenantRoles({ tenantId }) {
      const result = await ensureDefaultTenantRolesCP({
        tenantId,
        systemAuditEvents: [
          sysEvent("proteus.tenant.default_roles.ensured", {
            targetTenantId: tenantId,
            resourceType: "tenant",
            resourceId: tenantId,
            metadata: { tenantId },
          }),
        ],
      });
      audit("system.tenant.default_roles.ensured", tenantId, {
        adminRoleId: result.adminRoleId,
        memberRoleId: result.memberRoleId,
        adminPermissionsGranted: result.adminPermissionsGranted,
      });
      return result;
    },
  };
}
