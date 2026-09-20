# ADR-028 — Tenant Invite Acceptance Web Flow + Product Mail Branding v1

Status: ACCEPTED
Implementation: IMPLEMENTED (`apps/web`: `app/(auth)/invite/[token]/page.tsx`,
`app/actions/accept-invite.ts`, `components/invite/*`, `lib/return-to.ts`,
`lib/invite-view.ts`, the `returnTo` threading through the existing auth
pages/forms; `packages/config/src/mail-brand.ts`; `packages/mail`
(`MailBrand`, branded `renderTransactionalEmail`, `getMailBrand()`);
`packages/invites` (`CreatedInvite.tenantName`, `appName` in invite copy);
`packages/database/src/invites-repositories.ts` (`getTenantDisplayName`);
`packages/auth/src/server/mail.ts` (same brand seam). Gated by `node:test`
suites in `apps/web`, `packages/config`, `packages/mail`, `packages/invites`,
plus a real runtime smoke test — see Validation.)
Refines: ADR-015 (implements its deferred §F "reference acceptance UI"; the
Invites domain contract is unchanged)
Date: 2026-09-20
Implemented: 2026-09-20

## Context

ADR-015 shipped the entire invitation BACKEND — creation, hashed single-use
tokens, `resolveInvite`, `acceptInvite` with the verified-email identity gate
and one atomic membership transaction, revoke/resend/decline, expiry,
cooldown, audit — and deliberately deferred two things to "the first real
consumer": the web acceptance flow (§F) and any product-facing email
composition beyond generic copy. A real consumer (a pilot product) hit exactly
those gaps. Audit of the code found:

**Invite/Auth gaps**

1. No `/invite/[token]` route existed anywhere — an invitee received a link
   that led nowhere.
2. Every auth surface hard-coded `"/"` as its destination
   (`login-form`, `signup-form`, `email-code-form`, `two-factor-challenge-form`,
   `oauth-buttons` `callbackURL`, `/verify-email`'s "go to dashboard", and the
   `redirect("/")` on each auth page for an already-signed-in visitor). There
   was NO continuation: an invitee who signed up or verified their email
   would land on the generic Overview and lose the invitation.
3. Signup left the user signed-in but unverified (`requireEmailVerification`
   is deliberately unset), and `acceptInvite` correctly refuses an unverified
   actor — so the flow had to pass through email verification and come back.
4. Acceptance produced a membership but never selected it as the active
   tenant, so the newly-joined user would hit `TENANT_SELECTION_REQUIRED` /
   `NO_TENANT_MEMBERSHIP` behavior depending on their state.

**Mail gaps**

5. `renderTransactionalEmail` hard-coded the header and sign-off as the
   literal `Proteus`; `buildInviteEmailContent` hard-coded "on Proteus". A
   product had no way to supply its own application name, logo, or
   footer/support identity.
6. The public base URL for links came from `BETTER_AUTH_URL` (an auth
   concern) with no product-level override.
7. The invite email said the tenant **slug** (`TenantContext` carries only
   `tenantSlug`) — a machine identifier, not the workspace's display name.

## Decision

### 1. The canonical acceptance route — `/invite/[token]`

A public Server Component page in the existing unauthenticated `(auth)`
layout group. It **composes existing capabilities only**:

- `createInviteService().resolveInvite(token)` — public, account-existence
  neutral. Its `{ usable: false }` already collapses not-found / expired /
  revoked / declined / already-used (ADR-015 §30: `tokenHash` is NULLed on
  every terminal state), so the page renders **one** neutral "invitation
  unavailable" state and cannot be used to probe invite state or accounts.
- `getAuthenticatedActor` (`@proteus/auth/server`) and `emailsMatch`
  (`@proteus/invites`).
- The **existing** login / signup / verify-email pages — there is no second
  auth system and no second invite system.

`decideInviteView` (pure, `apps/web/lib/invite-view.ts`) selects the state:

| Facts | State rendered |
|---|---|
| token not usable | `invalid` (neutral) |
| valid, no session | `sign-in-required` — links to `/login` and `/signup`, both carrying the continuation and the invited address as a prefill |
| valid, signed in, email ≠ invited | `email-mismatch` — denied; offers "sign in with a different account" (signs out, back to login with the same continuation). Checked BEFORE verification: verifying the wrong account can never make the invite acceptable |
| valid, signed in, matching, unverified | `verify-email` — resend button whose verification callback carries the continuation |
| valid, signed in, matching, verified | `ready` — the explicit Accept button |

