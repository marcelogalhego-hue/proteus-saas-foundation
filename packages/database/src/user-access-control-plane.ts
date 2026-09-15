import type { Prisma, PrismaClient, UserAccessScope } from "@prisma/client";

import {
  recordSystemAuditEventTx,
  type SystemAuditWriteInput,
} from "./audit-control-plane.js";
import { getBasePrismaClient } from "./client.js";

/**
 * User Access Lifecycle v1 control-plane reads + writes — Platform Admin
 * (installation-global, singleton) and User Access Scope (SINGLE_TENANT /
 * MULTI_TENANT). GLOBAL models (`global-models.ts`), reached only through
 * `SystemDataAccess` (writes) or the narrow reads re-exported through
 * `@proteus/database/access`. Deliberately separate from tenant RBAC
 * (`access-control-plane.ts`'s `Role`/`RoleAssignment` machinery) — neither
 * concept here is a tenant role, and neither is enforced by that engine.
 *
 * This module is INTERNAL to `packages/database`.
 */

/** The fixed, hardcoded id of the one `PlatformAdmin` row (ADR: User Access
 *  Lifecycle v1). A second row can never be inserted — it would collide on
 *  this primary key — so "at most one Platform Admin" is a database-enforced
 *  fact. Replacing the Platform Admin is an UPDATE of this row's `userId`. */
export const PLATFORM_ADMIN_ID = "platform-admin";

export interface PlatformAdminRow {
  readonly userId: string;
  readonly assignedAt: Date;
  readonly assignedBy: string | null;
}

/** The installation's Platform Admin, or `null` if none has been assigned yet. */
export async function getPlatformAdminRow(): Promise<PlatformAdminRow | null> {
  const row = await getBasePrismaClient().platformAdmin.findUnique({
    where: { id: PLATFORM_ADMIN_ID },
    select: { userId: true, assignedAt: true, assignedBy: true },
  });
  return row;
}

/**
 * Thrown when assigning/replacing the Platform Admin would leave the
 * installation's superuser without 2FA. Mandatory, not optional (Platform
 * Admin Semantics v1): a User whose `twoFactorEnabled` is not `true` can never
 * become or remain the Platform Admin through this function.
 */
export class PlatformAdminRequiresTwoFactorError extends Error {
  constructor(readonly userId: string) {
    super(`User "${userId}" cannot be assigned as Platform Admin — 2FA is not enabled (mandatory).`);
    this.name = "PlatformAdminRequiresTwoFactorError";
  }
}

/**
 * Assign (if none exists) or replace (if one does) the singleton Platform
 * Admin, inside an already-open transaction. Idempotent: assigning the same
 * `userId` again is a harmless no-op write (still updates `assignedAt`/
 * `assignedBy` — a deliberate re-confirmation, not silently skipped).
 *
 * Fails closed with {@link PlatformAdminRequiresTwoFactorError} if the target
 * User does not currently have 2FA enabled — the one, un-bypassable place this
 * mandatory precondition is enforced, regardless of caller (CLI bootstrap, a
 * future admin UI, or any other future entrypoint).
 */
export async function assignPlatformAdminTx(
  tx: Prisma.TransactionClient,
  input: { userId: string; assignedBy: string | null },
): Promise<PlatformAdminRow> {
  const user = await tx.user.findUnique({
    where: { id: input.userId },
    select: { twoFactorEnabled: true },
  });
  if (!user?.twoFactorEnabled) {
    throw new PlatformAdminRequiresTwoFactorError(input.userId);
  }
  return tx.platformAdmin.upsert({
    where: { id: PLATFORM_ADMIN_ID },
    create: { id: PLATFORM_ADMIN_ID, userId: input.userId, assignedBy: input.assignedBy },
    update: { userId: input.userId, assignedBy: input.assignedBy },
    select: { userId: true, assignedAt: true, assignedBy: true },
  });
}

/**
 * Eligibility facts for the Platform Admin RBAC/tenancy override — the SINGLE
 * source of truth both `@proteus/tenancy` (cross-tenant resolution) and
 * `@proteus/access` (RBAC decision) consult, via their respective
 * `@proteus/database/tenancy` / `@proteus/database/access` subpaths, so
 * "is this actor the eligible Platform Admin" is never independently
 * reimplemented.
 */
export interface PlatformAdminEligibility {
  readonly userId: string;
  readonly twoFactorEnabled: boolean;
}

