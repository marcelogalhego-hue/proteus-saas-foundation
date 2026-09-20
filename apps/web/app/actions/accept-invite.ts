"use server";

import { headers } from "next/headers";

import { getAuthenticatedActor } from "@proteus/auth/server";
import { createInviteService } from "@proteus/invites/server";
import { InviteError, type InviteReason } from "@proteus/invites";
import { selectTenant } from "@/app/actions/select-tenant";

const invites = createInviteService();

const MAX_TOKEN_LENGTH = 200;

export type AcceptTenantInviteActionResult =
  | { ok: true; destination: string }
  | { ok: false; reason: InviteReason };

/**
 * Tenant invitation acceptance (ADR-028, refining ADR-015) — the web edge of
 * the EXISTING `@proteus/invites` acceptance path; nothing is reimplemented.
 *
 * The actor is re-established server-side from the session (never a client
 * value) and handed to `acceptInvite`, which is what enforces the verified-
 * email identity gate (`AUTH_REQUIRED` / `EMAIL_NOT_VERIFIED` /
 * `INVITE_EMAIL_MISMATCH`), the single-use guard, the SINGLE_TENANT scope
 * check, and the ONE atomic transaction that creates/reactivates the
 * tenant membership (+ the invite's optional initial role). This action
 * creates nothing else — no Product-domain state.
 *
 * On success the newly-joined tenant becomes the active tenant, through the
 * existing validated `selectTenant` seam (it re-checks the membership that
 * was just committed; the cookie remains only a candidate, revalidated on
 * every request).
 */
export async function acceptTenantInviteAction(
  rawToken: string,
): Promise<AcceptTenantInviteActionResult> {
  if (typeof rawToken !== "string" || rawToken.length === 0 || rawToken.length > MAX_TOKEN_LENGTH) {
    return { ok: false, reason: "INVITE_NOT_FOUND_OR_EXPIRED" };
  }

  const actor = await getAuthenticatedActor(await headers());
  if (!actor) return { ok: false, reason: "AUTH_REQUIRED" };

  let tenantId: string;
  try {
    ({ tenantId } = await invites.acceptInvite({ rawToken, actor }));
  } catch (err) {
    if (err instanceof InviteError) return { ok: false, reason: err.reason };
    throw err;
  }

  // Best-effort: membership already exists; if selection somehow fails the
  // resolver's own rules (single membership → implicit) still apply.
  await selectTenant(tenantId);

  return { ok: true, destination: "/" };
}
