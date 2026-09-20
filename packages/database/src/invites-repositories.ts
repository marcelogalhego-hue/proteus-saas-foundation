import type { Prisma } from "@prisma/client";

import { assertMetadataWithinDbLimits } from "./audit-repositories.js";
import { getBasePrismaClient, getScopedPrismaClient } from "./client.js";
import { roleIsAssignable } from "./role-assignability.js";
import { newId } from "./id.js";
import { assertTenantScope, runWithTenantScope, type TenantScope } from "./tenant-scope.js";
import { assertMembershipActivationAllowedTx } from "./user-access-control-plane.js";

/**
 * `TenantInvite` persistence (ADR-015). The runtime side of
 * `@proteus/database/invites`, re-exported through `invites-store.ts` and
 * lint-allowlisted to `@proteus/invites` ONLY — normal product / app code must
 * not create or mutate a `TenantInvite` row directly and thereby bypass
 * `@proteus/invites`'s token generation, identity gate, OWNER-role protection,
 * lifecycle, and atomic acceptance.
 *
 * Two shapes here:
 *  - `createTenantInviteRepository(scope)` — the `TenantContext`-bound ADMIN
 *    surface (create / list / getById / revoke / lookups). PRIMARY isolation:
 *    `assertTenantScope` rejects a forged scope; the captured `scope.tenantId`
 *    is forced onto every row; NO method accepts a `tenantId` override.
 *  - `resolveInviteByTokenHash` + `acceptTenantInviteTx` + `declineTenantInviteTx`
 *    — the PRE-MEMBERSHIP CONTROL-PLANE path. The recipient has no
 *    `TenantContext` yet, so these run on the un-extended base client with the
 *    `tenantId` taken from the resolved invite row (never caller input). This
 *    is an explicit control-plane exception, documented for the future RLS ADR.
 *
 * The raw token is never stored; only `tokenHash` (sha256 hex), NULLed on every
 * terminal state. Durable `proteus.invite.*` audit rows are written IN THE SAME
 * transaction via a narrow local helper — there is no `database -> @proteus/audit`
 * dependency (ADR-013 §17 precedent).
 */

export type TenantInviteStatusValue = "PENDING" | "ACCEPTED" | "DECLINED" | "REVOKED";

