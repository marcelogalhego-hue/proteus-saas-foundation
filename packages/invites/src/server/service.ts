import type { AuthenticatedActor } from "@proteus/auth";
import {
  acceptTenantInviteTx,
  createTenantInviteRepository,
  declineTenantInviteTx,
  InviteNotAcceptableError,
  InviteNotDeclinableError,
  InviteRoleNotAssignableError,
  resolveInviteByTokenHash,
  SingleTenantScopeViolationError,
  type TenantInviteRow,
} from "@proteus/database/invites";
import {
  assertUserProvisioningAllowed,
  PlatformAdminSetupRequiredError,
} from "@proteus/database/installation-readiness";
import type { TenantContext } from "@proteus/tenancy";

import { emailsMatch, inviteEmailOriginal, normalizeInviteEmail } from "../email.js";
import { InviteError } from "../reasons.js";
import type {
  CreatedInvite,
  CreateInviteInput,
  InviteAcceptance,
  InviteListFilter,
  InviteListPage,
  InviteListResult,
  ResolvedInvite,
  TenantInviteView,
} from "../types.js";
import { generateInviteToken, hashInviteToken } from "./token.js";

/**
 * The Invites service (ADR-015 §3). One construction; TTL / cooldown / clock can
 * be injected (defaulting to `@proteus/config/server`'s `getInviteEnv()` and the
 * real clock), which keeps every operation testable without env or wall-clock
 * dependence.
 *
 * Admin operations take a `TenantContext` (the application has already composed
 * `requirePermission("proteus.invite.write" | ".read")` — `@proteus/invites`
 * does NOT import `@proteus/access`). `acceptInvite` / `declineInvite` are the
 * pre-membership path: they take an already-resolved `AuthenticatedActor`
 * (`@proteus/auth` is a TYPE-ONLY dependency — the app calls `getAuthenticatedActor`).
 */
export interface InviteServiceDeps {
  /** Overrides `getInviteEnv().ttlHours`. */
  ttlHours?: number;
  /** Overrides `getInviteEnv().resendCooldownSeconds`. */
  resendCooldownSeconds?: number;
  /** Overrides the wall clock (tests). */
  now?: () => Date;
}

export interface InviteService {
  createInvite(tenant: TenantContext, input: CreateInviteInput): Promise<CreatedInvite>;
  listInvites(
    tenant: TenantContext,
    filter?: InviteListFilter,
    page?: InviteListPage,
  ): Promise<InviteListResult>;
  getInvite(tenant: TenantContext, inviteId: string): Promise<TenantInviteView | null>;
  revokeInvite(tenant: TenantContext, inviteId: string): Promise<void>;
  resendInvite(tenant: TenantContext, inviteId: string): Promise<CreatedInvite>;
  resolveInvite(rawToken: string): Promise<ResolvedInvite>;
  acceptInvite(input: { rawToken: string; actor: AuthenticatedActor | null }): Promise<InviteAcceptance>;
  declineInvite(input: { rawToken: string; actor: AuthenticatedActor | null }): Promise<void>;
}

const HOUR_MS = 3_600_000;

