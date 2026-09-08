import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Invite token generation and hashing (ADR-015 §5).
 *
 *  - The raw token is 32 cryptographically random bytes (256 bits) as base64url
 *    (43 chars). It is returned ONCE, in memory, and NEVER stored / logged /
 *    audited.
 *  - Only `sha256(rawToken)` (lowercase hex) is persisted, in
 *    `TenantInvite.tokenHash`, and it is cleared to NULL on every terminal
 *    state.
 *  - No JWT — Proteus uses revocable server-side state.
 *
 * `src/server/*` deliberately avoids a transitive `server-only` import so
 * `node:test` can load this module directly (same split as the other
 * foundation packages).
 */

export const INVITE_TOKEN_BYTES = 32;

export function generateInviteToken(): { raw: string; hash: string } {
  const raw = randomBytes(INVITE_TOKEN_BYTES).toString("base64url");
  return { raw, hash: hashInviteToken(raw) };
}

export function hashInviteToken(raw: string): string {
  return createHash("sha256").update(raw, "utf8").digest("hex");
}

/** Constant-time hex-digest comparison, for any in-memory check. */
export function inviteHashesEqual(a: string, b: string): boolean {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
}
