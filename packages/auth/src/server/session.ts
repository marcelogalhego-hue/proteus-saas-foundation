import "server-only";

import { auth } from "./auth.js";
import type { AuthenticatedActor } from "../index.js";

/**
 * The facade function (ADR-004): the ONLY sanctioned way for the rest of
 * Proteus to find out who is making a request. Returns Proteus's own
 * `AuthenticatedActor` shape, never Better Auth's raw session/user objects.
 *
 * Deliberately returns `null` rather than throwing when there is no
 * session — "not authenticated" is a normal, expected outcome here, not an
 * error. Callers that need to enforce authentication check for `null`
 * themselves (or a future `packages/access` helper does it for them);
 * this function only answers "who is it," never "are they allowed."
 */
export async function getAuthenticatedActor(
  headers: Headers,
): Promise<AuthenticatedActor | null> {
  const result = await auth.api.getSession({ headers });
  if (!result) return null;

  return {
    user: {
      id: result.user.id,
      email: result.user.email,
      emailVerified: result.user.emailVerified,
      name: result.user.name ?? null,
      image: result.user.image ?? null,
      twoFactorEnabled: result.user.twoFactorEnabled ?? false,
    },
    session: {
      id: result.session.id,
      userId: result.session.userId,
      expiresAt: result.session.expiresAt,
    },
  };
}
