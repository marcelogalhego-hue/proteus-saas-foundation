import {
  emitAuditEvent,
  findActiveMembership,
  findTenantById,
  getPlatformAdminEligibility,
  isEligiblePlatformAdmin,
  isValidUuid,
  listActiveMembershipTenantIds,
} from "@proteus/database/tenancy";

import { buildTenantContext, type TenantContext } from "./context.js";
import type { TenantDenyReason } from "./reason-codes.js";

/**
 * Tenant resolution CORE (ADR-003, ADR-011 §18). Fail-closed: every failure
 * returns a stable deny reason and a safe audit event; there is no partial
 * context and no fallback to another tenant after a candidate fails.
 *
 * This module is deliberately free of any `@proteus/auth` / `next` import so
 * its whole pipeline is unit-testable under `node --test`. The thin HTTP
 * wrapper that establishes the authenticated actor from request `Headers`
 * lives in `./http.ts`.
 *
 * Platform Admin Semantics v1: the one exception to "an ACTIVE TenantMembership
 * links this actor to the tenant" is the installation's single Platform Admin,
 * verified live (via `@proteus/database/tenancy`'s `getPlatformAdminEligibility`
 * / `isEligiblePlatformAdmin` — the same predicate `@proteus/access` consults
 * for the RBAC side of this override) to currently have 2FA enabled. A tenant
 * must still exist and be ACTIVE either way — the override never reaches an
 * inactive tenant in v1. The tenant STILL must be explicitly selected by id
 * for a Platform Admin with no real memberships: they are never a candidate
 * for the no-selector sole-membership auto-resolve below.
 */

/** The first-party cookie carrying the active-tenant CANDIDATE (ADR-011 §3). */
export const ACTIVE_TENANT_COOKIE_NAME = "proteus_active_tenant";

export type TenantResolution =
  | { readonly ok: true; readonly context: TenantContext }
  | { readonly ok: false; readonly reason: TenantDenyReason };

export interface TenantSelector {
  /** Explicit candidate tenant id (opaque UUID). Revalidated, never trusted alone. */
  readonly tenantId?: string;
}

type DenyAudit = {
  actorUserId?: string;
  tenantId?: string;
  candidatePresent?: boolean;
  detail?: Record<string, string | number | boolean | null>;
};

function deny(reason: TenantDenyReason, audit: DenyAudit): { ok: false; reason: TenantDenyReason } {
  emitAuditEvent({
    type: "tenant.resolution",
    outcome: reason === "RESOLUTION_ERROR" ? "error" : "deny",
    reasonCode: reason,
    ...(audit.actorUserId ? { actor: { kind: "user", id: audit.actorUserId } } : {}),
    ...(audit.tenantId ? { tenantId: audit.tenantId } : {}),
    detail: { candidatePresent: audit.candidatePresent ?? false, ...(audit.detail ?? {}) },
  });
  return { ok: false, reason };
}

/**
 * Core resolver — transport-agnostic. Takes an already-authenticated actor
 * identity plus an optional explicit selector. Kept free of `Headers` so future
 * non-HTTP callers (background jobs, service-to-service) can reuse it — those
 * siblings are NOT built in v1.
 */
export async function resolveTenantContextForActor(
  actor: { readonly userId: string },
  selector?: TenantSelector,
): Promise<TenantResolution> {
  try {
    // Step 2 — candidate tenant selection.
    const rawCandidate = selector?.tenantId?.trim();
    let candidateTenantId: string;
    let candidatePresent = false;

    if (rawCandidate) {
      candidatePresent = true;
      if (!isValidUuid(rawCandidate)) {
        return deny("INVALID_TENANT_SELECTOR", { actorUserId: actor.userId, candidatePresent: true });
      }
      candidateTenantId = rawCandidate;
    } else {
      const active = await listActiveMembershipTenantIds(actor.userId);
      if (active.length === 0) {
        return deny("NO_TENANT_MEMBERSHIP", { actorUserId: actor.userId });
      }
      if (active.length > 1) {
        return deny("TENANT_SELECTION_REQUIRED", {
          actorUserId: actor.userId,
          detail: { membershipCount: active.length },
        });
      }
      // Exactly one ACTIVE membership and no selector -> deterministic
      // auto-resolve (approved). Still fully validated below.
      candidateTenantId = active[0]!;
    }

    // Steps 3-4 — tenant exists and is ACTIVE.
    const tenant = await findTenantById(candidateTenantId);
    if (!tenant) {
      return deny("TENANT_NOT_FOUND", { actorUserId: actor.userId, candidatePresent });
    }
    if (tenant.status !== "ACTIVE") {
      return deny("TENANT_INACTIVE", {
        actorUserId: actor.userId,
        tenantId: tenant.id,
        candidatePresent,
        detail: { tenantStatus: tenant.status },
      });
    }

    // Step 5 — an ACTIVE membership links this actor to the tenant, UNLESS
    // this actor is the installation's (2FA-verified) Platform Admin, who
    // never needs one (Platform Admin Semantics v1 — global superuser,
    // independent of TenantMembership).
    const membership = await findActiveMembership(tenant.id, actor.userId);
    if (!membership) {
      const eligibility = await getPlatformAdminEligibility();
      if (!isEligiblePlatformAdmin(eligibility, actor.userId)) {
        return deny("NOT_A_TENANT_MEMBER", {
          actorUserId: actor.userId,
          tenantId: tenant.id,
          candidatePresent,
        });
      }
    }

    // Step 7 — mint the immutable context.
    const context = buildTenantContext({ tenant, actor, membership: membership ?? null });
    emitAuditEvent({
      type: "tenant.resolution",
      outcome: "ok",
      actor: { kind: "user", id: actor.userId },
      tenantId: tenant.id,
      detail: { candidatePresent, autoResolved: !candidatePresent, accessBasis: context.accessBasis },
    });
    return { ok: true, context };
  } catch (error) {
    return deny("RESOLUTION_ERROR", {
      actorUserId: actor.userId,
      detail: { error: error instanceof Error ? error.name : "unknown" },
    });
  }
}

