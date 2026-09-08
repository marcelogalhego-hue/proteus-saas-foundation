/**
 * Invite email normalization (ADR-015 §6). Deterministic and provider-neutral:
 *
 *   trim  ->  Unicode NFC  ->  lowercase
 *
 * NO provider-specific canonicalization — no Gmail dot stripping, no
 * plus-address removal (surprising and provider-coupled). IDN / UTS-46 domain
 * handling is intentionally NOT done in v1 (documented limitation; a future
 * hardening can add it).
 *
 * The normalized value is the authoritative one: it is what is stored in
 * `TenantInvite.email`, what the "one live invite per (tenant, email)" rule
 * keys on, and what the acceptance identity check compares the authenticated
 * user's verified email against. `emailOriginal` (the trimmed raw input) is
 * display-only and is never used for uniqueness or identity binding.
 */

export function normalizeInviteEmail(input: string): string {
  return input.trim().normalize("NFC").toLowerCase();
}

/** The trimmed raw address, kept for display only. */
export function inviteEmailOriginal(input: string): string {
  return input.trim();
}

/**
 * True iff `candidateEmail` (already normalized, e.g. from a resolved invite)
 * equals the normalization of `authenticatedEmail`. Possession of the invite
 * URL is never sufficient — this binds acceptance to a verified matching inbox.
 */
export function emailsMatch(authenticatedEmail: string, normalizedInviteEmail: string): boolean {
  return normalizeInviteEmail(authenticatedEmail) === normalizedInviteEmail;
}

const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** A minimal shape guard — full deliverability is not Proteus's concern. */
export function looksLikeEmail(value: string): boolean {
  return EMAIL_SHAPE.test(value.trim());
}
