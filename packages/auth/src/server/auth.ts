import "server-only";

import { betterAuth } from "better-auth";
import { twoFactor } from "better-auth/plugins/two-factor";
import { emailOTP } from "better-auth/plugins/email-otp";
import { prismaAdapter } from "@better-auth/prisma-adapter";
import { getAuthEnv, getOAuthEnv } from "@proteus/config/server";
import { getPrismaClientForAuth } from "@proteus/database/auth-adapter";
import { sendVerificationEmail, sendPasswordResetEmail, sendOtpEmail } from "./mail.js";
import { twoFactorGate } from "./two-factor-gate.js";
import { bootstrapGateDatabaseHooks } from "./bootstrap-gate.js";

/**
 * Better Auth boundary (ADR-004). This is the ONE place in Proteus that
 * constructs the real Better Auth instance. Nothing outside `packages/auth`
 * imports `better-auth` or reads this object's Better-Auth-shaped fields
 * directly — everything else goes through `./session.ts`'s neutral
 * `AuthenticatedActor` mapping or `./handlers.ts`'s route handlers.
 *
 * Scope for this task (OAuth + Email OTP — the last two Auth Foundation v1
 * methods): identity, authentication, session, email verification, password
 * reset, TOTP 2FA, Google/Microsoft OAuth, Email OTP. No Organization
 * plugin yet (ADR-002 — separate future task). No passkeys/WebAuthn, no SMS,
 * no other OAuth providers, no Enterprise SSO — see
 * docs/AUTHENTICATION_METHODS.md for the formal backlog.
 *
 * Unverified-email policy (deliberate, see packages/auth/AGENTS.md): login
 * is allowed regardless of `emailVerified` — `requireEmailVerification` is
 * left unset (defaults to false/undefined). There is no Tenant/Access yet
 * to hang a stricter policy off of; the caller (apps/web) surfaces the
 * unverified state in the UI instead of the server blocking sign-in.
 *
 * `trustedOrigins` (explicit canonical-origin hardening, independent of any
 * specific incident): Better Auth already derives one trusted origin from
 * `baseURL` internally, but that derivation is implicit and lives entirely
 * inside Better Auth's own code — Proteus's own config never asserted it,
 * validated `BETTER_AUTH_URL`'s shape, or made the trust decision
 * visible/testable. Declaring it explicitly, from the SAME validated
 * `authEnv.origin` used for `baseURL`, makes the canonical public origin an
 * explicit, tested Foundation invariant instead of a side effect of Better
 * Auth's internals, and gives a malformed `BETTER_AUTH_URL` a loud failure at
 * startup instead of a silent one at first sign-up. `authEnv.origin` is the
 * normalized `scheme://host[:port]` form (no path/trailing slash) — the exact
 * shape Better Auth's exact-match `trustedOrigins` comparison requires (see
 * `getAuthEnv()`'s doc comment). One canonical entry — no wildcard, no second
 * origin, no localhost.
 *
 * NOT the fix for a reverse proxy that duplicates the `Origin` header
 * (confirmed on a pilot product's CyberPanel/OpenLiteSpeed deployment) — that is a
 * pre-existing, already-implemented Foundation capability, ADR-009's opt-in
 * `PROTEUS_PROXY_COMPAT=cyberpanel-ols` (`./handlers.ts`), unrelated to and
 * untouched by this. See `docs/PROXY_COMPATIBILITY.md`.
 */
const authEnv = getAuthEnv();
const oauthEnv = getOAuthEnv();

export const auth = betterAuth({
  secret: authEnv.secret,
  baseURL: authEnv.baseUrl,
  trustedOrigins: [authEnv.origin],
  database: prismaAdapter(getPrismaClientForAuth(), {
    provider: "postgresql",
  }),
  emailVerification: {
    sendVerificationEmail,
    // Undefined would "follow requireEmailVerification" (false) and never
    // send on signup at all — explicit true is required to get the signup
    // → verification-email flow this task asks for.
    sendOnSignUp: true,
    autoSignInAfterVerification: true,
    expiresIn: 60 * 60,
  },
  emailAndPassword: {
    enabled: true,
    sendResetPassword: sendPasswordResetEmail,
    resetPasswordTokenExpiresIn: 60 * 60,
    // Official Better Auth mechanism for "kill other sessions after a
    // password change" (see the 1.7.2 API — no parallel invalidation
    // logic invented here).
    revokeSessionsOnPasswordReset: true,
  },
  // Platform Admin Bootstrap Gate v1 (ADR-027): blocks a new `User` from
  // being created while the installation has no Platform Admin yet — see
  // bootstrap-gate.ts for the full invariant and why `databaseHooks` (not a
  // per-endpoint hook) is the right chokepoint.
  databaseHooks: bootstrapGateDatabaseHooks,
  // Each provider is spread in only when its own env pair is present — see
  // getOAuthEnv()'s all-or-nothing validation. A product deploying Proteus
  // with neither configured just gets an empty socialProviders object;
  // nothing else in this config depends on either being present.
  // account.accountLinking is deliberately left at Better Auth's own
  // defaults (enabled, requireLocalEmailVerified: true, allowDifferentEmails:
  // false) — see packages/auth/AGENTS.md's "Account linking" section for
  // exactly what that default does and why nothing here should override it.
  socialProviders: {
    ...(oauthEnv.google ? { google: oauthEnv.google } : {}),
    ...(oauthEnv.microsoft
      ? {
          microsoft: {
            clientId: oauthEnv.microsoft.clientId,
            clientSecret: oauthEnv.microsoft.clientSecret,
            ...(oauthEnv.microsoft.tenantId ? { tenantId: oauthEnv.microsoft.tenantId } : {}),
          },
        }
      : {}),
  },
  plugins: [
    twoFactor({
      // Overrides the TOTP URI's issuer label without touching top-level
      // `appName` (which also drives the default cookie prefix — changing
      // that would silently rename every session cookie repo-wide, well
      // beyond this task's scope).
      issuer: "Proteus",
      // Defaults left alone: totpOptions (6 digits, 30s period),
      // backupCodeOptions (10 codes, encrypted at rest). otpOptions is
      // deliberately omitted — no email/SMS 2FA method, TOTP only
      // (baseline requirement). allowPasswordless defaults to false, so
      // enable/disable/regenerate-backup-codes all require the user's
      // current password — the reauthentication this task asks for.
    }),
    emailOTP({
      sendVerificationOTP: sendOtpEmail,
      // Email OTP is a LOGIN method here, not a second signup path: an OTP
      // request for an email with no account gets the same generic
      // {success:true} response and no email is actually sent (confirmed
      // in the installed 1.7.2 source, not assumed) — no new user is ever
      // created through this plugin. See AGENTS.md's "Email OTP" section.
      disableSignUp: true,
      // Official, documented hardening option (not a parallel mechanism):
      // stores a hash of the OTP instead of the plaintext default.
      storeOTP: "hashed",
      // otpLength (6), expiresIn (300s/5min), allowedAttempts (3), and
      // rateLimit ({window:60, max:3}) are all left at plugin defaults —
      // verified empirically, not just documented, see AGENTS.md.
    }),
    // Closes the gap the two plugins above leave open: neither OAuth
    // (`twoFactor`'s own after-hook only matches /sign-in/email et al) nor
    // Email OTP enforces twoFactorEnabled on their own. See
    // two-factor-gate.ts for the full invariant and how it's enforced.
    // Registered after both so it runs regardless of plugin order elsewhere
    // in this array; hook matching is path-based, not order-dependent.
    twoFactorGate,
  ],
});
