import { getScopedPrismaClient } from "./client.js";
import { newId } from "./id.js";
import { assertTenantScope, runWithTenantScope, type TenantScope } from "./tenant-scope.js";

/**
 * The `TenantContext`-bound repository for the tenant's Access configuration
 * aggregate — `Role` + `RolePermission` + `RoleAssignment` (ADR-006, ADR-011,
 * ADR-012). ONE small repository for one bounded aggregate (not a repository
 * per table, not a `GenericRepository<T>`).
 *
 * PRIMARY isolation lives here:
 *  - the factory takes a validated, branded `TenantScope` (`assertTenantScope`
 *    rejects a forged/cast one at runtime);
 *  - it captures `scope.tenantId` and every operation runs inside
 *    `runWithTenantScope`, so the client-extension backstop is active AND every
 *    query is tenant-scoped;
 *  - NO method accepts a `tenantId` parameter or any scope override;
 *  - the DB composite FK `(tenant_id, role_id) -> role(tenant_id, id)` makes a
 *    cross-tenant role link impossible even if this code had a bug.
 *
 * This module is re-exported through `@proteus/database/access`, which lint
 * restricts to `@proteus/access` only. It is the ONLY sanctioned runtime path
 * for Access persistence — feature/app code cannot reach it, so it cannot
 * bypass `@proteus/access`'s administrative permission checks.
 */

export interface RoleRow {
  readonly id: string;
  readonly tenantId: string;
  readonly key: string;
  readonly name: string;
  readonly description: string | null;
  readonly isSystem: boolean;
  readonly grantsAllInTenant: boolean;
}

export interface RoleAssignmentRow {
  readonly id: string;
  readonly tenantId: string;
  readonly roleId: string;
  readonly userId: string;
}

/** Everything `authorize()` needs for one (tenant, actor) pair, in one read. */
export interface EffectiveAccess {
  /** One entry per ACTIVE role assignment the actor holds in this tenant. */
  readonly roles: ReadonlyArray<{
    readonly id: string;
    readonly key: string;
    readonly grantsAllInTenant: boolean;
    readonly permissionIds: readonly string[];
  }>;
  /** Number of role assignments (0 => the actor has no role in this tenant). */
  readonly assignmentCount: number;
  /** True iff any assigned role has `grantsAllInTenant` (the built-in OWNER). */
  readonly grantsAllInTenant: boolean;
  /** Union of every assigned role's granted permission ids. */
  readonly permissionIds: readonly string[];
  /** Keys of every assigned role (explainability / audit). */
  readonly roleKeys: readonly string[];
}

export class LastOwnerRemovalError extends Error {
  constructor(readonly tenantId: string) {
    super(
      `Refusing to remove the last OWNER assignment for tenant ${tenantId}: a ` +
        `tenant must always have at least one owner. Assign OWNER to another ` +
        `user first (ADR-012).`,
    );
    this.name = "LastOwnerRemovalError";
  }
}

export class UnknownPermissionError extends Error {
  constructor(readonly permissionId: string) {
    super(
      `Permission "${permissionId}" is not in the persisted catalog. Run the ` +
        `permission-registry sync for this deployment (ADR-012 §13).`,
    );
    this.name = "UnknownPermissionError";
  }
}

// duck-typed Prisma known-request-error codes (no import needed)
function prismaCode(err: unknown): string | undefined {
  return typeof err === "object" && err !== null && "code" in err
    ? String((err as { code: unknown }).code)
    : undefined;
}

export interface AccessRepository {
  readEffectiveAccess(userId: string): Promise<EffectiveAccess>;
  listRoles(): Promise<RoleRow[]>;
  findRoleById(id: string): Promise<RoleRow | null>;
  findRoleByKey(key: string): Promise<RoleRow | null>;
  /** Create a non-system role. `key` must not be "owner". */
  createRole(input: { key: string; name: string; description?: string }): Promise<RoleRow>;
  /** Link a permission to a (non-system) role. Idempotent. */
  grantPermission(roleId: string, permissionId: string): Promise<void>;
  /** Unlink a permission from a role. Returns rows affected (0 or 1). */
  revokePermission(roleId: string, permissionId: string): Promise<number>;
  /**
   * The explicit permission ids granted to a role. Always `[]` for a
   * `grantsAllInTenant` role (OWNER) — it grants everything via that flag,
   * never through explicit `RolePermission` rows.
   */
  listRolePermissions(roleId: string): Promise<string[]>;
  /** Assign a role to a user. Idempotent. */
  assignRole(userId: string, roleId: string): Promise<RoleAssignmentRow>;
  /**
   * Unassign a role from a user. Returns rows affected (0 or 1). Throws
   * `LastOwnerRemovalError` if this would remove the tenant's last owner.
   */
  unassignRole(userId: string, roleId: string): Promise<number>;
  listAssignmentsForUser(userId: string): Promise<RoleAssignmentRow[]>;
}

const RESERVED_KEYS = new Set(["owner"]);

