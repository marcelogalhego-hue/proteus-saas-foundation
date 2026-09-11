import type { BootstrapTenantConfig } from "./config.js";
import type { InstallerDb, SystemOperationContext } from "./db-installer.js";
import { maskEmail } from "./redact.js";

/**
 * Optional first Tenant / OWNER bootstrap (ADR-016 §25, §26, §27). The
 * installer NEVER creates a Better Auth user and NEVER issues an OWNER invite.
 * The owner must already be a real, `emailVerified` Better Auth `User`. It
 * then uses the sanctioned, audited control plane
 * (`provisionTenantWithOwnerAccess` / `bootstrapTenantOwnerAccess`).
 *
 * ADR-016 §26 idempotency — four cases, told apart by `db.findTenantBootstrapState`
 * (the real, wired lookup; not a test-only seam):
 *
 *   A. slug absent               -> provision a complete new tenant.
 *   B. valid owner = this user   -> clean no-op (nothing created/changed).
 *   C. tenant ownerless          -> confirm (unless pre-authorized), then
 *                                    restore complete OWNER access.
 *   D. valid owner = another user -> explicit conflict, no mutation.
 *
 * A repeated, identical, successful invocation never falls through to a raw
 * database uniqueness error — every expected state above is translated into
 * one of `BootstrapOutcome`'s kinds before it can reach that far.
 */

export type BootstrapOutcome =
  | { kind: "provisioned"; tenantId: string; slug: string; ownerEmail: string }
  | { kind: "owner-bootstrapped"; slug: string; ownerEmail: string }
  | { kind: "noop"; slug: string; reason: string }
  | { kind: "declined"; slug: string; reason: string }
  | { kind: "conflict"; slug: string; reason: string }
  | { kind: "failed"; reason: string };

export interface BootstrapDeps {
  db: InstallerDb;
  ctx: SystemOperationContext;
  /**
   * Asked ONLY for case C (ownerless tenant), and ONLY when supplied — a
   * caller that already gathered one up-front consent for the whole run
   * (`cmdInstall`'s single Review-screen "Proceed?", ADR-016 §31) omits this
   * and case C proceeds without a second prompt. `cmdTenantBootstrap` (a
   * standalone command) supplies one so `--yes` / an interactive prompt gates
   * this specific recovery.
   */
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

  const state = await deps.db.findTenantBootstrapState(cfg.slug);

  // Case A — slug absent: provision a complete new tenant.
  if (!state) {
    const t = await deps.db.runProvisionTenantWithOwner(
      { slug: cfg.slug, name: cfg.name || cfg.slug, ownerUserId: user.id },
      deps.ctx,
    );
    return { kind: "provisioned", tenantId: t.id, slug: t.slug, ownerEmail: maskEmail(cfg.ownerEmail) };
  }

  // Case B — this user already has valid OWNER access: clean idempotent no-op.
  if (state.validOwnerUserIds.includes(user.id)) {
    return {
      kind: "noop",
      slug: cfg.slug,
      reason: `workspace "${cfg.slug}" already has the requested OWNER access for ${maskEmail(cfg.ownerEmail)} — nothing changed`,
    };
  }

  // Case D — a DIFFERENT user already has valid OWNER access: explicit conflict.
  if (state.validOwnerUserIds.length > 0) {
    return {
      kind: "conflict",
      slug: cfg.slug,
      reason: `workspace "${cfg.slug}" already has OWNER access for a different user`,
    };
  }

  // Case C — tenant exists, ownerless: confirm (if a confirm gate was
  // supplied), then restore complete OWNER access.
  if (deps.confirmOwnerBootstrap && !(await deps.confirmOwnerBootstrap())) {
    return { kind: "declined", slug: cfg.slug, reason: "OWNER bootstrap declined — no changes made" };
  }
  try {
    await deps.db.runBootstrapOwnerAccess({ tenantId: state.tenantId, ownerUserId: user.id }, deps.ctx);
  } catch (e) {
    // Translate the Foundation's fail-closed recovery diagnostics (ambiguous
    // membership state / a conflicting owner discovered inside the recovery
    // transaction) into a clean outcome — never a raw, uncaught DB error.
    return { kind: "failed", reason: `could not restore OWNER access for "${cfg.slug}": ${(e as Error).message}` };
  }
  return { kind: "owner-bootstrapped", slug: cfg.slug, ownerEmail: maskEmail(cfg.ownerEmail) };
}
