"use server";

import { cookies, headers } from "next/headers";

import { getAuthenticatedActor } from "@proteus/auth/server";
import {
  ACTIVE_TENANT_COOKIE_NAME,
  validateTenantSelection,
  type TenantDenyReason,
} from "@proteus/tenancy";

const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

/**
 * The Proteus server-side tenant-selection operation (ADR-011 §3). This is the
 * ONLY place `apps/web` writes the first-party `proteus_active_tenant` cookie.
 *
 * It never trusts the value it's about to store: it re-establishes the
 * authenticated actor, then runs `validateTenantSelection` (tenant exists ->
 * tenant ACTIVE -> actor has an ACTIVE membership). The cookie is only written
 * on success, and it remains a CANDIDATE — every subsequent request still
 * revalidates it in `resolveTenantContext`, so a stale/forged cookie fails
 * closed.
 *
 * There is no tenant switcher UI in v1; this action is the seam a future one
 * (and a future route/subdomain selector) will build on.
 */
export async function selectTenant(
  tenantId: string,
): Promise<{ ok: true } | { ok: false; reason: TenantDenyReason }> {
  const actor = await getAuthenticatedActor(await headers());
  if (!actor) {
    return { ok: false, reason: "NOT_AUTHENTICATED" };
  }

  const result = await validateTenantSelection({
    actor: { userId: actor.user.id },
    tenantId,
  });
  if (!result.ok) {
    return result;
  }

  const cookieStore = await cookies();
  cookieStore.set(ACTIVE_TENANT_COOKIE_NAME, result.tenantId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: ONE_YEAR_SECONDS,
  });

  return { ok: true };
}