export interface TenantInviteRow {
  readonly id: string;
  readonly tenantId: string;
  readonly email: string;
  readonly emailOriginal: string;
  /** Present here only so the ADMIN repo can prove it is NEVER surfaced in a DTO. */
  readonly tokenHashPresent: boolean;
  readonly status: TenantInviteStatusValue;
  readonly roleId: string | null;
  readonly roleKeySnapshot: string | null;
  readonly expiresAt: Date;
  readonly invitedByUserId: string;
  readonly acceptedByUserId: string | null;
  readonly acceptedAt: Date | null;
  readonly declinedAt: Date | null;
  readonly revokedByUserId: string | null;
  readonly revokedAt: Date | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

/** Minimal pre-membership candidate — the ONLY thing the token lookup returns. */
export interface InviteCandidate {
  readonly id: string;
  readonly tenantId: string;
  readonly email: string;
  readonly status: TenantInviteStatusValue;
  readonly expiresAt: Date;
  readonly roleId: string | null;
  readonly roleKey: string | null;
  readonly roleName: string | null;
  /** false when `roleId` is set but the role is OWNER / system / grantsAll / missing. */
  readonly roleAssignable: boolean;
  readonly tenantName: string;
  readonly tenantSlug: string;
  readonly tenantStatus: "PENDING" | "ACTIVE" | "SUSPENDED" | "ARCHIVED";
}

export interface CreateTenantInviteInput {
  readonly email: string;
  readonly emailOriginal: string;
  readonly tokenHash: string;
  readonly roleId?: string | null;
  readonly expiresAt: Date;
  readonly invitedByUserId: string;
  /** The acting admin's user id — audit actor for created/revoked events. */
  readonly actorUserId: string;
  readonly now?: Date;
}

export interface TenantInviteListFilter {
  readonly status?: TenantInviteStatusValue;
  /** status == PENDING AND expiresAt > now — the live subset. */
  readonly activeOnly?: boolean;
}

export interface TenantInviteListPage {
  readonly cursor?: string;
  readonly limit?: number;
}

export interface TenantInviteListResult {
  readonly rows: TenantInviteRow[];
  readonly nextCursor: string | null;
}

export interface InviteAcceptanceResult {
  readonly inviteId: string;
  readonly tenantId: string;
  readonly roleId: string | null;
  readonly membershipCreated: boolean;
  readonly membershipReactivated: boolean;
  readonly membershipAlreadyActive: boolean;
}

/** Thrown inside a transaction so the whole acceptance/decline rolls back. */
export class InviteRoleNotAssignableError extends Error {
  constructor(readonly roleId: string | null) {
    super(
      `Invite role ${roleId ?? "<none>"} is not assignable: the built-in OWNER, a ` +
        `system role, or a role that grants all permissions cannot be granted through an invite (ADR-015).`,
    );
    this.name = "InviteRoleNotAssignableError";
  }
}

export class InviteNotAcceptableError extends Error {
  constructor() {
    super("Invite is not acceptable (not found / not PENDING / expired / already resolved).");
    this.name = "InviteNotAcceptableError";
  }
}

export class InviteNotDeclinableError extends Error {
  constructor() {
    super("Invite is not declinable (not found / not PENDING / already resolved).");
    this.name = "InviteNotDeclinableError";
  }
}

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

const ROW_SELECT = {
  id: true,
  tenantId: true,
  email: true,
  emailOriginal: true,
  tokenHash: true,
  status: true,
  roleId: true,
  roleKeySnapshot: true,
  expiresAt: true,
  invitedByUserId: true,
  acceptedByUserId: true,
  acceptedAt: true,
  declinedAt: true,
  revokedByUserId: true,
  revokedAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

function toRow(r: Record<string, unknown>): TenantInviteRow {
  return {
    id: r.id as string,
    tenantId: r.tenantId as string,
    email: r.email as string,
    emailOriginal: r.emailOriginal as string,
    tokenHashPresent: (r.tokenHash as string | null) != null,
    status: r.status as TenantInviteStatusValue,
    roleId: (r.roleId as string | null) ?? null,
    roleKeySnapshot: (r.roleKeySnapshot as string | null) ?? null,
    expiresAt: r.expiresAt as Date,
    invitedByUserId: r.invitedByUserId as string,
    acceptedByUserId: (r.acceptedByUserId as string | null) ?? null,
    acceptedAt: (r.acceptedAt as Date | null) ?? null,
    declinedAt: (r.declinedAt as Date | null) ?? null,
    revokedByUserId: (r.revokedByUserId as string | null) ?? null,
    revokedAt: (r.revokedAt as Date | null) ?? null,
    createdAt: r.createdAt as Date,
    updatedAt: r.updatedAt as Date,
  };
}

export function encodeTenantInviteCursor(row: TenantInviteRow): string {
  return Buffer.from(`${row.createdAt.toISOString()}|${row.id}`, "utf8").toString("base64url");
}

function decodeTenantInviteCursor(cursor: string): { createdAt: Date; id: string } {
  const raw = Buffer.from(cursor, "base64url").toString("utf8");
  const sep = raw.lastIndexOf("|");
  if (sep <= 0) throw new Error("Invalid tenant-invite cursor.");
  const createdAt = new Date(raw.slice(0, sep));
  const id = raw.slice(sep + 1);
  if (Number.isNaN(createdAt.getTime()) || id.length === 0) {
    throw new Error("Invalid tenant-invite cursor.");
  }
  return { createdAt, id };
}

/** Append a tenant-owned `proteus.invite.*` AuditEvent on an existing tx. */
async function writeInviteAuditTx(
  tx: Prisma.TransactionClient,
  input: {
    tenantId: string;
    event: string;
    outcome: "SUCCESS";
    actorId: string;
    inviteId: string;
    inviteEmail: string;
    metadata: Record<string, unknown>;
    now: Date;
  },
): Promise<void> {
  assertMetadataWithinDbLimits(input.metadata);
  await (tx as unknown as {
    auditEvent: { create: (a: unknown) => Promise<{ id: string }> };
  }).auditEvent.create({
    data: {
      id: newId(),
      tenantId: input.tenantId,
      event: input.event,
      outcome: input.outcome,
      actorType: "USER",
      actorId: input.actorId,
      resourceType: "tenant_invite",
      resourceId: input.inviteId,
      resourceLabel: input.inviteEmail,
      metadata: input.metadata as Prisma.InputJsonValue,
      occurredAt: input.now,
    },
    select: { id: true },
  });
}

// ---------------------------------------------------------------------------
// ADMIN repository (TenantContext-bound)
// ---------------------------------------------------------------------------

export interface TenantInviteRepository {
  /**
   * Create an invite. Atomic: revokes any prior live PENDING invite for the
   * same `(tenantId, email)` (superseded), validates + snapshots the role,
   * inserts the new PENDING row, and writes the durable `proteus.invite.created`
   * (and `proteus.invite.revoked` for a superseded prior) AuditEvent(s) — all
   * in ONE transaction. Throws `InviteRoleNotAssignableError` for an OWNER /
   * system / grantsAll / missing role.
   */
  create(input: CreateTenantInviteInput): Promise<TenantInviteRow>;
  list(filter: TenantInviteListFilter, page: TenantInviteListPage): Promise<TenantInviteListResult>;
  getById(id: string): Promise<TenantInviteRow | null>;
  /**
   * Revoke a live PENDING invite. Atomic: `updateMany` guard + durable
   * `proteus.invite.revoked` audit. Returns rows affected (0 or 1); 0 means
   * not found / not this tenant / not PENDING.
   */
  revoke(input: { inviteId: string; actorUserId: string; now?: Date }): Promise<number>;
  /** The single live PENDING invite for a normalized email, or null. */
  findLivePendingForEmail(email: string, now?: Date): Promise<TenantInviteRow | null>;
  /** The most recent invite row for a normalized email (cooldown check), or null. */
  findRecentForEmail(email: string): Promise<TenantInviteRow | null>;
  /** True iff `email` maps to a User with an ACTIVE membership in this tenant. */
  emailIsActiveMember(email: string): Promise<boolean>;
  /**
   * The scope's OWN tenant's display `name` (the `Tenant.name` set at
   * provisioning) — the Foundation source for "which workspace is this" in
   * invite email copy. `TenantContext` deliberately carries only the slug.
   */
  getTenantDisplayName(): Promise<string>;
}

export function createTenantInviteRepository(scope: TenantScope): TenantInviteRepository {
  assertTenantScope(scope);
  const tenantId = scope.tenantId;
  const prisma = getScopedPrismaClient();
  const run = <T>(fn: () => Promise<T>): Promise<T> =>
    runWithTenantScope(scope, async () => await fn());

  return {
    async create(input) {
      const now = input.now ?? new Date();
      return run(() =>
        prisma.$transaction(async (tx) => {
          // 1 — validate + snapshot the role (OWNER protection at creation).
          let roleKeySnapshot: string | null = null;
          if (input.roleId != null) {
            const role = await tx.role.findFirst({
              where: { id: input.roleId, tenantId },
              select: { key: true, isSystem: true, grantsAllInTenant: true },
            });
            if (!roleIsAssignable(role)) throw new InviteRoleNotAssignableError(input.roleId);
            roleKeySnapshot = role!.key;
          }

          // 2 — supersede any prior live PENDING invite for this (tenant, email).
          const prior = await tx.tenantInvite.findFirst({
            where: { tenantId, email: input.email, status: "PENDING" },
            select: { id: true, email: true },
          });
          if (prior) {
            await tx.tenantInvite.updateMany({
              where: { id: prior.id, tenantId, status: "PENDING" },
              data: {
                status: "REVOKED",
                revokedByUserId: input.actorUserId,
                revokedAt: now,
                tokenHash: null,
              },
            });
            await writeInviteAuditTx(tx, {
              tenantId,
              event: "proteus.invite.revoked",
              outcome: "SUCCESS",
              actorId: input.actorUserId,
              inviteId: prior.id,
              inviteEmail: prior.email,
              metadata: { reason: "superseded" },
              now,
            });
          }

          // 3 — insert the new PENDING row.
          const id = newId();
          const row = await tx.tenantInvite.create({
            data: {
              id,
              tenantId,
              email: input.email,
              emailOriginal: input.emailOriginal,
              tokenHash: input.tokenHash,
              status: "PENDING",
              roleId: input.roleId ?? null,
              roleKeySnapshot,
              expiresAt: input.expiresAt,
              invitedByUserId: input.invitedByUserId,
            },
            select: ROW_SELECT,
          });

          // 4 — durable created audit.
          await writeInviteAuditTx(tx, {
            tenantId,
            event: "proteus.invite.created",
            outcome: "SUCCESS",
            actorId: input.actorUserId,
            inviteId: id,
            inviteEmail: input.email,
            metadata: {
              roleId: input.roleId ?? null,
              expiresAt: input.expiresAt.toISOString(),
              superseded: prior ? prior.id : null,
            },
            now,
          });

          return toRow(row as Record<string, unknown>);
        }),
      );
    },

    list(filter, page) {
      const limit = Math.min(Math.max(1, page.limit ?? DEFAULT_LIMIT), MAX_LIMIT);
      return run(async () => {
        const and: Record<string, unknown>[] = [{ tenantId }];
        if (filter.activeOnly) {
          and.push({ status: "PENDING" }, { expiresAt: { gt: new Date() } });
        } else if (filter.status !== undefined) {
          and.push({ status: filter.status });
        }
        if (page.cursor !== undefined) {
          const c = decodeTenantInviteCursor(page.cursor);
          and.push({
            OR: [
              { createdAt: { lt: c.createdAt } },
              { AND: [{ createdAt: c.createdAt }, { id: { lt: c.id } }] },
            ],
          });
        }
        const rows = (await prisma.tenantInvite.findMany({
          where: { AND: and },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: limit + 1,
          select: ROW_SELECT,
        })) as Record<string, unknown>[];
        const hasMore = rows.length > limit;
        const shaped = rows.slice(0, limit).map(toRow);
        const nextCursor =
          hasMore && shaped.length > 0 ? encodeTenantInviteCursor(shaped[shaped.length - 1]!) : null;
        return { rows: shaped, nextCursor };
      });
    },

    getById(id) {
      return run(async () => {
        const row = await prisma.tenantInvite.findFirst({ where: { id, tenantId }, select: ROW_SELECT });
        return row ? toRow(row as Record<string, unknown>) : null;
      });
    },

    async revoke(input) {
      const now = input.now ?? new Date();
      return run(() =>
        prisma.$transaction(async (tx) => {
          const target = await tx.tenantInvite.findFirst({
            where: { id: input.inviteId, tenantId },
            select: { id: true, email: true, status: true },
          });
          const { count } = await tx.tenantInvite.updateMany({
            where: { id: input.inviteId, tenantId, status: "PENDING" },
            data: {
              status: "REVOKED",
              revokedByUserId: input.actorUserId,
              revokedAt: now,
              tokenHash: null,
            },
          });
          if (count === 0) return 0;
          await writeInviteAuditTx(tx, {
            tenantId,
            event: "proteus.invite.revoked",
            outcome: "SUCCESS",
            actorId: input.actorUserId,
            inviteId: input.inviteId,
            inviteEmail: target?.email ?? "",
            metadata: { reason: "manual" },
            now,
          });
          return count;
        }),
      );
    },

    findLivePendingForEmail(email, now = new Date()) {
      return run(async () => {
        const row = await prisma.tenantInvite.findFirst({
          where: { tenantId, email, status: "PENDING", expiresAt: { gt: now } },
          orderBy: { createdAt: "desc" },
          select: ROW_SELECT,
        });
        return row ? toRow(row as Record<string, unknown>) : null;
      });
    },

    findRecentForEmail(email) {
      return run(async () => {
        const row = await prisma.tenantInvite.findFirst({
          where: { tenantId, email },
          orderBy: { createdAt: "desc" },
          select: ROW_SELECT,
        });
        return row ? toRow(row as Record<string, unknown>) : null;
      });
    },

    emailIsActiveMember(email) {
      return run(async () => {
        const user = await prisma.user.findFirst({
          where: { email: { equals: email, mode: "insensitive" } },
          select: { id: true },
        });
        if (!user) return false;
        const membership = await prisma.tenantMembership.findFirst({
          where: { tenantId, userId: user.id, status: "ACTIVE" },
          select: { id: true },
        });
        return membership != null;
      });
    },

    async getTenantDisplayName() {
      const tenant = await getBasePrismaClient().tenant.findUnique({
        where: { id: tenantId },
        select: { name: true },
      });
      if (!tenant) throw new Error(`Tenant "${tenantId}" not found.`);
      return tenant.name;
    },
  };
}

// ---------------------------------------------------------------------------
// PRE-MEMBERSHIP control-plane path (un-extended base client)
// ---------------------------------------------------------------------------

/**
 * The ONE pre-membership lookup (ADR-015 §15). Exact `tokenHash` match on the
 * unique index, at most one row, minimal projection (JOINs `tenant` + `role`
 * for the fields acceptance needs). It accepts NO filter, returns NO collection,
 * and never returns `tokenHash` / the raw token / arbitrary tenant internals.
 * Terminal invites have `tokenHash = NULL`, so they are never resolvable here.
 */
export async function resolveInviteByTokenHash(tokenHash: string): Promise<InviteCandidate | null> {
  if (typeof tokenHash !== "string" || tokenHash.length === 0) return null;
  const row = await getBasePrismaClient().tenantInvite.findUnique({
    where: { tokenHash },
    select: {
      id: true,
      tenantId: true,
      email: true,
      status: true,
      expiresAt: true,
      roleId: true,
      tenant: { select: { name: true, slug: true, status: true } },
      role: { select: { key: true, name: true, isSystem: true, grantsAllInTenant: true } },
    },
  });
  if (!row) return null;
  const role = row.role
    ? {
        key: row.role.key,
        isSystem: row.role.isSystem,
        grantsAllInTenant: row.role.grantsAllInTenant,
      }
    : null;
  return {
    id: row.id,
    tenantId: row.tenantId,
    email: row.email,
    status: row.status as TenantInviteStatusValue,
    expiresAt: row.expiresAt,
    roleId: row.roleId ?? null,
    roleKey: row.role?.key ?? null,
    roleName: row.role?.name ?? null,
    roleAssignable: row.roleId == null ? true : roleIsAssignable(role),
    tenantName: row.tenant.name,
    tenantSlug: row.tenant.slug,
    tenantStatus: row.tenant.status as InviteCandidate["tenantStatus"],
  };
}

export interface AcceptTenantInviteInput {
  readonly inviteId: string;
  readonly tenantId: string;
  readonly roleId: string | null;
  readonly acceptedByUserId: string;
  readonly now?: Date;
  /**
   * Extra safe scalar fields merged into the acceptance AuditEvent metadata.
   * Runs through `assertMetadataWithinDbLimits`, so an oversized value fails the
   * whole transaction (used to prove atomic rollback in tests). Optional.
   */
  readonly extraAuditMetadata?: Record<string, unknown>;
}

/**
 * Atomic invite acceptance (ADR-015 §26). ONE transaction on the un-extended
 * base client (the recipient has no `TenantContext` yet — this CREATES the
 * membership one). Order: re-validate role -> single-use guard -> membership
 * create/reactivate/no-op -> role assignment (idempotent) -> mark ACCEPTED +
 * clear tokenHash -> tenant-owned `proteus.invite.accepted` AuditEvent. Any
 * failure rolls everything back.
 */
export async function acceptTenantInviteTx(
  input: AcceptTenantInviteInput,
): Promise<InviteAcceptanceResult> {
  const now = input.now ?? new Date();
  const { tenantId } = input;

  return getBasePrismaClient().$transaction(async (tx) => {
    // 1 — FAIL-CLOSED role re-validation (ADR-015 §10).
    let roleKey: string | null = null;
    if (input.roleId != null) {
      const role = await tx.role.findFirst({
        where: { id: input.roleId, tenantId },
        select: { key: true, isSystem: true, grantsAllInTenant: true },
      });
      if (!roleIsAssignable(role)) throw new InviteRoleNotAssignableError(input.roleId);
      roleKey = role!.key;
    }

    // 2 — single-use / not-expired guard (race-safe).
    const { count } = await tx.tenantInvite.updateMany({
      where: { id: input.inviteId, tenantId, status: "PENDING", expiresAt: { gt: now } },
      data: {
        status: "ACCEPTED",
        acceptedByUserId: input.acceptedByUserId,
        acceptedAt: now,
        tokenHash: null,
        ...(roleKey ? { roleKeySnapshot: roleKey } : {}),
      },
    });
    if (count === 0) throw new InviteNotAcceptableError();

    // 3 — membership create / reactivate / no-op.
    const existing = await tx.tenantMembership.findFirst({
      where: { tenantId, userId: input.acceptedByUserId },
      select: { id: true, status: true },
    });
    let membershipCreated = false;
    let membershipReactivated = false;
    let membershipAlreadyActive = false;
    if (!existing) {
      await assertMembershipActivationAllowedTx(tx, { tenantId, userId: input.acceptedByUserId });
      await tx.tenantMembership.create({
        data: { id: newId(), tenantId, userId: input.acceptedByUserId, status: "ACTIVE" },
      });
      membershipCreated = true;
    } else if (existing.status === "REVOKED") {
      await assertMembershipActivationAllowedTx(tx, { tenantId, userId: input.acceptedByUserId });
      await tx.tenantMembership.update({ where: { id: existing.id }, data: { status: "ACTIVE" } });
      membershipReactivated = true;
    } else {
      membershipAlreadyActive = true;
    }

    // 4 — initial role assignment (idempotent).
    if (input.roleId != null) {
      const already = await tx.roleAssignment.findFirst({
        where: { tenantId, userId: input.acceptedByUserId, roleId: input.roleId },
        select: { id: true },
      });
      if (!already) {
        await tx.roleAssignment.create({
          data: { id: newId(), tenantId, roleId: input.roleId, userId: input.acceptedByUserId },
        });
      }
    }

    // 5 — durable acceptance audit, in the SAME transaction.
    await writeInviteAuditTx(tx, {
      tenantId,
      event: "proteus.invite.accepted",
      outcome: "SUCCESS",
      actorId: input.acceptedByUserId,
      inviteId: input.inviteId,
      inviteEmail: "",
      metadata: {
        roleId: input.roleId ?? null,
        membershipCreated,
        membershipReactivated,
        membershipAlreadyActive,
        ...(input.extraAuditMetadata ?? {}),
      },
      now,
    });

    return {
      inviteId: input.inviteId,
      tenantId,
      roleId: input.roleId ?? null,
      membershipCreated,
      membershipReactivated,
      membershipAlreadyActive,
    };
  });
}

export interface DeclineTenantInviteInput {
  readonly inviteId: string;
  readonly tenantId: string;
  readonly declinedByUserId: string;
  readonly now?: Date;
}

/** Atomic decline (ADR-015 §20): PENDING -> DECLINED, clear tokenHash, audit. */
export async function declineTenantInviteTx(input: DeclineTenantInviteInput): Promise<void> {
  const now = input.now ?? new Date();
  const { tenantId } = input;
  await getBasePrismaClient().$transaction(async (tx) => {
    const { count } = await tx.tenantInvite.updateMany({
      where: { id: input.inviteId, tenantId, status: "PENDING", expiresAt: { gt: now } },
      data: { status: "DECLINED", declinedAt: now, tokenHash: null },
    });
    if (count === 0) throw new InviteNotDeclinableError();
    await writeInviteAuditTx(tx, {
      tenantId,
      event: "proteus.invite.declined",
      outcome: "SUCCESS",
      actorId: input.declinedByUserId,
      inviteId: input.inviteId,
      inviteEmail: "",
      metadata: {},
      now,
    });
  });
}

/**
 * OPTIONAL callable maintenance: clear `tokenHash` on PENDING invites that are
 * already past `expiresAt` for one tenant. NO scheduler, NO worker — a plain
 * function a maintenance script may call. Correctness never depends on it
 * (every usable check already ANDs `expiresAt > now`). Returns rows touched.
 */
export async function expireStaleInviteTokensTx(
  scope: TenantScope,
  opts: { now?: Date } = {},
): Promise<number> {
  assertTenantScope(scope);
  const tenantId = scope.tenantId;
  const now = opts.now ?? new Date();
  const prisma = getScopedPrismaClient();
  const { count } = await runWithTenantScope(scope, async () =>
    prisma.tenantInvite.updateMany({
      where: { tenantId, status: "PENDING", expiresAt: { lte: now }, tokenHash: { not: null } },
      data: { tokenHash: null },
    }),
  );
  return count;
}
