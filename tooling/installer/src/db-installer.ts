/**
 * Thin, injectable seam over `@proteus/database/installer` (ADR-016 §25). The
 * real module pulls in the generated Prisma client, so it is loaded LAZILY and
 * tests inject a fake `InstallerDb` — no real database work happens in unit
 * tests (ADR-016 §22).
 *
 * `findTenantBootstrapState` (ADR-016 §26) is what makes the documented
 * idempotent first-tenant-bootstrap behavior real in both production callers
 * (`cmdInstall`'s optional bootstrap and `cmdTenantBootstrap` /
 * `workspace:create`) — see `tenant.ts`.
 */

export interface BootstrapUser {
  id: string;
  email: string;
  emailVerified: boolean;
  /** Platform Admin Semantics v1 — `platform-admin:set` requires this `true`. */
  twoFactorEnabled: boolean;
}

export interface RegistrySyncSummary {
  added: number;
  reactivated: number;
  deactivated: number;
  unchanged: number;
}

/**
 * ADR-016 §26 — the narrow, read-only state a caller needs to decide which of
 * the four bootstrap cases applies for a slug: absent (`null`); present with
 * a valid owner (`validOwnerUserIds` non-empty — check whether the supplied
 * user is in it); present but ownerless (`validOwnerUserIds: []`). "Valid
 * owner" means an ACTIVE `TenantMembership` AND an OWNER `RoleAssignment` —
 * what `resolveTenantContext` actually requires, not merely a Role row.
 */
export interface TenantBootstrapState {
  tenantId: string;
  validOwnerUserIds: string[];
}

export interface SystemOperationContext {
  actor: { kind: "user" | "service"; id: string };
  reason: string;
  correlationId: string;
}

export interface PlatformAdminInfo {
  userId: string;
  assignedAt: Date;
  assignedBy: string | null;
}

export interface InstallerDb {
  findUserByEmail(email: string): Promise<BootstrapUser | null>;
  /** ADR-016 §26 — the real, wired lookup (no longer test-only / optional). */
  findTenantBootstrapState(slug: string): Promise<TenantBootstrapState | null>;
  runPermissionRegistrySync(
    entries: ReadonlyArray<{ id: string; namespace: string; description: string }>,
    ctx: SystemOperationContext,
  ): Promise<RegistrySyncSummary>;
  runProvisionTenantWithOwner(
    input: { slug: string; name: string; ownerUserId: string },
    ctx: SystemOperationContext,
  ): Promise<{ id: string; slug: string; name: string; status: string }>;
  runBootstrapOwnerAccess(
    input: { tenantId: string; ownerUserId: string },
    ctx: SystemOperationContext,
  ): Promise<{ roleId: string; assignmentId: string }>;
  /** User Access Lifecycle v1 — the installation's Platform Admin, or `null`. */
  runGetPlatformAdmin(ctx: SystemOperationContext): Promise<PlatformAdminInfo | null>;
  /** Assign (if none exists) or replace (if one does) the SINGLE Platform Admin. */
  runAssignPlatformAdmin(
    input: { userId: string; assignedBy: string | null },
    ctx: SystemOperationContext,
  ): Promise<PlatformAdminInfo>;
  /** Every Tenant, for iterating (e.g. the default-roles backfill). */
  runListAllTenants(
    ctx: SystemOperationContext,
  ): Promise<Array<{ id: string; slug: string; name: string; status: string; createdAt: Date }>>;
  /** Ensure a tenant's default ADMIN/MEMBER roles exist (ADR-029). Idempotent; never touches memberships/assignments. */
  runEnsureDefaultTenantRoles(
    input: { tenantId: string },
    ctx: SystemOperationContext,
  ): Promise<{ adminRoleId: string; memberRoleId: string; adminPermissionsGranted: number }>;
  readAllPermissionDefinitions(): Promise<Array<{ id: string; active: boolean }>>;
  readAppliedMigrations(): Promise<{ count: number; latest: string | null }>;
  pingDatabase(): Promise<boolean>;
}

/** Lazily bind to the real `@proteus/database/installer`. */
export async function realInstallerDb(): Promise<InstallerDb> {
  const mod = (await import("@proteus/database/installer")) as unknown as InstallerDb;
  return {
    findUserByEmail: mod.findUserByEmail.bind(mod),
    findTenantBootstrapState: mod.findTenantBootstrapState.bind(mod),
    runPermissionRegistrySync: mod.runPermissionRegistrySync.bind(mod),
    runProvisionTenantWithOwner: mod.runProvisionTenantWithOwner.bind(mod),
    runBootstrapOwnerAccess: mod.runBootstrapOwnerAccess.bind(mod),
    runGetPlatformAdmin: mod.runGetPlatformAdmin.bind(mod),
    runAssignPlatformAdmin: mod.runAssignPlatformAdmin.bind(mod),
    runListAllTenants: mod.runListAllTenants.bind(mod),
    runEnsureDefaultTenantRoles: mod.runEnsureDefaultTenantRoles.bind(mod),
    readAllPermissionDefinitions: mod.readAllPermissionDefinitions.bind(mod),
    readAppliedMigrations: mod.readAppliedMigrations.bind(mod),
    pingDatabase: mod.pingDatabase.bind(mod),
  };
}

export function systemContext(reason: string, correlationId: string): SystemOperationContext {
  return { actor: { kind: "service", id: "proteus-installer" }, reason, correlationId };
}
