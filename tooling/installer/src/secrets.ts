import { randomBytes } from "node:crypto";

/**
 * Secret generation (ADR-016 §13, §15). Every generated value is base64url —
 * URL-safe (`[A-Za-z0-9_-]`), so it needs no `DATABASE_URL` percent-encoding and
 * no SQL string-literal escaping. Generated values are NEVER printed.
 */

/** `BETTER_AUTH_SECRET` — 48 random bytes -> 64 base64url chars (~384 bits). */
export function generateBetterAuthSecret(): string {
  return randomBytes(48).toString("base64url");
}

/** App-DB role password (Mode A) — 24 random bytes -> 32 base64url chars (~192 bits). */
export function generateDbPassword(): string {
  return randomBytes(24).toString("base64url");
}

/** A correlation id for the install run's `SystemOperationContext`. */
export function newCorrelationId(): string {
  return `install-${Date.now().toString(36)}-${randomBytes(6).toString("hex")}`;
}
