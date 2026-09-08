import "server-only";

import type { BetterAuthPlugin } from "better-auth";
import { createAuthMiddleware } from "better-auth/api";
import { deleteSessionCookie } from "better-auth/cookies";
import { generateRandomString } from "better-auth/crypto";

/**
 * Proteus security invariant (Auth Foundation v1 hardening): if
 * `AuthUser.twoFactorEnabled === true`, NO primary authentication method may
 * hand back a complete Proteus session until the local TOTP/backup-code
 * challenge has been completed — not just email/password.
 *
 * Better Auth 1.7.2's own `twoFactor` plugin only enforces this for
 * `/sign-in/email` (and `/sign-in/username`, `/sign-in/phone-number`, both
 * unused here) — see its `hooks.after` in
 * `better-auth/dist/plugins/two-factor/index.mjs`. Google/Microsoft OAuth
 * (`/callback/:id`) and Email OTP (`/sign-in/email-otp`) each create a
 * complete session with no 2FA check at all, confirmed empirically. This
 * plugin closes that gap for both, centrally and server-side — nothing in
 * `apps/web` is trusted to enforce it.
 *
 * ## How this works
 *
 * `hooks.after` is the same first-class Better Auth extension point the
 * built-in `twoFactor` plugin uses internally (a plugin returning
 * `{hooks: {after: [{matcher, handler}]}}` — see
 * https://better-auth.com/docs/concepts/hooks). This plugin adds one more
 * such hook, matched only to `/callback/:id` and `/sign-in/email-otp`
 * (`ctx.path` inside a hook matcher is the registered route *pattern*,
 * confirmed against the installed source — e.g. the shipped `oauth-proxy`
 * plugin matches the same literal `"/callback/:id"` string — not the
 * concrete per-request path).
 *
 * When either endpoint has just created a session (`ctx.context.newSession`
 * is set — true after `setSessionCookie()` runs, whether the endpoint then
 * returns normally or, for the OAuth callback, throws a redirect: both are
 * caught in `dispatchAuthEndpoint` and still routed through `hooks.after`,
 * confirmed against `better-auth/dist/api/dispatch.mjs`) for a user with
 * `twoFactorEnabled === true`, this hook:
 *
 * 1. Discards that session (cookie + adapter row) and clears
 *    `ctx.context.newSession`, using the exact same two calls
 *    (`deleteSessionCookie` + `internalAdapter.deleteSession`) the built-in
 *    plugin's own after-hook uses for the credential flow.
 * 2. Creates a pending-challenge verification record and signs a cookie the
 *    built-in `/two-factor/verify-totp` and `/two-factor/verify-backup-code`
 *    endpoints already know how to read (via their shared
 *    `verifyTwoFactor()` helper, `better-auth/dist/plugins/two-factor/
 *    verify-two-factor.mjs`) — so the existing TOTP/backup-code challenge UI
 *    and endpoints complete the sign-in unmodified. Nothing about TOTP or
 *    backup-code verification is reimplemented here.
 * 3. Tells the caller a challenge is now required: `ctx.json({twoFactorRedirect:
 *    true, ...})` for the JSON-based Email OTP endpoint (the same shape
 *    `/sign-in/email` already returns, so `isTwoFactorRedirect()` and the
 *    existing client code need no changes), or an actual HTTP redirect to
 *    `/two-factor` for the full-page OAuth callback (which has no JSON body
 *    a client could branch on).
 *
 * ## The one unavoidable coupling
 *
 * Step 2's cookie name (`"two_factor"`) and verification-identifier prefixes
 * (`"2fa-"` / `"2fa-attempts-"`) are the built-in `twoFactor` plugin's own
 * wire format for its pending-challenge state — confirmed by reading its
 * shipped source for this exact, pinned version (`better-auth@1.7.2`), not
 * assumed. They are not exported as public constants (the package's
 * `exports` map does not expose
 * `better-auth/plugins/two-factor/constant`), so they are reproduced here as
 * literals instead of imported. This is the smallest possible coupling to
 * make the built-in verify endpoints treat our downgrade the same way they
 * treat their own — recreating those endpoints instead would duplicate
 * well-tested TOTP/backup-code/lockout logic, which is explicitly out of
 * scope. If a future `better-auth` upgrade changes this internal wire
 * format, the credential (password) 2FA flow would keep working (it never
 * goes through this file) while this file's OAuth/Email-OTP gate would
 * silently stop enforcing 2FA — re-verify these two literals and the
 * `maxAge` default against the new version's
 * `dist/plugins/two-factor/index.mjs` and `constant.mjs` on every
 * `better-auth` upgrade.
 */
const PENDING_TWO_FACTOR_COOKIE_NAME = "two_factor";
const PENDING_TWO_FACTOR_MAX_AGE_SECONDS = 600;

const GATED_PATHS = new Set(["/callback/:id", "/sign-in/email-otp"]);

export const twoFactorGate: BetterAuthPlugin = {
  id: "proteus-two-factor-gate",
  hooks: {
    after: [
      {
        matcher: (ctx) => GATED_PATHS.has(ctx.path ?? ""),
        handler: createAuthMiddleware(async (ctx) => {
          const data = ctx.context.newSession;
          // No session was created (sign-in failed, or this was an
          // account-linking callback that never creates one) — nothing to
          // gate.
          if (!data) return;
          // 2FA not enabled for this user — the session Better Auth just
          // created is already the complete, correct outcome.
          if (!data.user.twoFactorEnabled) return;

          deleteSessionCookie(ctx, true);
          await ctx.context.internalAdapter.deleteSession(data.session.token);
          ctx.context.setNewSession(null);

          const identifier = `2fa-${generateRandomString(20)}`;
          const expiresAt = new Date(Date.now() + PENDING_TWO_FACTOR_MAX_AGE_SECONDS * 1000);
          await ctx.context.internalAdapter.createVerificationValue({
            value: data.user.id,
            identifier,
            expiresAt,
          });
          await ctx.context.internalAdapter.createVerificationValue({
            value: "0",
            identifier: `2fa-attempts-${identifier}`,
            expiresAt,
          });
          const cookie = ctx.context.createAuthCookie(PENDING_TWO_FACTOR_COOKIE_NAME, {
            maxAge: PENDING_TWO_FACTOR_MAX_AGE_SECONDS,
          });
          await ctx.setSignedCookie(cookie.name, identifier, ctx.context.secret, cookie.attributes);

          if (ctx.path === "/sign-in/email-otp") {
            // Proteus only ever configures the TOTP method (see
            // packages/auth/AGENTS.md and auth.ts's `twoFactor({...})` —
            // `otpOptions` is deliberately never set), so "totp" is the only
            // method that can ever apply here; this mirrors, rather than
            // duplicates, the built-in flow's own (more general) computation
            // of the same array for this exact configuration.
            return ctx.json({ twoFactorRedirect: true, twoFactorMethods: ["totp"] });
          }

          // OAuth callback: a full-page browser navigation with no JSON body
          // for a client to branch on. Send the browser to the challenge
          // page instead of wherever the sign-in would otherwise have landed.
          throw ctx.redirect(`${ctx.context.baseURL}/two-factor`);
        }),
      },
    ],
  },
};