The page sets `referrer: "no-referrer"` and `robots: noindex` (the raw token
is in the URL, ADR-015 recommendation).

### 2. Acceptance is an explicit action, never a page side effect

`acceptTenantInviteAction(rawToken)` (`"use server"`) re-derives the actor
from the session server-side and calls the existing
`acceptInvite({ rawToken, actor })`. Everything security-relevant is therefore
the unchanged ADR-015 machinery: verified-email identity gate
(`AUTH_REQUIRED` / `EMAIL_NOT_VERIFIED` / `INVITE_EMAIL_MISMATCH`), tenant
must be ACTIVE, the fail-closed role re-check, SINGLE_TENANT scope guard
(ADR-019), single-use, and **one atomic transaction** creating/reactivating
the `TenantMembership` (+ the invite's optional initial role) with its audit
event. The action creates **nothing else** — no Product-domain state, no
Product hook. Rendering the page never accepts (link scanners and
prefetchers open URLs; only a deliberate POST accepts).

On success the invited tenant is made active through the **existing**
validated `selectTenant` seam (it re-checks the membership just committed;
the cookie stays a candidate revalidated on every request), and the user is
sent to `/`. Failures return the existing closed `InviteReason` code, shown
as translated copy.

### 3. Continuation mechanism — a validated `?returnTo=` query parameter

The one continuation primitive is `?returnTo=<same-origin path>`
(`apps/web/lib/return-to.ts`, pure). `safeReturnTo` accepts only a string
that starts with a single `/`, is ≤ 512 chars, has no control characters or
backslashes, and resolves same-origin under the URL parser — so `https://…`,
`//host`, `/\host`, `javascript:`, `data:`, header-injection and array/typed
values all fail closed to `null` (then `/`). Every server page validates the
raw query value before use; client forms only ever receive an already-safe
value.

It is threaded through **every** existing auth surface: `/login`, `/signup`,
`/login/email-code`, `/two-factor`, OAuth (`callbackURL`), signup's
verification-email `callbackURL` (`/verify-email?returnTo=…`), the
verification resend button, and `/verify-email` itself — which, for a
verified user with a `returnTo`, **redirects straight to it** (so clicking the
verification link, possibly in another browser, lands on the invitation).
It is a query parameter only: no cookie, no `localStorage`, no session field,
no Product-owned temporary state. It is generic — any future feature (not just
invites) can use it, and an already-authenticated visitor to `/login`/`/signup`
is redirected to their `returnTo`.

### 4. Product mail branding — a generic env seam

Following the established product-owner-config precedent
(`PROTEUS_THEME_PRESET`, `PROTEUS_POWERED_BY_*`):

- `@proteus/config`: `parseMailBrandConfig(env)` — pure, client-safe,
  **tolerant** (never fails loudly; invalid → default/omitted). Settings:
  `PROTEUS_APP_NAME` (default `Proteus`), `PROTEUS_PUBLIC_URL`,
  `PROTEUS_MAIL_LOGO_URL`, `PROTEUS_MAIL_FOOTER_TEXT`,
  `PROTEUS_MAIL_SUPPORT_EMAIL` (http(s)-only URLs; length-bounded).
- `@proteus/mail`: `MailBrand` contract (`appName`, `baseUrl?`, `logoUrl?`,
  `footerText?`, `supportEmail?`); `renderTransactionalEmail(content, brand?)`
  — the template is unchanged and generic, the brand only fills header
  (logo replaces the text name), sign-off, and a footer; with no brand the
  output is what it always was. `getMailBrand()` (server) resolves the runtime
  brand; `baseUrl` = `PROTEUS_PUBLIC_URL` else the auth origin, so links no
  longer read `BETTER_AUTH_URL` at each call site.
- `@proteus/invites`: `buildInviteEmailContent` takes `appName` (default
  `Proteus`) instead of hard-coding it.
- Foundation auth emails (`packages/auth/src/server/mail.ts`) pass the same
  `getMailBrand()`, so one product identity covers verification, reset, OTP
  and invite emails.

Composition: **Foundation template + Product brand + tenant display name +
inviter display name + locale.**

### 5. Tenant display-name source

`CreatedInvite.tenantName` — the tenant's `Tenant.name` (set at
provisioning), read by the invites repository
(`TenantInviteRepository.getTenantDisplayName()`, scoped to the caller's own
`TenantScope`, so it can only ever return the caller's tenant). It is used
verbatim as the email's `tenantName`; the slug is never shown.

`TenantContext` was **deliberately not changed**. It is an ADR-003/011/019
core type minted by tenancy and by the ADR-021/022 test-support adapters
(`satisfies TenantContext`); adding a required field would ripple through
fixtures for a display convenience. Reading the name where it is needed, from
the row that owns it, is additive and contained.

### 6. Optional role at invite time (amendment, same day)

The Invites contract always accepted an optional `roleId`; the web layer never
supplied one, so every UI-created invitation was role-less (an ACTIVE member
with no permissions until a role is assigned by other means). The narrow
correction:

- `@proteus/access/server`: `listAssignableRoles({ actor, tenant })` — the
  tenant's roles minus OWNER / system / grants-all, projected to
  `{ id, key, name }`. The rule is the **single shared**
  `roleIsAssignable` (`packages/database/src/role-assignability.ts`, used by
  Invites at creation and acceptance and re-exported through
  `@proteus/database/access`), so what a selector offers and what Invites
  accepts cannot drift. Tenant-scoped by construction (repository bound to the
  caller's `TenantContext`; no tenantId parameter). Self-gated on
  `proteus.access.assignment.write`; **no new permission**.
- `createTenantInviteAction(email, roleId?)`: a role-less invitation needs
  only `proteus.invite.write` (unchanged). **Supplying a `roleId` additionally
  requires `proteus.access.assignment.write`, enforced server-side before
  anything is created** — `invite.write` alone can never hand out a role
  (privilege escalation). The role is then re-validated by the existing
  `createInvite` contract (`INVITE_ROLE_NOT_ASSIGNABLE`: other tenant, OWNER,
  system, grants-all) and again inside the acceptance transaction.
- The invite sheet shows an optional role selector (default "No role") only
  when the server supplied roles, i.e. only to an actor holding
  `assignment.write` with at least one assignable role; otherwise it is the
  unchanged email-only form.

No role editor, no new roles, no OWNER path, no Product logic.

## Rationale

The acceptance page is deliberately thin: every rule that matters already
lives in `@proteus/invites` and `@proteus/auth` and is proven there against a
real database, so the web layer adds no rule that could drift. The
continuation is a plain, validated query parameter because the alternatives
(a cookie, storage, a server-side "pending invite" record) are exactly the
Product-owned temporary state the requirement rules out, and a query param
survives cross-device email verification, which any stateful approach would
not. Branding is env-based (not a code registration file like
`lib/permissions.ts`) because it must be readable from `packages/auth` and
`packages/invites`, which cannot import `apps/web`, and because the theme
config already established that pattern for product identity.

## Alternatives Considered

- **Auto-accept on page load / on returning from verification.** Rejected:
  a GET that mutates is triggered by scanners and prefetchers, and acceptance
  is a consequential, audited membership change — it stays an explicit click.
- **Store the pending invite in a cookie/session/table.** Rejected: Product-
  owned temporary state; breaks when the user verifies email on another
  device; a second source of truth beside the token itself.
- **Redirect to an arbitrary `returnTo` URL / allow absolute URLs.** Rejected:
  open redirect. Same-origin relative paths only.
- **Add `tenantName` to `TenantContext`.** Rejected for this ADR (blast radius
  across the tenancy/access/test-support contracts); revisit only if more
  consumers need a display name from the context.
- **A code-level brand registration seam (like `lib/permissions.ts`).**
  Rejected: unreachable from `packages/*`; env matches the theme precedent.
- **Fork the email template per product.** Rejected: the template stays
  Foundation-owned and generic; only values are product-supplied.

## Consequences

- An invitee now has a complete, working path: link → sign in / sign up →
  (verify email) → accept → active tenant. `/invite/[token]` is public and
  reads the token hash lookup only (the existing ADR-015 control-plane
  exception); it needs no new permission.
- The auth pages accept an optional `returnTo`; with none, behavior is
  identical to before (`"/"`).
- New optional env vars (`.env.example`); all default to the generic
  Foundation identity, so an unconfigured deployment's emails are unchanged.
- `packages/mail` gains a test script/suite; `template.ts` no longer imports
  `server-only` itself (the `./server` barrel still does) — same split
  `@proteus/invites` already uses.
- Not addressed here (separate, unchanged): a "Resend" control in the tenant
  admin UI, invite email delivery retries/queues (ADR-015 §D), and a
  workspace-specific post-accept landing page (accepting redirects to `/`, the
  application home — a Product may route from there).

## Invariants

- The acceptance page and action never bypass `acceptInvite`; membership is
  created only inside `acceptTenantInviteTx`, once (single-use guard).
- Viewing `/invite/[token]` never mutates state.
- An identity whose email is not the invited email, or is unverified, is never
  offered or granted acceptance.
- All non-usable tokens render one neutral state; the page reveals neither
  invite state nor account existence.
- `returnTo` is only ever a validated same-origin relative path; no
  continuation state exists outside the URL.
- The Foundation email template contains no product identity; a product
  supplies only `MailBrand` values. No product name appears in Foundation
  source.
- `TenantContext` is unchanged; the display name is read from the tenant row
  owned by the caller's own scope.

## Agent Guidance

- Do not add a second acceptance path, a "pending invite" store, or
  Product-specific hooks to `acceptTenantInviteAction`. A Product that needs
  post-acceptance behavior reacts to the membership existing, not to a hook.
- Do not redirect to any `returnTo`/`callbackURL` without `safeReturnTo`.
- Do not hard-code an application name, logo, or support address in the
  template, the invite copy, or `packages/auth` mail — extend `MailBrand`.
- Do not accept an invitation on `GET`.

## Validation

- `apps/web/test/invite-acceptance.test.mjs` (18): real-behavior tests (source
  transpiled with the TypeScript API) of `safeReturnTo`/`withReturnTo`
  (open-redirect matrix) and `decideInviteView` (invalid/expired/revoked/used;
  new user; existing user; verify-email; mismatch), plus wiring assertions
  that the flow composes `resolveInvite`/`acceptInvite`/existing Auth, that
  the continuation reaches login, signup, email-code, 2FA, OAuth, verify-email
  and resend, that no cookie/storage state exists, that no product reference
  exists, and that invite email uses tenant display name + brand.
- `packages/invites` (32): `createInvite`/`resendInvite` return the tenant's
  display `Tenant.name` (not the slug), isolated per tenant; the existing real-DB suite already
  proves verified-email gate, mismatch denial, single-use, and exactly-one
  membership under concurrency (`acceptInvite: concurrent double-click`).
- `packages/mail` (3) and `packages/config` (47): branded vs generic
  rendering, escaping, and tolerant parsing of the generic brand seam.
- Runtime smoke (real `next start`, seeded **test** database, no real mail
  sent): garbage and revoked tokens → neutral page; valid token → sign-in
  links with `returnTo` + prefilled email; new-user signup → "verify your
  email"; a real verification link → `/verify-email?returnTo=` → redirect to
  the invite → "Accept"; a different signed-in user → denied ("different
  account"); explicit accept → membership `ACTIVE` exactly once, invite
  `ACCEPTED` with token cleared, active-tenant cookie set to the invited
  tenant; replaying the token → `INVITE_NOT_FOUND_OR_EXPIRED`; the accepted
  user, holding no role, sees "Access denied" on the admin page (RBAC intact).
- Optional role (§6): `packages/access` (37; +4 real-DB) — `listAssignableRoles`
  excludes OWNER/system/grants-all and other tenants' roles, is tenant-isolated,
  fails closed without `assignment.write`, and works for a non-owner granted it;
  `packages/database` (+3) — the shared `roleIsAssignable` rule is the very
  function Access consumes; `apps/web` (72) — role-less needs only
  `invite.write`, `assignment.write` precedes `createInvite` whenever a role is
  supplied, the role is passed unmodified to the Invites contract, the selector
  is optional. Live (test DB): OWNER / grants-all / system / other-tenant role →
  `INVITE_ROLE_NOT_ASSIGNABLE`; an `invite.write`-only member → role-less invite
  OK, with a role → `PERMISSION_NOT_GRANTED` and no invite row; the sheet
  received only `Inviter`/`Pilot` for the owner and `[]` for that member;
  accepting the pilot invite → membership ACTIVE with role `pilot`.
- Scoped `tsc --noEmit` + `eslint` clean for every touched package.

## References

- ADR-004 (Better Auth boundary), ADR-011 (Tenancy), ADR-015 (Invites — §F
  implemented here), ADR-019 (SINGLE_TENANT scope), ADR-027 (Bootstrap Gate —
  unchanged: invite creation and signup remain gated)
- `docs/design/PROTEUS_DESIGN_SYSTEM.md` (product-owner config precedent)
