import "server-only";

import { normalizeAuthOrigin } from "../auth-origin.js";

/**
 * The minimal environment Better Auth needs to construct its server config
 * (`packages/auth/src/server/auth.ts`). Validated once, on first read, so a
 * missing variable fails loudly at startup instead of surfacing as an
 * unrelated error deep inside Better Auth or Prisma.
 *
 * Only the variables this stage of the Auth Foundation actually needs are
 * validated here — see AGENTS.md's "validate only what the task needs".
 * `DATABASE_URL` is deliberately not read here: Prisma resolves it itself
 * from `packages/database`'s own `datasource.url = env("DATABASE_URL")`,
 * so re-reading and re-passing it here would be a second, divergent source
 * of truth for the same value.
 */

export interface AuthEnv {
  /** Secret Better Auth uses to sign sessions/tokens. Server-only, never sent to the client. */
  secret: string;
  /** The base URL Better Auth issues callback/redirect URLs against. */
  baseUrl: string;
  /**
   * The normalized origin of `baseUrl` (`normalizeAuthOrigin`) — the exact
   * form to put in Better Auth's `trustedOrigins`, not the raw `baseUrl`.
   */
  origin: string;
}

let cached: AuthEnv | undefined;

export function getAuthEnv(): AuthEnv {
  if (cached) return cached;

  const secret = process.env.BETTER_AUTH_SECRET;
  const baseUrl = process.env.BETTER_AUTH_URL;

  if (!secret) {
    throw new Error(
      "BETTER_AUTH_SECRET is not set. Copy .env.example to .env and set a real secret (never commit it).",
    );
  }
  if (!baseUrl) {
    throw new Error(
      "BETTER_AUTH_URL is not set. Copy .env.example to .env and set it to this app's own base URL.",
    );
  }

  const origin = normalizeAuthOrigin(baseUrl);

  cached = { secret, baseUrl, origin };
  return cached;
}

/** Test-only: clears the memoized value so a test can exercise a different env. */
export function resetAuthEnvForTest(): void {
  cached = undefined;
}
