import "server-only";

import type { BetterAuthOptions } from "better-auth";
import { APIError } from "better-auth/api";
import {
  assertUserProvisioningAllowed,
  PlatformAdminSetupRequiredError,
} from "@proteus/database/installation-readiness";

/**
 * Platform Admin Bootstrap Gate v1 (ADR-027) — the ONE place `packages/auth`
 * blocks a new `User` from being created while the installation has no
 * Platform Admin yet.
 *
 * `databaseHooks.user.create.before` is Better Auth's own documented,
 * path-agnostic chokepoint for "a `User` row is about to be inserted" — it
 * fires identically for `/sign-up/email` and for OAuth registration
 * (`/callback/:id`'s "no existing account" branch), the two ways Proteus can
 * create a `User`. Email OTP never does (`disableSignUp: true` in
 * `auth.ts`), so this hook is never relevant there. One hook covers every
 * current and future User-creation path without duplicating the check per
 * endpoint.
 *
 * Throwing `PlatformAdminSetupRequiredError` here is deliberately converted
 * to a real `APIError`: both the sign-up-by-email handler and the OAuth
 * callback's registration branch re-throw an `APIError` unchanged (confirmed
 * against the installed `better-auth@1.7.2` source —
 * `dist/api/routes/sign-up.mjs` and `dist/oauth2/link-account.mjs` both do
 * `if (isAPIError(e)) throw e;` around their `createUser` call) — so this is
 * a documented, stable extension point, not a fragile internal-wire-format
 * coupling like `two-factor-gate.ts`'s cookie/identifier literals.
 *
 * Every OTHER flow the bootstrap User needs stays untouched: sign-in, email
 * verification (and resending it), enabling 2FA, sign-out, and the
 * sanctioned `platform-admin:set` assignment itself never create a `User`
 * row, so this hook never runs for them.
 */
export const bootstrapGateDatabaseHooks: BetterAuthOptions["databaseHooks"] = {
  user: {
    create: {
      before: async () => {
        try {
          await assertUserProvisioningAllowed();
        } catch (err) {
          if (err instanceof PlatformAdminSetupRequiredError) {
            throw new APIError("FORBIDDEN", {
              code: "PLATFORM_ADMIN_SETUP_REQUIRED",
              message: err.message,
            });
          }
          throw err;
        }
      },
    },
  },
};