export function createAccessRepository(scope: TenantScope): AccessRepository {
  assertTenantScope(scope);
  const tenantId = scope.tenantId;
  const prisma = getScopedPrismaClient();
  // `await fn()` MUST resolve inside the ALS region — Prisma promises are lazy
  // (ADR-011). The client extension then sees the ambient scope and injects
  // `tenantId` into every `where` / `data`.
  const run = <T>(fn: () => Promise<T>): Promise<T> =>
    runWithTenantScope(scope, async () => await fn());

  const roleSelect = {
    id: true,
    tenantId: true,
    key: true,
    name: true,
    description: true,
    isSystem: true,
    grantsAllInTenant: true,
  } as const;

  return {
    async readEffectiveAccess(userId) {
      return run(async () => {
        const assignments = await prisma.roleAssignment.findMany({
          where: { userId },
          select: { roleId: true },
        });
        if (assignments.length === 0) {
          return {
            roles: [],
            assignmentCount: 0,
            grantsAllInTenant: false,
            permissionIds: [],
            roleKeys: [],
          };
        }
        const roleIds = [...new Set(assignments.map((a) => a.roleId))];
        const [roles, perms] = await Promise.all([
          prisma.role.findMany({
            where: { id: { in: roleIds } },
            select: { id: true, key: true, grantsAllInTenant: true },
          }),
          prisma.rolePermission.findMany({
            where: { roleId: { in: roleIds } },
            select: { roleId: true, permissionId: true },
          }),
        ]);
        const permsByRole = new Map<string, string[]>();
        for (const p of perms) {
          const list = permsByRole.get(p.roleId) ?? [];
          list.push(p.permissionId);
          permsByRole.set(p.roleId, list);
        }
        const shaped = roles.map((r) => ({
          id: r.id,
          key: r.key,
          grantsAllInTenant: r.grantsAllInTenant,
          permissionIds: permsByRole.get(r.id) ?? [],
        }));
        return {
          roles: shaped,
          assignmentCount: assignments.length,
          grantsAllInTenant: shaped.some((r) => r.grantsAllInTenant),
          permissionIds: [...new Set(shaped.flatMap((r) => r.permissionIds))],
          roleKeys: shaped.map((r) => r.key),
        };
      });
    },

    listRoles() {
      return run(() =>
        prisma.role.findMany({ where: {}, select: roleSelect, orderBy: { key: "asc" } }),
      );
    },

    findRoleById(id) {
      return run(() => prisma.role.findFirst({ where: { id }, select: roleSelect }));
    },

    findRoleByKey(key) {
      return run(() => prisma.role.findFirst({ where: { key }, select: roleSelect }));
    },

    createRole({ key, name, description }) {
      return run(async () => {
        if (RESERVED_KEYS.has(key)) {
          throw new Error(`Role key "${key}" is reserved for a Proteus built-in role (ADR-012).`);
        }
        return prisma.role.create({
          data: {
            id: newId(),
            tenantId, // forced
            key,
            name,
            description: description ?? null,
            isSystem: false, // forced — only the bootstrap path creates a system role
            grantsAllInTenant: false, // forced — never on a product/user role
          },
          select: roleSelect,
        });
      });
    },

    async grantPermission(roleId, permissionId) {
      await run(async () => {
        const role = await prisma.role.findFirst({
          where: { id: roleId },
          select: { isSystem: true, grantsAllInTenant: true },
        });
        if (!role) throw new Error(`Role ${roleId} not found in this tenant.`);
        if (role.isSystem || role.grantsAllInTenant) {
          throw new Error(
            `Cannot modify permissions of a system/grants-all role (${roleId}) — the OWNER ` +
              `role already grants all permissions in the tenant (ADR-012).`,
          );
        }
        try {
          await prisma.rolePermission.create({
            data: { id: newId(), tenantId, roleId, permissionId },
          });
        } catch (err) {
          const code = prismaCode(err);
          if (code === "P2002") return; // already granted — idempotent
          if (code === "P2003") throw new UnknownPermissionError(permissionId);
          throw err;
        }
      });
    },

    async revokePermission(roleId, permissionId) {
      return run(async () => {
        const role = await prisma.role.findFirst({
          where: { id: roleId },
          select: { isSystem: true, grantsAllInTenant: true },
        });
        if (role && (role.isSystem || role.grantsAllInTenant)) {
          throw new Error(
            `Cannot modify permissions of a system/grants-all role (${roleId}) — the OWNER ` +
              `role already grants all permissions in the tenant (ADR-012).`,
          );
        }
        const { count } = await prisma.rolePermission.deleteMany({ where: { roleId, permissionId } });
        return count;
      });
    },

    listRolePermissions(roleId) {
      return run(async () => {
        const rows = await prisma.rolePermission.findMany({
          where: { roleId },
          select: { permissionId: true },
        });
        return rows.map((r) => r.permissionId);
      });
    },

    async assignRole(userId, roleId) {
      return run(async () => {
        const role = await prisma.role.findFirst({
          where: { id: roleId },
          select: { id: true },
        });
        if (!role) throw new Error(`Role ${roleId} not found in this tenant.`);
        const existing = await prisma.roleAssignment.findFirst({
          where: { userId, roleId },
          select: { id: true, tenantId: true, roleId: true, userId: true },
        });
        if (existing) return existing; // idempotent
        return prisma.roleAssignment.create({
          data: { id: newId(), tenantId, roleId, userId },
          select: { id: true, tenantId: true, roleId: true, userId: true },
        });
      });
    },

    async unassignRole(userId, roleId) {
      return run(async () => {
        const role = await prisma.role.findFirst({
          where: { id: roleId },
          select: { grantsAllInTenant: true },
        });
        if (role?.grantsAllInTenant) {
          const owners = await prisma.roleAssignment.count({ where: { roleId } });
          if (owners <= 1) throw new LastOwnerRemovalError(tenantId);
        }
        const { count } = await prisma.roleAssignment.deleteMany({ where: { userId, roleId } });
        return count;
      });
    },

    listAssignmentsForUser(userId) {
      return run(() =>
        prisma.roleAssignment.findMany({
          where: { userId },
          select: { id: true, tenantId: true, roleId: true, userId: true },
        }),
      );
    },
  };
}