export function createInviteService(deps: InviteServiceDeps = {}): InviteService {
  const clock = (): Date => deps.now?.() ?? new Date();

  async function resolveConfig(): Promise<{ ttlHours: number; cooldownSeconds: number }> {
    if (deps.ttlHours != null && deps.resendCooldownSeconds != null) {
      return { ttlHours: deps.ttlHours, cooldownSeconds: deps.resendCooldownSeconds };
    }
    const { getInviteEnv } = await import("@proteus/config/server");
    const env = getInviteEnv();
    return {
      ttlHours: deps.ttlHours ?? env.ttlHours,
      cooldownSeconds: deps.resendCooldownSeconds ?? env.resendCooldownSeconds,
    };
  }

  function toView(row: TenantInviteRow, now: Date): TenantInviteView {
    return {
      id: row.id,
      tenantId: row.tenantId,
      email: row.email,
      emailOriginal: row.emailOriginal,
      status: row.status,
      isExpired: row.status === "PENDING" && row.expiresAt.getTime() <= now.getTime(),
      roleId: row.roleId,
      roleKey: row.roleKeySnapshot,
      expiresAt: row.expiresAt,
      invitedByUserId: row.invitedByUserId,
      acceptedByUserId: row.acceptedByUserId,
      acceptedAt: row.acceptedAt,
      declinedAt: row.declinedAt,
      revokedByUserId: row.revokedByUserId,
      revokedAt: row.revokedAt,
      createdAt: row.createdAt,
    };
  }

  async function assertNotTooSoon(
    repo: ReturnType<typeof createTenantInviteRepository>,
    email: string,
    now: Date,
    cooldownSeconds: number,
  ): Promise<void> {
    if (cooldownSeconds <= 0) return;
    const recent = await repo.findRecentForEmail(email);
    if (recent && now.getTime() - recent.createdAt.getTime() < cooldownSeconds * 1000) {
      throw new InviteError("INVITE_RESEND_TOO_SOON");
    }
  }

  async function issueInvite(
    tenant: TenantContext,
    args: { email: string; emailOriginal: string; roleId: string | null },
  ): Promise<CreatedInvite> {
    const now = clock();
    const { ttlHours, cooldownSeconds } = await resolveConfig();
    const repo = createTenantInviteRepository(tenant);
    await assertNotTooSoon(repo, args.email, now, cooldownSeconds);
    const { raw, hash } = generateInviteToken();
    const expiresAt = new Date(now.getTime() + ttlHours * HOUR_MS);
    let row: TenantInviteRow;
    try {
      row = await repo.create({
        email: args.email,
        emailOriginal: args.emailOriginal,
        tokenHash: hash,
        roleId: args.roleId,
        expiresAt,
        invitedByUserId: tenant.actor.userId,
        actorUserId: tenant.actor.userId,
        now,
      });
    } catch (err) {
      if (err instanceof InviteRoleNotAssignableError) {
        throw new InviteError("INVITE_ROLE_NOT_ASSIGNABLE", { cause: err });
      }
      throw err;
    }
    return { invite: toView(row, now), tenantName: await repo.getTenantDisplayName(), rawToken: raw };
  }

  function gateActor(actor: AuthenticatedActor | null, invitedEmail: string): AuthenticatedActor {
    if (!actor || !actor.user) throw new InviteError("AUTH_REQUIRED");
    if (!actor.user.emailVerified) throw new InviteError("EMAIL_NOT_VERIFIED");
    if (!emailsMatch(actor.user.email, invitedEmail)) throw new InviteError("INVITE_EMAIL_MISMATCH");
    return actor;
  }

  return {
    async createInvite(tenant, input) {
      // Platform Admin Bootstrap Gate v1 (ADR-027): before the installation
      // has a Platform Admin, no invitation may introduce another User. The
      // shared predicate is the SAME one `@proteus/auth` gates signup/OAuth
      // registration with — checked here first, before any tenant-scoped
      // read/write, so a not-ready installation never issues a token at all.
      try {
        await assertUserProvisioningAllowed();
      } catch (err) {
        if (err instanceof PlatformAdminSetupRequiredError) {
          throw new InviteError("PLATFORM_ADMIN_SETUP_REQUIRED", { cause: err });
        }
        throw err;
      }
      const now = clock();
      const email = normalizeInviteEmail(input.email);
      const emailOriginal = inviteEmailOriginal(input.email);
      const repo = createTenantInviteRepository(tenant);
      const { cooldownSeconds } = await resolveConfig();
      await assertNotTooSoon(repo, email, now, cooldownSeconds);
      if (await repo.emailIsActiveMember(email)) {
        throw new InviteError("ALREADY_ACTIVE_MEMBER");
      }
      return issueInvite(tenant, { email, emailOriginal, roleId: input.roleId ?? null });
    },

    async listInvites(tenant, filter = {}, page = {}) {
      const now = clock();
      const repo = createTenantInviteRepository(tenant);
      const { rows, nextCursor } = await repo.list(
        { status: filter.status, activeOnly: filter.activeOnly },
        { cursor: page.cursor, limit: page.limit },
      );
      return { invites: rows.map((r) => toView(r, now)), nextCursor };
    },

    async getInvite(tenant, inviteId) {
      const now = clock();
      const row = await createTenantInviteRepository(tenant).getById(inviteId);
      return row ? toView(row, now) : null;
    },

    async revokeInvite(tenant, inviteId) {
      const repo = createTenantInviteRepository(tenant);
      const existing = await repo.getById(inviteId);
      if (!existing) throw new InviteError("INVITE_NOT_FOUND");
      if (existing.status !== "PENDING") throw new InviteError("INVITE_NOT_REVOCABLE");
      const affected = await repo.revoke({
        inviteId,
        actorUserId: tenant.actor.userId,
        now: clock(),
      });
      if (affected === 0) throw new InviteError("INVITE_NOT_REVOCABLE");
    },

    async resendInvite(tenant, inviteId) {
      const repo = createTenantInviteRepository(tenant);
      const existing = await repo.getById(inviteId);
      if (!existing) throw new InviteError("INVITE_NOT_FOUND");
      if (existing.status !== "PENDING") throw new InviteError("INVITE_NOT_REVOCABLE");
      // issueInvite re-checks the cooldown and (via repo.create) supersedes the
      // existing PENDING row, clearing its tokenHash so the old token dies.
      return issueInvite(tenant, {
        email: existing.email,
        emailOriginal: existing.emailOriginal,
        roleId: existing.roleId,
      });
    },

    async resolveInvite(rawToken) {
      const now = clock();
      const cand = await resolveInviteByTokenHash(hashInviteToken(rawToken));
      if (!cand || cand.status !== "PENDING" || cand.expiresAt.getTime() <= now.getTime()) {
        return { usable: false };
      }
      return {
        usable: true,
        tenantName: cand.tenantName,
        tenantSlug: cand.tenantSlug,
        invitedEmail: cand.email,
        roleName: cand.roleName,
        expiresAt: cand.expiresAt,
      };
    },

    async acceptInvite({ rawToken, actor }) {
      const now = clock();
      const cand = await resolveInviteByTokenHash(hashInviteToken(rawToken));
      if (!cand || cand.status !== "PENDING" || cand.expiresAt.getTime() <= now.getTime()) {
        throw new InviteError("INVITE_NOT_FOUND_OR_EXPIRED");
      }
      const gated = gateActor(actor, cand.email);
      if (cand.tenantStatus !== "ACTIVE") throw new InviteError("TENANT_NOT_AVAILABLE");
      if (cand.roleId != null && !cand.roleAssignable) {
        throw new InviteError("INVITE_ROLE_NOT_ASSIGNABLE");
      }
      try {
        const res = await acceptTenantInviteTx({
          inviteId: cand.id,
          tenantId: cand.tenantId,
          roleId: cand.roleId,
          acceptedByUserId: gated.user.id,
          now,
        });
        return {
          tenantId: res.tenantId,
          roleId: res.roleId,
          membershipCreated: res.membershipCreated,
          membershipReactivated: res.membershipReactivated,
          membershipAlreadyActive: res.membershipAlreadyActive,
        };
      } catch (err) {
        if (err instanceof InviteError) throw err;
        if (err instanceof InviteRoleNotAssignableError) {
          throw new InviteError("INVITE_ROLE_NOT_ASSIGNABLE", { cause: err });
        }
        if (err instanceof InviteNotAcceptableError) {
          throw new InviteError("INVITE_NOT_FOUND_OR_EXPIRED", { cause: err });
        }
        if (err instanceof SingleTenantScopeViolationError) {
          throw new InviteError("SINGLE_TENANT_SCOPE_VIOLATION", { cause: err });
        }
        throw new InviteError("ACCEPTANCE_ERROR", { cause: err });
      }
    },

    async declineInvite({ rawToken, actor }) {
      const now = clock();
      const cand = await resolveInviteByTokenHash(hashInviteToken(rawToken));
      if (!cand || cand.status !== "PENDING" || cand.expiresAt.getTime() <= now.getTime()) {
        throw new InviteError("INVITE_NOT_FOUND_OR_EXPIRED");
      }
      const gated = gateActor(actor, cand.email);
      try {
        await declineTenantInviteTx({
          inviteId: cand.id,
          tenantId: cand.tenantId,
          declinedByUserId: gated.user.id,
          now,
        });
      } catch (err) {
        if (err instanceof InviteNotDeclinableError) {
          throw new InviteError("INVITE_NOT_FOUND_OR_EXPIRED", { cause: err });
        }
        throw new InviteError("ACCEPTANCE_ERROR", { cause: err });
      }
    },
  };
}
