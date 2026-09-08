# Proteus Authentication Methods

This is the product-facing inventory of authentication methods the Proteus
Auth Foundation supports, what's still backlog, and how a product built on
Proteus chooses which methods to actually enable. Implementation detail
(exact config, confirmed framework behavior, known gaps) lives in
`packages/auth/AGENTS.md`; this document is the consolidated map, in the
same spirit `ARCHITECTURE.md` is for the rest of the system (Section 0 —
an ACCEPTED ADR outranks both if they ever disagree, though none of this
document restates or overrides an ADR; it's an inventory, not a decision).

## Status: Auth Foundation v1 — COMPLETE

Every method below is implemented, tested (see each package's `AGENTS.md`
for exactly how), and encapsulated behind `@proteus/auth` — `apps/web`
never imports `better-auth` directly, and nothing here introduces Tenant,
Organization, Membership, Role, Permission, Entitlement, or Access. Those
remain entirely out of scope for the Auth Foundation.

## Implemented in Auth Foundation v1

| Method | Always on? | Notes |
|---|---|---|
| Email + password | Always | Baseline. Signup, login, logout, session. |
| Email verification | Always | Link-based, sent on signup. Login is allowed regardless of verification status (see "Unverified-email policy" in `packages/auth/AGENTS.md`) — Tenant/Access may add a stricter policy later; the Foundation doesn't. |
| Password reset | Always | Link-based, single-use, 1h expiry, revokes other sessions on success. |
| TOTP two-factor (2FA) | Opt-in, per user | Authenticator-app based, with backup/recovery codes. Off by default; a user turns it on themselves at `/account/security`. |
| Backup/recovery codes | Opt-in, tied to 2FA | 10 single-use codes, generated when 2FA is enabled, regenerable. |
| Google OAuth | Opt-in, per deployment | Available once `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` are configured; absent otherwise. |
| Microsoft OAuth | Opt-in, per deployment | Available once `MICROSOFT_CLIENT_ID`/`MICROSOFT_CLIENT_SECRET` are configured; absent otherwise. Supports both personal and work/school accounts by default (configurable — see `packages/auth/AGENTS.md`). |
| Email OTP (passwordless login) | Always | A one-time code sent by email, as an alternative to a password — for existing accounts only, never an implicit signup path. |

**2FA is method-independent, by explicit invariant.** When local Proteus
2FA is enabled, all supported primary authentication methods require
completion of the local second-factor challenge before a Proteus
authenticated session/actor is granted. Better Auth 1.7.2's own `twoFactor`
plugin only enforces this natively for email+password sign-in; Google
OAuth, Microsoft OAuth, and Email OTP sign-in are brought into the same
guarantee by a small first-party server-side hook
(`packages/auth/src/server/two-factor-gate.ts`) that reuses the same
TOTP/backup-code challenge and endpoints rather than reimplementing them.
OAuth is not treated as sufficient MFA on its own in Auth Foundation v1,
even if the upstream identity provider itself enforced MFA — see
`packages/auth/AGENTS.md`'s "The Proteus 2FA invariant" section for the
full mechanism, what's been empirically verified, and what still requires
real Google/Microsoft credentials to confirm end-to-end.

## Optional by configuration

OAuth is the only fully deployment-optional category: a Proteus deployment
with no `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` and no
`MICROSOFT_CLIENT_ID`/`MICROSOFT_CLIENT_SECRET` set simply doesn't offer
those buttons — the app boots and every other method still works. Real
outbound email (as opposed to the local dev-outbox capture) similarly
depends on `SMTP_HOST`/`SMTP_FROM` being configured; see
`packages/mail/AGENTS.md`.

## Backlog (explicitly not implemented — do not build without a new task)

### Passkeys / WebAuthn

Passwordless, phishing-resistant authentication using device-bound or
synced credentials (Face ID, Touch ID, Windows Hello, hardware security
keys). **WebAuthn** is the underlying browser/platform standard; a
**passkey** is a modern, often-synchronizable credential built on it —
the two terms aren't interchangeable, and product docs referencing this
backlog item should use them correctly. Deferred: meaningfully different
UX and recovery-story work from anything built so far, and not requested
for v1.

### SMS OTP

One-time codes delivered by SMS. Deliberately not implemented:

- requires a paid, external SMS provider (Twilio or similar) — conflicts
  with Proteus's self-hostable-by-default posture more than email does;
- per-message cost with no natural free tier;
- phone-number collection/verification is its own scope Proteus doesn't
  own yet;
- SIM-swap risk makes SMS a weaker factor than TOTP or a verified email,
  not a straightforward "equally good, more channels" addition;
- meaningful added operational complexity (delivery failures, carrier
  filtering, international number support) for a channel that isn't
  strictly more secure than what's already implemented.

### Other OAuth providers (Apple, GitHub, etc.)

Only Google and Microsoft are wired into `packages/auth/src/server/auth.ts`
today. Better Auth ships many more built-in providers (see
`@better-auth/core/social-providers`); adding one is mechanically similar
to Google/Microsoft (same `getOAuthEnv()`-style optional config, same
account-linking defaults) but is a per-product decision, not a Foundation
one — a consuming product adds the provider(s) it actually needs rather
than the Foundation shipping every provider Better Auth happens to
support.

### Enterprise SSO

OIDC or SAML integration against a customer's own identity provider
(Okta, Azure AD as an upstream IdP rather than a consumer-facing OAuth
button, PingFederate, etc.). A real enterprise-SSO story typically also
needs per-tenant IdP configuration, which depends on Tenant/Organization
work that is explicitly out of scope for the Auth Foundation. Revisit
once `packages/tenancy` exists.

## Extensibility model

A product built on Proteus chooses which of the methods above to actually
surface, without forking the Auth Foundation:

- **Email + password, email verification, password reset, Email OTP** are
  always available — there's no config to turn them off in this version.
- **2FA** is always available as a capability but is opt-in per user —
  a product can't currently force it org-wide (that's a Tenant/Access
  policy question, deferred with the rest of Tenant/Access).
- **OAuth providers** turn on individually, purely by whether their
  environment variables are set. A product wanting only Google, only
  Microsoft, both, or neither needs zero code changes — just
  configuration.

Three products built on the same Foundation code can therefore end up
with entirely different login screens:

- **Product A:** email/password + Google.
- **Product B:** Microsoft + email/password + TOTP encouraged in
  onboarding.
- **Product C:** Email OTP as the primary method today, passkeys later
  once that backlog item ships.

None of this requires a fork — it's entirely a function of which
environment variables are set and which UI entry points a product's own
`apps/*` chooses to surface, since `@proteus/auth`'s facade exposes every
implemented method uniformly regardless of which ones a given deployment
actually uses.
