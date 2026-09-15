"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";

import { getAuthenticatedActor } from "@proteus/auth/server";
import { resolveTenantContext } from "@proteus/tenancy";
import { getAuthEnv } from "@proteus/config/server";
import { DEFAULT_LOCALE, isSupportedLocale } from "@proteus/config";
import { createInviteService } from "@proteus/invites/server";
import { buildInviteEmailContent, InviteError, type InviteReason } from "@proteus/invites";
import { sendMail, renderTransactionalEmail } from "@proteus/mail/server";
import { AccessDeniedError, type AccessDenyReason } from "@proteus/access";
import type { TenantDenyReason } from "@proteus/tenancy";
import { requirePermission } from "@/lib/permissions";

const invites = createInviteService();

/**
 * Tenant Administration — Members & Invitations, first slice. Both actions
 * below independently re-establish the actor + `TenantContext` and call
 * `requirePermission("proteus.invite.write")` themselves — never trust a
 * hidden/disabled UI control as the enforcement (the page also hides the
 * "Invite member" affordance when the actor lacks it, but that is UX only).
 *
 * A stable string code is returned on failure (never a raw Error/stack) so
 * the client can show a translated message; nothing here reveals invite
 * token material or leaks tenant-membership existence beyond what the
 * caller — already inside this tenant's admin surface — is entitled to see.
 */
export type TenantInviteActionResult =
  | { ok: true; emailDelivered: true }
  /**
   * `createInvite` committed (a real, valid, PENDING invite exists) but
   * `sendMail` itself threw — a DB write and a network/SMTP call are never
   * atomic, so this is an expected outcome, not a bug (see
   * `packages/invites/AGENTS.md`: "SMTP is not atomic with the DB... the
   * invite stays PENDING and valid"). Recovery within THIS UI slice cannot
   * be an immediate "Resend" click: `resendInvite` shares `createInvite`'s
   * own per-(tenant,email) cooldown (`assertNotTooSoon`, keyed off the most
   * recent invite row for that address regardless of status — even
   * revoking first doesn't reset it), so a same-tenant retry within
   * `PROTEUS_INVITE_RESEND_COOLDOWN_SECONDS` (default 60s) would just be
   * denied with `INVITE_RESEND_TOO_SOON`. The invite's `acceptUrl` is
   * already in hand at this point (the one and only time the raw token is
   * ever available — ADR-015), so handing it back here, once, is the
   * narrowest safe recovery: the admin can share it directly, with no wait
   * and no risk of the package's dedupe ever blocking it. After the
   * cooldown elapses, inviting the same address again from this same UI
   * also works unmodified (a fresh `createInvite` call supersedes the
   * undelivered PENDING row) — no code change needed for that path.
   */
  | { ok: true; emailDelivered: false; acceptUrl: string }
  | { ok: false; reason: "AUTH_REQUIRED" | TenantDenyReason | AccessDenyReason | InviteReason };

/** Revocation never touches mail — a plain ok/fail result. */
export type RevokeTenantInviteActionResult =
  | { ok: true }
  | { ok: false; reason: "AUTH_REQUIRED" | TenantDenyReason | AccessDenyReason | InviteReason };

export async function createTenantInviteAction(email: string): Promise<TenantInviteActionResult> {
  const headerList = await headers();
  const actor = await getAuthenticatedActor(headerList);
  if (!actor) return { ok: false, reason: "AUTH_REQUIRED" };

  const resolution = await resolveTenantContext(headerList);
  if (!resolution.ok) return { ok: false, reason: resolution.reason };
  const tenant = resolution.context;

  try {
    await requirePermission({ actor, tenant, permission: "proteus.invite.write" });
  } catch (err) {
    if (err instanceof AccessDeniedError) return { ok: false, reason: err.reason };
    throw err;
  }

  let acceptUrl: string;
  try {
    const { invite, rawToken } = await invites.createInvite(tenant, { email });
    const { baseUrl } = getAuthEnv();
    acceptUrl = `${baseUrl}/invite/${rawToken}`;

    try {
      const rawLocale = await getLocale();
      const locale = isSupportedLocale(rawLocale) ? rawLocale : DEFAULT_LOCALE;
      const content = buildInviteEmailContent({
        locale,
        // TenantContext carries no display name (only `tenantSlug`, meant
        // for logs/URLs) — using the slug here is a known, narrow cosmetic
        // gap, not a missing capability; closing it would mean adding a
        // `name` field to `TenantContext` itself, out of scope for this
        // slice.
        tenantName: tenant.tenantSlug,
        inviterName: actor.user.name ?? undefined,
        acceptUrl,
        expiresAt: invite.expiresAt,
      });
      const { text, html } = renderTransactionalEmail(content);
      await sendMail({ to: invite.email, subject: content.subject, text, html });
    } catch {
      // The invite itself is already committed and valid — only the email
      // side effect failed. Never lose that: hand the accept link back
      // instead of throwing it away (see the type's doc comment above for
      // why this, not a "Resend" retry, is the safe recovery path here).
      revalidatePath("/workspace/members");
      return { ok: true, emailDelivered: false, acceptUrl };
    }
  } catch (err) {
    if (err instanceof InviteError) return { ok: false, reason: err.reason };
    throw err;
  }

  revalidatePath("/workspace/members");
  return { ok: true, emailDelivered: true };
}

export async function revokeTenantInviteAction(inviteId: string): Promise<RevokeTenantInviteActionResult> {
  const headerList = await headers();
  const actor = await getAuthenticatedActor(headerList);
  if (!actor) return { ok: false, reason: "AUTH_REQUIRED" };

  const resolution = await resolveTenantContext(headerList);
  if (!resolution.ok) return { ok: false, reason: resolution.reason };
  const tenant = resolution.context;

  try {
    await requirePermission({ actor, tenant, permission: "proteus.invite.write" });
  } catch (err) {
    if (err instanceof AccessDeniedError) return { ok: false, reason: err.reason };
    throw err;
  }

  try {
    await invites.revokeInvite(tenant, inviteId);
  } catch (err) {
    if (err instanceof InviteError) return { ok: false, reason: err.reason };
    throw err;
  }

  revalidatePath("/workspace/members");
  return { ok: true };
}