/**
 * Read the installation's Platform Admin plus their CURRENT `twoFactorEnabled`
 * state, or `null` if none is assigned. Always reflects live state — if 2FA is
 * later disabled outside this Foundation's control (e.g. the Better Auth
 * account UI), the next read here reflects that immediately, which is what
 * makes 2FA a continuously-enforced precondition of the override rather than a
 * one-time check at assignment.
 */
export async function getPlatformAdminEligibility(): Promise<PlatformAdminEligibility | null> {
  const row = await getBasePrismaClient().platformAdmin.findUnique({
    where: { id: PLATFORM_ADMIN_ID },
    select: { userId: true, user: { select: { twoFactorEnabled: true } } },
  });
  if (!row) return null;
  return { userId: row.userId, twoFactorEnabled: row.user.twoFactorEnabled === true };
}

/**
 * `true` only if `userId` IS the current Platform Admin AND currently has 2FA
 * enabled. Fails closed (`false`) for everything else — no Platform Admin
 * assigned, a different user, or 2FA disabled.
 */
export function isEligiblePlatformAdmin(
  eligibility: PlatformAdminEligibility | null,
  userId: string,
): boolean {
  return eligibility !== null && eligibility.userId === userId && eligibility.twoFactorEnabled === true;
}

/** Open a transaction just for the Platform Admin assignment/replacement. */
export async function assignPlatformAdmin(input: {
  userId: string;
  assignedBy: string | null;
  systemAuditEvents?: readonly SystemAuditWriteInput[];
}): Promise<PlatformAdminRow> {
  const prisma: PrismaClient = getBasePrismaClient();
  return prisma.$transaction(async (tx) => {
    const row = await assignPlatformAdminTx(tx, input);
    for (const e of input.systemAuditEvents ?? []) {
      await recordSystemAuditEventTx(tx, e);
    }
    return row;
  });
}

/**
 * Platform Admin Bootstrap Gate v1 (ADR-027) — whether the installation's
 * one-time bootstrap is done. `READY` once a Platform Admin has ever been
 * assigned (assignment itself is impossible without 2FA — see
 * {@link assignPlatformAdminTx} above) and stays `READY` forever after, even
 * if that Platform Admin's 2FA is later disabled. This answers "is the
 * one-time installation bootstrap done" — a DIFFERENT question from "is the
 * Platform Admin currently eligible for the RBAC/tenancy override"
 * ({@link getPlatformAdminEligibility} / {@link isEligiblePlatformAdmin},
 * live-checked on every use, ADR-019 §7). Readiness, once reached, is never
 * re-evaluated.
 */
export type InstallationReadiness = "PLATFORM_ADMIN_SETUP_REQUIRED" | "READY";

/** {@link InstallationReadiness}, read fresh — never cached across requests. */
export async function getInstallationReadiness(): Promise<InstallationReadiness> {
  const row = await getPlatformAdminRow();
  return row ? "READY" : "PLATFORM_ADMIN_SETUP_REQUIRED";
}

/**
 * Thrown by {@link assertUserProvisioningAllowed} when the installation has
 * no Platform Admin yet and a `User` beyond the first bootstrap one would be
 * introduced (public signup, OAuth registration, or a tenant invitation).
 */
export class PlatformAdminSetupRequiredError extends Error {
  constructor() {
    super(
      "This installation has no Platform Admin yet. No additional User may be created or invited until the " +
        "first bootstrap User verifies their email, enables 2FA, and is assigned as the Platform Admin.",
    );
    this.name = "PlatformAdminSetupRequiredError";
  }
}

/**
 * The pure decision `assertUserProvisioningAllowed` is built on — same shape
 * as {@link isEligiblePlatformAdmin}: one shared predicate, fully
 * unit-testable without a database, given already-fetched inputs. `true`
 * once `READY`, regardless of `currentUserCount`; before that, `true` only
 * for the very first `User` (a fresh installation has zero `User` rows, so
 * this lets exactly that one bootstrap signup through).
 */
export function canProvisionUser(readiness: InstallationReadiness, currentUserCount: number): boolean {
  return readiness === "READY" || currentUserCount === 0;
}

// duck-typed Prisma known-request-error code check (same idiom as
// access-repositories.ts's own `prismaCode` — no `Prisma` value import needed).
function prismaCode(err: unknown): string | undefined {
  return typeof err === "object" && err !== null && "code" in err
    ? String((err as { code: unknown }).code)
    : undefined;
}

/** The fixed, hardcoded id of the one `BootstrapUserClaim` row. A second row
 *  can never be inserted — it would collide on this primary key — so "at
 *  most one caller ever wins the bootstrap slot" is a database-enforced
 *  fact, exactly like {@link PLATFORM_ADMIN_ID} above. */
