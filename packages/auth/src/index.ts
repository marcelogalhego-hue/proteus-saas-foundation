/**
 * Better Auth boundary (ADR-004). This module is the ONLY part of
 * `@proteus/auth` safe to import from anywhere — server, client, or a
 * shared package — because it contains nothing but plain data contracts:
 * no Better Auth import, no secret, no database access, no React.
 *
 * These types describe authentication/identity only. They intentionally
 * carry no Tenant, permission, application role, or entitlement — those
 * belong to `packages/tenancy` and `packages/access` and must never be
 * added here (ADR-002, ADR-005).
 */

/** A Better-Auth-owned user's identity fields, mapped to Proteus's own shape. */
export interface AuthUser {
  id: string;
  email: string;
  emailVerified: boolean;
  name: string | null;
  image: string | null;
  /** Whether TOTP two-factor is enabled and confirmed for this user. */
  twoFactorEnabled: boolean;
}

/** A Better-Auth-owned session's identity fields, mapped to Proteus's own shape. */
export interface AuthSession {
  id: string;
  userId: string;
  expiresAt: Date;
}

/** The authenticated actor for the current request: who, and via which session. */
export interface AuthenticatedActor {
  user: AuthUser;
  session: AuthSession;
}
