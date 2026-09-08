import "server-only";

/**
 * Tenant-invitation configuration for `@proteus/invites` (ADR-015 §21, §22, §37).
 * Validated once, on first read, mirroring `getStorageEnv()` / `getMailEnv()`'s
 * fail-loudly pattern. Server-only — never reaches a client bundle. No secrets.
 *
 * - `PROTEUS_INVITE_TTL_HOURS` — how long a new invite stays usable. Default 72
 *   (3 days); accepted range 1–720 (30 days). Expiry is DERIVED
 *   (`status == PENDING && expiresAt <= now()`) — there is no scheduler.
 * - `PROTEUS_INVITE_RESEND_COOLDOWN_SECONDS` — minimum gap between creating /
 *   resending an invite for the same `(tenant, email)`. Default 60; accepted
 *   range 0–3600. This is the ONLY abuse control in v1 (no rate-limit platform).
 */

export const DEFAULT_INVITE_TTL_HOURS = 72;
export const MIN_INVITE_TTL_HOURS = 1;
export const MAX_INVITE_TTL_HOURS = 720;

export const DEFAULT_INVITE_RESEND_COOLDOWN_SECONDS = 60;
export const MIN_INVITE_RESEND_COOLDOWN_SECONDS = 0;
export const MAX_INVITE_RESEND_COOLDOWN_SECONDS = 3600;

export interface InviteEnv {
  /** Time-to-live for a new invite, in hours. */
  readonly ttlHours: number;
  /** Per-`(tenant, email)` create/resend cooldown, in seconds. */
  readonly resendCooldownSeconds: number;
}

let cached: InviteEnv | undefined;

function readIntInRange(
  name: string,
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  const trimmed = raw?.trim();
  if (!trimmed) return fallback;
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed)) {
    throw new Error(`${name} is "${trimmed}", which is not an integer.`);
  }
  if (parsed < min || parsed > max) {
    throw new Error(`${name} is ${parsed}, outside the allowed range ${min}–${max}.`);
  }
  return parsed;
}

export function getInviteEnv(): InviteEnv {
  if (cached !== undefined) return cached;
  cached = {
    ttlHours: readIntInRange(
      "PROTEUS_INVITE_TTL_HOURS",
      process.env.PROTEUS_INVITE_TTL_HOURS,
      DEFAULT_INVITE_TTL_HOURS,
      MIN_INVITE_TTL_HOURS,
      MAX_INVITE_TTL_HOURS,
    ),
    resendCooldownSeconds: readIntInRange(
      "PROTEUS_INVITE_RESEND_COOLDOWN_SECONDS",
      process.env.PROTEUS_INVITE_RESEND_COOLDOWN_SECONDS,
      DEFAULT_INVITE_RESEND_COOLDOWN_SECONDS,
      MIN_INVITE_RESEND_COOLDOWN_SECONDS,
      MAX_INVITE_RESEND_COOLDOWN_SECONDS,
    ),
  };
  return cached;
}

/** Test hook — clears the cache so a test can set different env values. */
export function resetInviteEnvForTest(): void {
  cached = undefined;
}