export const BOOTSTRAP_USER_CLAIM_ID = "bootstrap-user-claim";

/**
 * Attempt to atomically claim the installation's one bootstrap-User slot.
 * `true` iff THIS call is the one that inserted the row (i.e. won the race);
 * `false` iff another concurrent (or prior) call already holds it — a
 * `P2002` unique-constraint violation on {@link BOOTSTRAP_USER_CLAIM_ID}'s
 * fixed primary key, which Postgres guarantees resolves to exactly one
 * winner even when two callers race the INSERT at the same instant. This is
 * the DB-enforced mutex {@link assertUserProvisioningAllowed} uses to close
 * the TOCTOU gap a plain `User.count()` read cannot: Better Auth's `User`
 * INSERT runs on its own Prisma Client/connection, never in the same
 * transaction as this module's `getBasePrismaClient()` reads, so no
 * `SELECT ... FOR UPDATE` or advisory lock taken here could ever block it —
 * only a real, independent unique-constraint collision can.
 *
 * Never call this to "check" — it MUTATES on success. Callers that get
 * `false` must treat that as a hard deny, not retry.
 */
export async function claimBootstrapUserSlot(): Promise<boolean> {
  try {
    await getBasePrismaClient().bootstrapUserClaim.create({
      data: { id: BOOTSTRAP_USER_CLAIM_ID },
    });
    return true;
  } catch (err) {
    if (prismaCode(err) === "P2002") return false;
    throw err;
  }
}

/**
 * The central "may a new User be introduced right now" gate (Platform Admin
 * Bootstrap Gate v1). A no-op once {@link getInstallationReadiness} is
 * `READY`. Before that, allows exactly the first `User` and fails closed
 * with {@link PlatformAdminSetupRequiredError} for every `User` beyond it,
 * regardless of how it would be introduced (public signup, OAuth
 * registration, or a tenant invitation — every sanctioned call site shares
 * this one predicate rather than reimplementing the count check).
 *
 * This is deliberately identity-agnostic — never "the first User ID may
 * always provision more Users." Once a Platform Admin is assigned, this gate
 * never runs again for anyone (readiness is permanent); before that, it
 * blocks a second User regardless of who is attempting to create it,
 * including the bootstrap User themselves trying to create another account.
 *
 * **Concurrency (ADR-027):** the `User.count()` read below is a cheap,
 * deterministic fast-path — it alone already correctly denies whenever a
 * `User` demonstrably exists (`currentUserCount >= 1`), regardless of any
 * race, since that fact can only become MORE true concurrently, never less.
 * The only genuinely racy case is two callers BOTH observing
 * `currentUserCount === 0` before either's `User` INSERT commits (a true
 * TOCTOU gap: this read and Better Auth's own `User` insert are never in the
 * same transaction). That case is resolved by {@link claimBootstrapUserSlot}
 * — a database-enforced mutex, not a read-then-act check — so at most one
 * caller can ever pass this function while not `READY`, full stop.
 *
 * One documented, narrow residual: a caller that wins the claim but whose
 * OWN subsequent `User` creation then fails for an unrelated reason (a rare
 * downstream error — Better Auth already re-validates email shape,
 * password length, and email-uniqueness BEFORE this function is ever
 * reached, so this is not a normal-usage path) leaves the claim in place
 * with no `User` ever created. Recovery is a manual
 * `DELETE FROM bootstrap_user_claim` by an operator — no automated
 * self-heal/expiry is implemented, matching this ADR's "narrowest
 * mechanism" scope.
 */
export async function assertUserProvisioningAllowed(): Promise<void> {
  const readiness = await getInstallationReadiness();
  if (readiness === "READY") return;
  const currentUserCount = await getBasePrismaClient().user.count();
  if (!canProvisionUser(readiness, currentUserCount)) {
    throw new PlatformAdminSetupRequiredError();
  }
  // currentUserCount === 0 here — the only branch two concurrent callers
  // could both reach. Resolve it atomically rather than trusting the read.
  const claimed = await claimBootstrapUserSlot();
  if (!claimed) {
    throw new PlatformAdminSetupRequiredError();
  }
}

/** A User's access scope. Absence of a `UserAccessProfile` row means the
 *  conservative default, `SINGLE_TENANT` — never guessed any other way. */
