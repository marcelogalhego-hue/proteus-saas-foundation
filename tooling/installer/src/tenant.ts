import type { BootstrapTenantConfig } from "./config.js";
import type { InstallerDb, SystemOperationContext } from "./db-installer.js";
import { maskEmail } from "./redact.js";

/**
 * Optional first Tenant / OWNER bootstrap (ADR-016 §26, §27). The installer
 * NEVER creates a Better Auth user and NEVER issues an OWNER invite. The owner
 * must already be a real, `emailVerified` Better Auth `User`. It then uses the
 * sanctioned, audited control plane (`provisionTenantWithOwnerAccess` /
 * `bootstrapTenantOwnerAccess`).
 */

export type BootstrapOutcome =
  | { kind: "provisioned"; tenantId: string; slug: string; ownerEmail: string }
  | { kind: "owner-bootstrapped"; slug: string; ownerEmail: string }
  | { kind: "noop"; slug: string; reason: string }
  | { kind: "failed"; reason: string };

export interface BootstrapDeps {
  db: InstallerDb;
  ctx: SystemOperationContext;
  /** How to check whether a tenant with this slug already exists (+ has OWNER). */
  findTenant?: (slug: string) => Promise<{ id: string; hasOwner: boolean } | null>;
  confirmOwnerBootstrap?: () => Promise<boolean>;
}

export async function bootstrapFirstTenant(
  cfg: BootstrapTenantConfig,
  deps: BootstrapDeps,
): Promise<BootstrapOutcome> {
  const user = await deps.db.findUserByEmail(cfg.ownerEmail);
  if (!user) {
    return {
      kind: "failed",
      reason:
        `no Better Auth user for ${maskEmail(cfg.ownerEmail)} — the owner must sign up in the running ` +
        `application and verify their email first, then re-run \`proteus tenant:bootstrap --owner-email ${cfg.ownerEmail}\`.`,
    };
  }
  if (!user.emailVerified) {
    return {
      kind: "failed",
      reason: `user ${maskEmail(cfg.ownerEmail)} exists but has not verified their email — verify it, then re-run.`,
    };
  }

  const existing = deps.findTenant ? await deps.findTenant(cfg.slug) : null;
  if (existing?.hasOwner) {
    return { kind: "noop", slug: cfg.slug, reason: `tenant "${cfg.slug}" already has OWNER access` };
  }
  if (existing && !existing.hasOwner) {
    if (deps.confirmOwnerBootstrap && !(await deps.confirmOwnerBootstrap())) {
      return { kind: "noop", slug: cfg.slug, reason: "OWNER bootstrap declined" };
    }
    await deps.db.runBootstrapOwnerAccess({ tenantId: existing.id, ownerUserId: user.id }, deps.ctx);
    return { kind: "owner-bootstrapped", slug: cfg.slug, ownerEmail: maskEmail(cfg.ownerEmail) };
  }

  const t = await deps.db.runProvisionTenantWithOwner(
    { slug: cfg.slug, name: cfg.name || cfg.slug, ownerUserId: user.id },
    deps.ctx,
  );
  return { kind: "provisioned", tenantId: t.id, slug: t.slug, ownerEmail: maskEmail(cfg.ownerEmail) };
}