/**
 * Resolution for an HTTP-shaped request without importing `@proteus/auth`:
 * the caller passes the already-established actor (`null` when unauthenticated)
 * and the raw `Cookie` header. `./http.ts` is the wrapper that plugs the Better
 * Auth facade in.
 */
export async function resolveTenantContextForRequest(input: {
  actor: { readonly userId: string } | null;
  cookieHeader: string | null;
  selector?: TenantSelector;
}): Promise<TenantResolution> {
  if (!input.actor) {
    emitAuditEvent({
      type: "tenant.resolution",
      outcome: "deny",
      reasonCode: "NOT_AUTHENTICATED",
      detail: { candidatePresent: false },
    });
    return { ok: false, reason: "NOT_AUTHENTICATED" };
  }
  const candidate =
    input.selector?.tenantId ?? readActiveTenantCandidate(input.cookieHeader);
  return resolveTenantContextForActor(
    { userId: input.actor.userId },
    candidate ? { tenantId: candidate } : undefined,
  );
}

/** Reads the `proteus_active_tenant` candidate from a raw `Cookie` header or `Headers`. */
export function readActiveTenantCandidate(source: string | Headers | null): string | undefined {
  const raw = typeof source === "string" ? source : (source?.get("cookie") ?? null);
  if (!raw) return undefined;
  for (const part of raw.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === ACTIVE_TENANT_COOKIE_NAME) {
      const value = part.slice(eq + 1).trim();
      try {
        return decodeURIComponent(value);
      } catch {
        return value;
      }
    }
  }
  return undefined;
}

/**
 * Validates that `actor` may SELECT `tenantId` as its active tenant — the check
 * the server-side tenant-selection operation runs before writing the
 * `proteus_active_tenant` cookie (ADR-011 §3). Same steps 3-5 as resolution; it
 * does NOT mint a `TenantContext` (the cookie writer only needs a yes/no plus
 * the canonical id).
 */
export async function validateTenantSelection(input: {
  actor: { readonly userId: string };
  tenantId: string;
}): Promise<
  | { readonly ok: true; readonly tenantId: string }
  | { readonly ok: false; readonly reason: TenantDenyReason }
> {
  const { actor } = input;
  try {
    const candidate = input.tenantId?.trim();
    if (!candidate || !isValidUuid(candidate)) {
      return deny("INVALID_TENANT_SELECTOR", { actorUserId: actor.userId, candidatePresent: true });
    }
    const tenant = await findTenantById(candidate);
    if (!tenant) {
      return deny("TENANT_NOT_FOUND", { actorUserId: actor.userId, candidatePresent: true });
    }
    if (tenant.status !== "ACTIVE") {
      return deny("TENANT_INACTIVE", {
        actorUserId: actor.userId,
        tenantId: tenant.id,
        candidatePresent: true,
        detail: { tenantStatus: tenant.status },
      });
    }
    const membership = await findActiveMembership(tenant.id, actor.userId);
    if (!membership) {
      const eligibility = await getPlatformAdminEligibility();
      if (!isEligiblePlatformAdmin(eligibility, actor.userId)) {
        return deny("NOT_A_TENANT_MEMBER", {
          actorUserId: actor.userId,
          tenantId: tenant.id,
          candidatePresent: true,
        });
      }
    }
    emitAuditEvent({
      type: "tenant.selection",
      outcome: "ok",
      actor: { kind: "user", id: actor.userId },
      tenantId: tenant.id,
      detail: { accessBasis: membership ? "TENANT_MEMBERSHIP" : "PLATFORM_ADMIN_OVERRIDE" },
    });
    return { ok: true, tenantId: tenant.id };
  } catch (error) {
    return deny("RESOLUTION_ERROR", {
      actorUserId: actor.userId,
      detail: { error: error instanceof Error ? error.name : "unknown" },
    });
  }
}