export async function getUserAccessScopeRow(userId: string): Promise<UserAccessScope> {
  const row = await getBasePrismaClient().userAccessProfile.findUnique({
    where: { userId },
    select: { accessScope: true },
  });
  return row?.accessScope ?? "SINGLE_TENANT";
}

/**
 * Thrown by {@link setUserAccessScopeTx} when narrowing a User from
 * MULTI_TENANT to SINGLE_TENANT would leave more than one ACTIVE
 * `TenantMembership` in place. Fails closed — no membership is ever silently
 * revoked to make the change fit.
 */
export class MultipleActiveMembershipsError extends Error {
  constructor(
    readonly userId: string,
    readonly activeMembershipCount: number,
  ) {
    super(
      `User "${userId}" has ${activeMembershipCount} ACTIVE tenant memberships — cannot set ` +
        `access scope to SINGLE_TENANT without first reducing that to at most one. Memberships are ` +
        `never revoked automatically.`,
    );
    this.name = "MultipleActiveMembershipsError";
  }
}

/**
 * Set a User's access scope, inside an already-open transaction. Narrowing to
 * SINGLE_TENANT fails closed ({@link MultipleActiveMembershipsError}) if more
 * than one ACTIVE `TenantMembership` currently exists for this user — it
 * never revokes a membership to make the change fit. Widening to
 * MULTI_TENANT has no such constraint.
 */
export async function setUserAccessScopeTx(
  tx: Prisma.TransactionClient,
  input: { userId: string; accessScope: UserAccessScope },
): Promise<void> {
  if (input.accessScope === "SINGLE_TENANT") {
    const activeCount = await tx.tenantMembership.count({
      where: { userId: input.userId, status: "ACTIVE" },
    });
    if (activeCount > 1) {
      throw new MultipleActiveMembershipsError(input.userId, activeCount);
    }
  }
  await tx.userAccessProfile.upsert({
    where: { userId: input.userId },
    create: { userId: input.userId, accessScope: input.accessScope },
    update: { accessScope: input.accessScope },
  });
}

/** Open a transaction just for the User access-scope change. */
export async function setUserAccessScope(input: {
  userId: string;
  accessScope: UserAccessScope;
  systemAuditEvents?: readonly SystemAuditWriteInput[];
}): Promise<void> {
  const prisma: PrismaClient = getBasePrismaClient();
  await prisma.$transaction(async (tx) => {
    await setUserAccessScopeTx(tx, input);
    for (const e of input.systemAuditEvents ?? []) {
      await recordSystemAuditEventTx(tx, e);
    }
  });
}

/**
 * Thrown by {@link assertMembershipActivationAllowedTx} when a User whose
 * access scope is SINGLE_TENANT already has an ACTIVE `TenantMembership` in a
 * DIFFERENT tenant. Must be called, inside the SAME transaction as the write
 * that would make a `TenantMembership` ACTIVE, BEFORE that write executes —
 * every membership-activation path (invite acceptance, tenant provisioning,
 * OWNER-recovery bootstrap) calls this first.
 */
export class SingleTenantScopeViolationError extends Error {
  constructor(
    readonly userId: string,
    readonly tenantId: string,
  ) {
    super(
      `User "${userId}" has SINGLE_TENANT access scope and already has an ACTIVE membership in a ` +
        `different tenant — cannot activate a membership in tenant "${tenantId}".`,
    );
    this.name = "SingleTenantScopeViolationError";
  }
}

/**
 * The central SINGLE_TENANT enforcement gate (User Access Lifecycle v1). A
 * no-op for a MULTI_TENANT user, or for a SINGLE_TENANT user whose only
 * existing ACTIVE membership (if any) is already in THIS SAME tenant
 * (idempotent reactivation, not a second tenant). Throws
 * {@link SingleTenantScopeViolationError} otherwise. Read-your-writes safe:
 * always pass the transaction that will perform the activation, so a
 * concurrent activation cannot race past this check.
 */
export async function assertMembershipActivationAllowedTx(
  tx: Prisma.TransactionClient,
  input: { tenantId: string; userId: string },
): Promise<void> {
  const profile = await tx.userAccessProfile.findUnique({
    where: { userId: input.userId },
    select: { accessScope: true },
  });
  const scope = profile?.accessScope ?? "SINGLE_TENANT";
  if (scope === "MULTI_TENANT") return;

  const existing = await tx.tenantMembership.findFirst({
    where: { userId: input.userId, status: "ACTIVE", tenantId: { not: input.tenantId } },
    select: { id: true },
  });
  if (existing) {
    throw new SingleTenantScopeViolationError(input.userId, input.tenantId);
  }
}
