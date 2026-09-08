/**
 * Thin, injectable seam over `@proteus/database/installer` (ADR-016 §25). The
 * real module pulls in the generated Prisma client, so it is loaded LAZILY and
 * tests inject a fake `InstallerDb` — no real database work happens in unit
 * tests (ADR-016 §22).
 */

export interface BootstrapUser {
  id: string;
  email: string;
  emailVerified: boolean;
}

export interface RegistrySyncSummary {
  added: number;
  reactivated: number;
  deactivated: number;
  unchanged: number;
}

export interface SystemOperationContext {
  actor: { kind: "user" | "service"; id: string };
  reason: string;
  correlationId: string;
}

export interface InstallerDb {
  findUserByEmail(email: string): Promise<BootstrapUser | null>;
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
  readAllPermissionDefinitions(): Promise<Array<{ id: string; active: boolean }>>;
  readAppliedMigrations(): Promise<{ count: number; latest: string | null }>;
  pingDatabase(): Promise<boolean>;
}

/** Lazily bind to the real `@proteus/database/installer`. */
export async function realInstallerDb(): Promise<InstallerDb> {
  const mod = (await import("@proteus/database/installer")) as unknown as InstallerDb;
  return {
    findUserByEmail: mod.findUserByEmail.bind(mod),
    runPermissionRegistrySync: mod.runPermissionRegistrySync.bind(mod),
    runProvisionTenantWithOwner: mod.runProvisionTenantWithOwner.bind(mod),
    runBootstrapOwnerAccess: mod.runBootstrapOwnerAccess.bind(mod),
    readAllPermissionDefinitions: mod.readAllPermissionDefinitions.bind(mod),
    readAppliedMigrations: mod.readAppliedMigrations.bind(mod),
    pingDatabase: mod.pingDatabase.bind(mod),
  };
}

export function systemContext(reason: string, correlationId: string): SystemOperationContext {
  return { actor: { kind: "service", id: "proteus-installer" }, reason, correlationId };
}
