# Proteus Product Capabilities Catalog

This document answers one question: **what does Proteus actually deliver
today?** It is the factual inventory of what the repository implements, so the
README, the roadmap, and any other description of Proteus do not have to
rediscover it each time.

It is not marketing copy, an architecture document, a changelog, or a
roadmap. For architecture, read `ARCHITECTURE.md` and `docs/adr/`. For
implementation detail, read the referenced package `AGENTS.md` files.

This document is written in American English (en-US), per the repository
language rule (root `AGENTS.md`), and is not itself localized.

**Verification method:** every capability below was confirmed against the
current repository (source code, canonical docs, and package-level
`AGENTS.md` files) at the time of writing — not assumed from a prior task
description. Where the repository's own documentation was found to be stale
or inconsistent, that is called out explicitly rather than silently
resolved in whichever direction reads better. See "Documentation
discrepancies found" at the end of this document.

## Status legend

| Status | Meaning |
|---|---|
| **IMPLEMENTED** | Exists and is usable as part of the current foundation. |
| **CONFIGURABLE** | Implemented, but meaningful use depends on deployment or external configuration (an API key, an SMTP relay, etc.). |
| **IN PROGRESS** | Work has actually begun but the capability is not complete. |
| **PLANNED** | Documented future capability, not currently part of the delivered product. Never described as already included. |

A capability can be **IMPLEMENTED** overall while naming specific
**CONFIGURABLE** pieces inside it (e.g. authentication is implemented;
Google/Microsoft sign-in within it are configurable).

---

## A. Design System & Theming

### Shared Design System & Theme Presets

**Status:** IMPLEMENTED

**Customer value**
A product built on Proteus starts with a coherent, professionally designed
visual language — not a blank page and not a generic admin-template look —
and can pick from several distinct, pre-built visual identities without any
design work.

**Included**
- A semantic design-token system (`background`, `foreground`, `surface`,
  `card`, `muted`, `border`, `primary`/`accent`, `destructive`, `warning`,
  `success`, `information`, `ring`) that every shared component reads
  through, never a hardcoded value.
- **Ten official Theme Presets**, each with a complete light and dark
  specification: `slate` (default), `modern-minimal`, `mono`,
  `starry-night`, `bold-tech`, `neo-brutalism`, `violet-bloom`,
  `cosmic-night`, `northern-lights`, `supabase`. Presets vary color,
  typography (six of the ten use a distinct, self-hosted typeface instead
  of the shared Inter default), border radius, border weight, and shadow
  treatment within curated limits — never component structure or behavior.
- A working accessibility baseline enforced across every preset/mode
  combination: minimum 4.5:1 text contrast, visible keyboard focus, 44×44px
  minimum interactive target size, `prefers-reduced-motion` support.
- A component set built on shadcn/ui primitives (button, input, select,
  dropdown menu, table, tooltip, popover, sheet, badge, separator, label)
  with consistent, documented usage conventions.

**Configuration**
Choosing a Theme Preset today happens through the codebase (`data-theme`
attribute / preset provider), not through a finished end-customer settings
screen. The in-app **Appearance Selector** that switches presets and color
mode live is explicitly a development/evaluation tool for the design system
itself (its own code labels it "not a final UX decision"), not a shipped
customer-facing preference screen. Persistence today is per-browser
(`localStorage`), not per-account or server-side.

**Planned extensions**
A **Product Theme** brand-override layer — see the dedicated entry below.

**Implementation evidence**
`docs/design/PROTEUS_DESIGN_SYSTEM.md` (Sections 3–9, 20–25);
`apps/web/app/globals.css`; `apps/web/components/theme/`.

---

### Color Mode — Light / Dark / System

**Status:** IMPLEMENTED

**Customer value**
End users get a real, independently designed dark mode (not an automatic
color inversion) and a mode that follows their OS preference, on every
screen and every Theme Preset.

**Included**
Three-way Light / Dark / System switch, live system-preference tracking
with no reload, no flash of unstyled content on load. Color Mode is fully
independent of Theme Preset and of language/locale — changing one never
affects the others (verified directly: switching locale while dark mode is
active leaves the color mode and preset untouched, and vice versa).

**Configuration**
Same caveat as above: switching is currently exposed through the
development/evaluation Appearance Selector, not a finished settings page.

**Implementation evidence**
`docs/design/PROTEUS_DESIGN_SYSTEM.md` Section 4 ("Preset ≠ Color Mode");
`apps/web/components/theme/` (`next-themes`-based); `docs/I18N.md`'s
"Locale independent of Product Theme / Color Mode" table.

---

### Responsive Application Shell

**Status:** IMPLEMENTED

**Customer value**
A product built on Proteus gets a working authenticated application layout
— top bar, primary navigation, main content area, account menu — that
already behaves correctly on desktop and mobile, rather than needing to be
built from scratch.

**Included**
A sticky top bar; a persistent sidebar on desktop that collapses to an
overlay/drawer on mobile; an account menu (avatar/initials, sign-out); an
email-verification banner shown to unverified users; consistent behavior
across every Theme Preset. Navigation labels are configurable content (see
Internationalization) but the shell's structure and mechanism are fixed.

**Configuration**
Navigation *content* (module labels, icons, ordering) is customizable by a
product built on Proteus; the shell *mechanism* itself is not.

**Implementation evidence**
`apps/web/components/shell/` (`topbar.tsx`, `sidebar-nav.tsx`,
`mobile-nav.tsx`, `user-menu.tsx`, `email-verification-banner.tsx`);
`docs/design/PROTEUS_DESIGN_SYSTEM.md` Section 11 and Section 20 (Section
20 is the authoritative record of what was actually built, per that
document's own precedence rule — see "Documentation discrepancies found").

---

### Product Theme — Brand Customization Architecture

**Status:** PLANNED

**Customer value**
Once built, this lets a product built on Proteus apply its own brand
(colors, logo, typeface selection, control shape) on top of a Theme Preset
— without forking or modifying Proteus itself.

**Included**
Nothing at runtime yet. What exists today is a complete, audited
*architecture*: a named list of overridable CSS custom properties (brand
colors, base neutrals, font selection/tracking, control/button/card
shape/shadow), an explicit list of what a Product Theme can never touch
(spacing, motion, component behavior, the accessibility baseline, which
Theme Presets exist), and a documented CSS-specificity mechanism for how an
override would take precedence over its base preset. No override rule is
written in code today, and no product-facing configuration surface exists.

**Configuration**
Not applicable — there is nothing to configure yet.

**Planned extensions**
Runtime implementation of the override mechanism itself; a possible future
per-color-mode override (a product supplying separate light/dark brand
values) is documented as a *possibility*, not committed.

**Implementation evidence**
`docs/design/PROTEUS_DESIGN_SYSTEM.md` Section 15/15.1 — explicitly labeled
"not yet implemented at runtime; architecture and documentation only."

---

## B. Authentication

Auth Foundation v1 is complete and encapsulated behind `@proteus/auth` —
`apps/web` never imports the underlying Better Auth library directly, and
nothing described in this section introduces Organizations, Roles,
Permissions, or Access. The multi-tenant isolation foundation is a separate
capability, documented under Section E ("Multi-Tenant Isolation
Foundation"); Organizations, roles, permissions, and RLS remain unbuilt
(see "Not part of the current foundation," below).

### Account Creation, Login & Session Management

**Status:** IMPLEMENTED

**Customer value**
A working, secure account system out of the box — signup, login, logout,
and session handling — with server-side route protection so a page is never
protected only by hiding a link in the UI.

**Included**
Email/password signup and login; server-managed sessions; logout; every
protected page (e.g. the authenticated dashboard, account security
settings) independently re-verifies the session server-side and redirects
unauthenticated visitors, rather than relying on client-side or
middleware-only checks.

**Implementation evidence**
`packages/auth/src/server/session.ts` (`getAuthenticatedActor()`);
`apps/web/app/page.tsx`, `apps/web/app/account/security/page.tsx` (each
calls `getAuthenticatedActor()` and redirects independently);
`docs/AUTHENTICATION_METHODS.md`.

---

### Email Verification & Password Reset

**Status:** IMPLEMENTED

**Customer value**
Standard account-security hygiene customers expect: proof of email
ownership, and a safe way to recover a forgotten password without weakening
the account.

**Included**
Link-based email verification sent on signup, with a resend option. Login
is currently allowed regardless of verification status (a stricter
"verified-only" policy is left to a future Tenant/Access layer, not part of
the Foundation). Link-based password reset, single-use, expires in one
hour, and **revokes the account's other active sessions** on a successful
reset.

**Implementation evidence**
`docs/AUTHENTICATION_METHODS.md`; `packages/auth/src/server/mail.ts`;
`packages/auth/AGENTS.md`'s "Unverified-email policy" section.

---

### Passwordless Sign-In (Email One-Time Code)

**Status:** IMPLEMENTED

**Customer value**
A password-free login option: a user requests a one-time code by email and
signs in with it — useful as a lower-friction alternative or a fallback
when a user has forgotten their password.

**Included**
A six-digit, single-use, five-minute-lifetime code, rate-limited in
production, sent to the email on file. Deliberately a login method only —
requesting a code for an email with no account never creates one and never
reveals whether the address is registered (a generic response either way).

**Implementation evidence**
`docs/AUTHENTICATION_METHODS.md`; `packages/auth/AGENTS.md`'s "Email OTP"
section; `apps/web/components/auth/email-code-form.tsx`.

---

### Two-Factor Authentication (Authenticator App + Backup Codes)

**Status:** IMPLEMENTED (opt-in, per user)

**Customer value**
Meaningful account-takeover protection: a user can require a time-based
code from an authenticator app (Google Authenticator, 1Password, Authy,
etc.) in addition to their normal sign-in, with single-use recovery codes
for when the device isn't available.

**Included**
TOTP-based two-factor authentication, enabled/disabled by the user from
their account security settings (requires re-entering the current
password); ten single-use backup/recovery codes generated on enable, and
regenerable on demand. Off by default — this is a per-user capability, not
an organization-wide policy (that would be a future Tenant/Access
decision).

**Implementation evidence**
`docs/AUTHENTICATION_METHODS.md`; `apps/web/components/account/two-factor-panel.tsx`;
`apps/web/app/(auth)/two-factor/page.tsx`.

---

### Method-Independent 2FA Enforcement

**Status:** IMPLEMENTED

**Customer value**
A concrete, verifiable security guarantee that is easy to get wrong in most
off-the-shelf auth setups: once a user turns two-factor authentication on,
**every** supported sign-in method honors it — not just the password form.
An identity provider's own MFA is not silently treated as a substitute.

**Included**
If two-factor authentication is enabled, email/password, passwordless email
code, Google OAuth, and Microsoft OAuth sign-ins all require completing the
same authenticator-app or backup-code challenge before a session is
granted — enforced centrally, server-side, not by any client-side check.
Empirically tested end-to-end for the password and passwordless-email
paths (including invalid-code rejection and backup-code completion); the
same server-side mechanism applies structurally to OAuth sign-in
regardless of provider, though the real Google/Microsoft network exchange
itself has not been exercised end-to-end (see "Social Sign-In," below).

**Implementation evidence**
`packages/auth/src/server/two-factor-gate.ts`; `packages/auth/AGENTS.md`'s
"The Proteus 2FA invariant" section; `docs/AUTHENTICATION_METHODS.md`.

---

### Social Sign-In (Google & Microsoft OAuth)

**Status:** CONFIGURABLE

**Customer value**
Lets end users sign in with an existing Google or Microsoft account instead
of creating a new password, when a deployment chooses to enable it.

**Included**
Google and Microsoft OAuth sign-in, each independently optional. Automatic
account linking to an existing email/password account when the provider
confirms the email is verified; sign-in is rejected outright (no duplicate
account is silently created) when it isn't. Microsoft sign-in supports both
personal Microsoft accounts and work/school (Entra ID) accounts by default,
restrictable per deployment.

**Configuration**
Each provider requires its own client ID and secret
(`GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`,
`MICROSOFT_CLIENT_ID`/`MICROSOFT_CLIENT_SECRET`, registered against
`{BETTER_AUTH_URL}/api/auth/callback/{google|microsoft}`). A deployment
with neither configured boots normally with those sign-in options simply
absent — every other authentication method still works.

**Important limitation, stated plainly:** the real Google/Microsoft
authorization exchange has **not** been validated end-to-end in this
environment, because no real OAuth application credentials have been
configured here. The integration is implemented and structurally verified
(hook registration, account-linking policy, the 2FA-enforcement gate all
confirmed against the real code and a running server); the live
provider round trip itself is the one piece that requires a deployment
with real credentials to confirm. Do not represent Google/Microsoft OAuth
as end-to-end tested until that run has actually happened.

**Implementation evidence**
`docs/AUTHENTICATION_METHODS.md`; `packages/auth/AGENTS.md`'s "OAuth" and
"Account linking" sections; `.env.example`.

---

### Authentication backlog (not yet available)

Documented, intentionally deferred — not started, and not to be presented
as available:

- **Passkeys / WebAuthn** — phishing-resistant, passwordless authentication.
  WebAuthn is the underlying browser/platform standard; a passkey is a
  modern, often-synchronizable credential built on it (Face ID, Touch ID,
  Windows Hello, hardware security keys, cross-device sync).
- **SMS one-time codes** — deliberately not planned as a near-term default
  (external provider cost/dependency, weaker security than TOTP/email due
  to SIM-swap risk).
- **Additional OAuth providers** (Apple, GitHub, etc.) — mechanically
  similar to Google/Microsoft; added per-product as needed, not shipped
  speculatively.
- **Enterprise SSO** (OIDC/SAML against a customer's own identity
  provider) — depends on multi-tenant organization support, which has not
  started (see below).

**Implementation evidence:** `docs/AUTHENTICATION_METHODS.md`'s "Backlog"
section.

---

## C. Internationalization

### International-First Foundation

**Status:** IMPLEMENTED

**Customer value**
A product built on Proteus is not locked into English — the entire
authenticated application is translation-driven from the start, and a new
language can be added without redesigning routes, components, or the
application shell.

**Included**
`next-intl`-based localization covering the full authenticated surface:
login, signup, forgot/reset password, email verification, passwordless
email-code sign-in, two-factor challenge and account-security screens,
navigation, and application shell chrome. American English (`en-US`) is
the canonical/default locale; Brazilian Portuguese (`pt-BR`) is the
initial second locale, kept at full key parity. Locale resolution order:
a future persisted user preference (not yet applicable — no such
preference model exists) → a locale cookie set when a user picks a
language → the browser's `Accept-Language` header → `en-US` default.
Translations are consumed correctly in both Server Components
(`getTranslations()`) and Client Components (`useTranslations()`) — no
component was moved to the client merely to support translation.

**Configuration**
Existing authenticated routes (`/login`, `/account/security`, etc.) are
**not** locale-prefixed and are not changed by this work — that is a
deliberate decision for the authenticated application, distinct from a
possible future public marketing/documentation site, which may use
locale-prefixed URLs (`/en/...`, `/pt-br/...`) for SEO. That would be a
separate, later routing decision and does not exist today.

**Coverage:** every operator-visible string in the authenticated application —
the shell, the auth screens, the account/security screen, **and** the Overview
evaluation dashboard and the Appearance Selector — is internationalized through
translation keys. A non-English browser sees the entire authenticated view in
one language. The only literals left are proper nouns (the "Proteus" brand,
authenticator-app names, Theme Preset identifiers) and illustrative metric
*values* on the demo dashboard ("128", "99.98%") — not copy. Locale key parity
between `en-US.json` and `pt-BR.json` is enforced by an automated test
(`apps/web/test/messages-parity.test.mjs`).

**Implementation evidence**
`docs/I18N.md`; `apps/web/messages/{en-US,pt-BR}.json`; `apps/web/i18n/request.ts`;
`apps/web/test/messages-parity.test.mjs`.

---

### Language Switching & Persistence

**Status:** IMPLEMENTED

**Customer value**
An end user can change their language from within the application, and it
stays changed.

**Included**
A language selector in the application shell (English / Português
(Brasil)); switching persists via a server-set cookie, survives a page
refresh and a new browser tab, and never affects Color Mode or Theme
Preset. Verified directly, in both directions (switching to Portuguese and
back to English).

**Implementation evidence**
`apps/web/components/shell/language-switcher.tsx`;
`apps/web/app/actions/locale.ts`.

---

### Localized Transactional Email

**Status:** IMPLEMENTED

**Customer value**
Account emails (verification, password reset, sign-in code) match the
recipient's language, not just the in-app UI.

**Included**
The same locale-resolution logic used for the web UI also resolves the
locale for each transactional email at send time (from the request's
cookie/`Accept-Language`, without needing a Next.js-specific mechanism).
English and Portuguese copy is complete for all three current
transactional email types. Verified end-to-end: real emails triggered in
both locales render fully translated subject lines, body copy, and
call-to-action text.

**Configuration**
Adding a further locale requires adding one more entry to a small,
package-owned message table (see `docs/I18N.md`'s "Adding a new locale"),
a developer task — not an end-user or admin-configurable setting.

**Implementation evidence**
`packages/auth/src/server/mail-messages.ts`,
`packages/auth/src/server/mail-locale.ts`; `docs/I18N.md`'s "Transactional
email localization" section.

---

### Locale-Aware Formatting Foundation

**Status:** IMPLEMENTED (foundation only — not yet exercised by product UI)

**Customer value**
When a product built on Proteus needs to display a date, number, or
currency, the correct locale-aware formatting mechanism is already in
place — a developer doesn't have to introduce a formatting library or
write custom logic.

**Included**
`next-intl`'s formatter (wrapping the native `Intl` APIs), available in
both Server and Client Components. No current screen in the application
actually displays a date, number, or currency yet, so this is
infrastructure ready for use, not a feature in active use today.

**Implementation evidence**
`docs/I18N.md`'s "Formatting" section.

---

## D. Transactional Email Foundation

### Provider-Neutral Mail Delivery

**Status:** IMPLEMENTED (production sending is CONFIGURABLE)

**Customer value**
Account-related emails work out of the box in development with zero setup,
and in production without being locked into a specific email vendor.

**Included**
A single internal send function used by every Proteus-authored email.
SMTP is the transport (self-hostable, no proprietary email API required).
In development, with no SMTP configured, every email is instead captured
to a local file for inspection — no real email is ever sent and no
credentials are needed to develop against auth flows. **No third-party
transactional-email API (e.g. Resend, SendGrid, Amazon SES, Postmark) is
integrated today** — SMTP is the only supported transport currently
implemented; the abstraction is provider-neutral by design, so a specific
provider adapter could be added later behind the same interface, but none
exists yet.

**Configuration**
Production sending requires `SMTP_HOST`, `SMTP_PORT`, and `SMTP_FROM` (plus
`SMTP_USER`/`SMTP_PASSWORD` if the relay requires authentication). A
production deployment with no SMTP configured fails loudly when it tries
to send, rather than silently falling back to local file capture.

**Current use cases:** email verification, password reset, and passwordless
sign-in codes (see Authentication, above; localization covered under
Internationalization, above).

**Implementation evidence**
`packages/mail/AGENTS.md`; `packages/mail/src/server/send-mail.ts`;
`.env.example`.

---

## E. Database & Data Foundation

### Relational Data Foundation

**Status:** IMPLEMENTED (for what currently exists: identity, sessions, and authentication data)

**Customer value**
A product built on Proteus runs on a standard, self-hostable relational
database with version-controlled schema changes — no proprietary managed
database service is required, and schema history is auditable rather than
applied by hand.

**Included**
PostgreSQL as the database, accessed exclusively through Prisma-managed
migrations — schema changes are version-controlled, applied in order, and
never edited retroactively once shared. Database access is isolated behind
a single internal package boundary; application code does not reach the
database directly. Today's schema covers what Authentication needs (user
identity, sessions, linked OAuth accounts, two-factor credentials) plus the
tenancy control plane (`Tenant`, `TenantMembership` — see "Multi-Tenant
Isolation Foundation" below). There is no other product-domain data model
(no organization, billing, roles, or permissions schema) yet, by design.

**Configuration**
Not applicable to a customer directly — this is an operator/deployment
concern (pointing Proteus at a PostgreSQL instance), not an end-user
setting. There is no formally published minimum-supported-PostgreSQL-version
matrix; avoid stating one that isn't documented.

**Implementation evidence**
`packages/database/AGENTS.md`; `ARCHITECTURE.md` Section 9.

---

### Multi-Tenant Isolation Foundation

**Status:** IMPLEMENTED (foundation only — see the precise scope and the
explicit exclusions below)

**Customer value**
A product built on Proteus has a single, enforced data-isolation boundary
from the start: every request resolves to exactly one tenant through one
server-side, fail-closed code path, and tenant-owned data access is designed
so that "forgetting the tenant filter" is caught at multiple independent
layers rather than silently leaking one tenant's data to another.

**Included**
- **`Tenant`** as the mandatory isolation boundary (minimal: id, globally
  unique slug, name, lifecycle status, timestamps — no billing, branding,
  locale, roles, or organization fields) and **`TenantMembership`** as the
  `User`↔`Tenant` association (association only — no role, permission, or
  entitlement).
- A **fail-closed `TenantContext` resolver**: authenticated actor → candidate
  tenant (explicit selector or a first-party `proteus_active_tenant`
  candidate cookie, revalidated every request) → tenant exists → tenant is
  active → the actor is an active member → an immutable context is issued.
  Any missing, ambiguous, or errored step denies with a stable reason code;
  a single-membership user auto-resolves; a user with several memberships and
  no selection is asked to choose (never guessed).
- **Layered enforcement:** a tenant-context-bound repository pattern whose
  methods cannot be given a different tenant; a database-client backstop that
  fails loudly if tenant-owned data is touched with no tenant context; and an
  automated schema check that every model is either explicitly global or
  correctly shaped for tenant ownership.
- A separate, audited **`SystemDataAccess`** path for sanctioned cross-tenant
  or administrative operations, which refuses to run without an operator/
  service identity, a reason, and a correlation id.
- Structured audit log lines for tenant denials, resolution errors, tenant
  selections, and every cross-tenant system operation.

**Not included (do not describe these as implemented, in progress, or
imminent):**
- **Organizations / organization membership / invitations** — a separate,
  optional, **PLANNED** capability with its own future decision record. A
  Proteus product can run indefinitely on tenants + memberships with no
  organization concept at all.
- **Roles, permissions, RBAC, authorization decisions** — `packages/access`
  has not started (PLANNED). Being an active tenant member is not an
  authorization decision.
- **Billing, plans, entitlements** tied to a tenant — not present.
- **PostgreSQL Row-Level Security** — **PLANNED**, not active and not
  configurable. The schema is "RLS-ready" (shaped so a future policy can be
  added), but RLS enforcement, the least-privilege database role, and the
  transaction-scoped tenant context it needs are gated on a dedicated future
  decision record and have not been built.
- A tenant-selection / tenant-switcher **UI**, and any tenant-owned
  product data model — the foundation ships none; a consuming product adds
  its own under the "Product-Owned Persistence" contract below.

**Configuration**
No end-user configuration. Tenants are created through the internal
provisioning path; there is no self-serve tenant creation screen yet.

**Implementation evidence**
`docs/adr/ADR-011-tenancy-foundation-v1.md`; `packages/tenancy/AGENTS.md`;
`packages/database/AGENTS.md`; `ARCHITECTURE.md` Section 7.

---

### Product-Owned Persistence (Product Persistence Foundation v1)

**Status:** IMPLEMENTED (foundation — a transitional v1 bridge; see the precise
scope and the explicit exclusions below)

**Customer value**
A product built on Proteus can add its **own** tenant-scoped domain models,
migrations, and repositories without forking the database layer and without
weakening tenant isolation or audit guarantees. The product owns its domain;
the Foundation stays product-agnostic and keeps owning the database mechanism.

**Included**
- A dedicated area for product model sources —
  `packages/database/prisma/schema/product/**` — inside the Prisma schema
  **folder** (`prisma/schema/` = `datasource.prisma` + `foundation/**` + empty
  `product/**` + `migrations/`). Empty in the Proteus source.
- A narrow public database seam, `@proteus/database/product`, exposing
  `withProductTenantDb(tenantContext, ({ prisma, tenantId }) => …)` — a
  tenant-scoped database handle bound to an already-validated tenant context —
  plus `newId`, the canonical Foundation UUIDv7 generator (ADR-007) so a
  product mints its own entity ids the Foundation way (explicit
  `id String @id @db.Uuid`, no database default, no separate generator).
  A forged context is rejected; a tenant-owned operation outside the callback
  fails closed. The product builds its own repositories on top; it never
  reaches the base client or other database internals (lint-enforced).
- One shared, append-only migration history. Product migrations are named
  `<timestamp>_product_<name>`; a product tenant-owned table's
  `tenant_id → tenant(id)` foreign key (normally `ON DELETE CASCADE`) is
  hand-authored in that migration and verified by an automated check.
- The existing tenant-safety and audit guarantees apply to product models
  unchanged: the structural schema check requires every product model to be a
  well-formed tenant-owned model (non-null `tenant_id uuid`, tenant index,
  tenant-inclusive uniqueness); `withAuditTransaction` still makes a product
  mutation and its `AuditEvent` commit or roll back together.
- `proteus create` run **from** a product that has added its own persistence
  is fail-closed: the next generated product inherits the Foundation schema and
  the empty product scaffolding but **none** of the first product's models or
  `_product_` migrations. Proven end-to-end by a clean-room simulation.

**Not included (do not describe these as implemented, in progress, or
imminent):**
- **Independent Prisma projects / independent migration histories per
  product** — there is exactly **one** datasource, **one** Prisma project,
  **one** generated client, **one** `_prisma_migrations` history. Physical
  project separation is a PLANNED v2 direction with explicit exit criteria.
- **Foundation → derived-product update / sync** — there is still no
  `proteus update` / `sync`. Bringing later Foundation changes (including later
  Foundation migrations) into a product that already authored `_product_`
  migrations is an open architectural question (`ARCHITECTURE.md` §18.2), not a
  delivered capability.
- **PostgreSQL Row-Level Security** — PLANNED, not enabled (unchanged).
- **A Prisma-level relation from a product model to the Foundation `Tenant`
  model** — deliberately not used; the reference is structural (`tenant_id`
  column + a migration-level FK), so product work never edits a Foundation
  schema file.
- Any product domain model shipped **by Proteus itself** — the foundation
  ships none.

**Configuration**
No end-user configuration. This is a development-time contract for building a
product on Proteus; `proteus install` / `doctor` behavior is unchanged (one
`_prisma_migrations`, one client).

**Implementation evidence**
`docs/adr/ADR-018-product-persistence-foundation-v1.md`;
`packages/database/AGENTS.md`; `docs/WORKING_WITH_AGENTS.md`;
`packages/database/test/product-clean-room.test.mjs` (release gate);
`ARCHITECTURE.md` Section 9 and §18.1.

---

### Tenant-Scoped Role & Permission Authorization

**Status:** IMPLEMENTED (foundation — see the precise scope and exclusions
below)

**Customer value**
Every action in a product built on Proteus is authorized by one server-side,
default-deny decision — *may this user, in this tenant, perform this
permission?* — with a stable, explainable reason. A single-operator product
works with zero setup; a multi-role product defines its own roles and
permission vocabulary without changing Proteus.

**Included**
- **Tenant-scoped roles.** A role is a named bundle of permissions within one
  tenant (`key` immutable, display name editable). Proteus ships one
  built-in role — **Owner** — created for every tenant at provisioning, holding
  all permissions in its tenant through an explicit, explainable grant;
  undeletable; its last holder cannot be removed. Every new tenant also gets
  two ordinary default roles: **Admin** (member directory, invitations, and
  assigning non-owner roles — not editing what roles grant) and **Member** (no
  permissions by default). Products define any other roles.
- **Members and Roles pages** in the reference application
  (`/workspace/members`, `/workspace/roles`): list members and their roles,
  invite and revoke invitations, assign and remove a member's roles, remove a
  member from the tenant, and grant or revoke the permissions of non-protected
  roles. Each action is gated by its own server-side permission check; the
  Owner role and system roles cannot be edited.
- **Member removal** (ADR-035, Unreleased). An administrator with
  `proteus.access.assignment.write` can remove a member: in one transaction the
  membership is revoked, the member's roles in that tenant are removed, and a
  durable tenant audit event (`proteus.access.member.removed`) is written. The
  member is refused from their next request on. An Owner (including the last
  one) cannot be removed this way, and an administrator cannot remove
  themselves. A removed user can rejoin only through a new invitation.
- **Product-agnostic permissions.** A permission is a canonical namespaced
  string (`proteus.access.role.write`, `acme.invoice.approve`). Proteus ships
  only its own `proteus.access.*` management vocabulary; a consuming product
  declares its own in code, and a single explicit deployment step reconciles a
  persisted catalog (adding, reactivating, or deactivating — never deleting —
  entries).
- **Assignments.** Users are granted roles through a dedicated assignment
  record (not through tenant membership). A user may hold several roles; their
  effective permissions are the union.
- **A decision API and an enforcement helper**, usable identically from server
  components, server actions, route handlers, and background jobs. Default is
  deny; the environment never changes an "allowed" outcome. Administrative
  changes (create role, grant/revoke permission, assign/unassign role) are
  themselves permission-gated.
- **Isolation by construction.** Authorization data is reachable only through
  Proteus's authorization package; application code cannot grant itself a role
  by writing to the database directly, and a cross-tenant role link is
  impossible at the database-constraint level.
- **Security-decision logging.** Every denied decision and every
  administrative change is logged as a structured line; granted decisions are
  not logged by default (low noise).

**Not included (do not describe these as implemented, in progress, or
imminent):**
- **Attribute-, ownership-, relationship-, or instance-level rules; a policy
  language/engine (ABAC); explicit deny rules.** V1 is role-and-permission
  (RBAC) only, at the permission-type level. These are a separate future
  capability.
- **Direct user→permission grants** (bypassing roles) — deferred.
- **A client-side permission summary** for driving UI visibility — deferred
  until a concrete product needs it. Server-side authorization is the only
  boundary.
- Turning these decisions into **durable audit records** — that is the
  separate Audit foundation (see "Tenant-Scoped Durable Audit" below). Access
  itself only emits operational stdout logs; the application layer bridges the
  audit-worthy mutations.
- **Organizations, teams, groups, enterprise hierarchy, SSO** — Access works
  permanently with tenants + memberships + roles and no organization concept.
- **Entitlement / plan / billing-based access** — not present.
- **PostgreSQL Row-Level Security** — the authorization tables are RLS-ready
  but RLS is not enabled or configurable (see the tenancy entry).

**Configuration**
No end-user configuration. The permission-catalog reconciliation is an
operator deployment step, run when the code permission registry changes — not
on every application start.

**Known limitations**
- A page the user may not open renders a translated "access denied" view with
  **HTTP 200, not 403**.
- The Roles page is not linked from the navigation; it is reached by URL.

**Implementation evidence**
`docs/adr/ADR-012-access-rbac-foundation-v1.md`;
`docs/adr/ADR-029-tenant-roles-v1.md`;
`docs/adr/ADR-030-manage-member-access-v1.md`;
`docs/adr/ADR-031-manage-tenant-role-permissions-v1.md`;
`docs/adr/ADR-035-member-removal-v1.md`;
`packages/access/AGENTS.md`; `packages/database/AGENTS.md`;
`ARCHITECTURE.md` Section 8.

---

### Tenant-Scoped Durable Audit

**Status:** IMPLEMENTED (foundation — see the precise scope and the explicit
exclusions below)

**Customer value**
A product built on Proteus gets a durable, tenant-scoped record of meaningful
actions — *who did what, to which resource, in which tenant, when, with what
outcome*, plus an optional correlation id — that persists independently of
application-log rotation and, where required, is written in the same database
transaction as the change it describes (so there is never a record of a change
that did not happen, nor a change with no record).

**Included**
- Two record types: a **tenant-scoped** audit event (isolated per tenant, with
  cross-tenant reads and writes prevented by construction) and a **global**
  system/control-plane event (tenant provisioning, permission-registry
  synchronization, owner bootstrap), which Proteus writes automatically.
- **Actor and target are recorded as historical snapshots**, not links — an
  audit record stays meaningful and intact after the user or the affected
  resource is deleted.
- **Product-agnostic event names** (`namespace.domain.action`) that a consuming
  product defines in its own code — no registration, no catalog.
- **Bounded, sanitized metadata**: a small JSON context with a strict
  write-time check that rejects (never silently strips) prohibited content —
  passwords, tokens, secrets, credentials, cookies, session values, API keys,
  OAuth/TOTP material — oversized payloads, arrays, and whole-object dumps,
  while allowing ordinary fields and an optional `{ from, to }` change summary.
- **Explicit durability**: a "required" mode where a failed audit write rolls
  the business change back, and a "best-effort" mode where a failed write is
  logged and does not block an already-independent action — the caller must
  choose, there is no hidden default.
- A **minimal read API**: newest-first, cursor-paginated, tenant-scoped, with a
  fixed filter set (event, actor, resource, correlation, outcome, time range).
  Viewing audit history is default-deny and gated by a permission
  (`proteus.audit.read`).

**Not included (do not describe these as implemented, in progress, or
imminent):**
- **Not tamper-proof / not database-immutable / not WORM / no cryptographic
  integrity.** Audit is append-only *by API contract* — the application cannot
  update or delete records through the audit API — but database-level
  enforcement is future work. Make no legal-evidence or compliance claim.
- **An event bus / message queue / outbox / event sourcing / CQRS** — a
  Domain-Events foundation is separate and not built. Audit records are not
  messages; nothing subscribes to them.
- **SIEM, analytics, dashboards, or a query language** — not present.
- **Audit export** (files, PDFs, feeds) — not present; the `proteus.audit.export`
  permission is deliberately not defined yet.
- **IP address / user-agent capture** — not recorded; Audit does not parse HTTP.
- **Retention, anonymization, or legal-hold policy** — not present. Deleting a
  tenant currently deletes its tenant-scoped audit; a future tenant-lifecycle
  decision will revisit that.
- **PostgreSQL Row-Level Security** — the tenant-scoped audit table is
  RLS-ready but RLS is not enabled or configurable.

**Configuration**
No end-user configuration. Recording is automatic where Proteus performs the
action; a consuming product calls the audit API from its own server code.

**Implementation evidence**
`docs/adr/ADR-013-audit-event-log-foundation-v1.md`; `packages/audit/AGENTS.md`;
`packages/database/AGENTS.md`; `ARCHITECTURE.md` Section 9a.

---

### Tenant-Scoped File Storage

**Status:** IMPLEMENTED (foundation — see the precise scope and the explicit
exclusions below)

**Customer value**
A product built on Proteus can store and retrieve files (photos, documents,
generated PDFs) with tenant isolation from day one, without its own code ever
touching a filesystem path, an S3 API, a VPS directory, or a public URL. The
database record and the binary object are separate concerns: metadata and a
server-generated key live in the database; the bytes live in a pluggable
storage backend and never in the database.

**Included**
- A generic **stored-file record** (owned by Proteus) plus a
  consuming-product-owned link from its own entity to that record — not a
  generic "attach anything to anything" system.
- A narrow, **pluggable storage-provider contract** shaped so a future
  S3-compatible backend is a drop-in with no change to any product data model.
  v1 ships a **local filesystem provider**.
- **Server-generated object keys** (never derived from the uploaded filename,
  the browser's declared type, or any client input; never accepted from a
  request); original / display filenames are treated as sanitised metadata
  only and can never become a filesystem path or a response-header injection.
- **Streamed upload** (never buffered whole in memory) with a **server-side
  upload policy** set by the calling product (allowed content types, a maximum
  size, whether an empty file is allowed) — the browser-declared content type
  and the file extension are advisory; the type detected from the file's own
  bytes is what must satisfy the policy. A foundation size ceiling (100 MiB by
  default, configurable) that no policy can exceed. Zero-byte files rejected by
  default.
- A **SHA-256 content hash** of every file, computed in one streaming pass.
- **Authorized, application-streamed download** — no public, permanent, signed,
  or pre-signed URLs. Only a fully-written ("ready") file is served.
- A **two-phase lifecycle** ("pending" then "ready") with automatic
  compensation when the database and the storage backend disagree, and a
  **callable reconciliation** routine (run manually / in maintenance) that
  cleans up stuck pending records and orphaned rows.
- Support for **server-generated files** (e.g. a rendered PDF) through the same
  record, provider, key mechanism, checksum, and lifecycle.

**Not included (do not describe these as implemented, in progress, or
imminent):**
- **An S3 / Cloudflare R2 / MinIO provider** — the contract is shaped for one,
  but v1 has only the local filesystem provider. No cloud SDK dependency.
- **Public, permanent, signed, or pre-signed URLs; a CDN.** Files are only
  reachable through an authorized application stream.
- **Direct-to-cloud (pre-signed) upload; resumable / chunked upload.**
- **Malware / virus scanning** — not present; the lifecycle has a seam for a
  future scan step, nothing more.
- **Backups of stored objects.** Files v1 does not back up anything.
- **Legal-evidence or tamper-proof integrity** — the SHA-256 is a content hash
  only, not proof of time, signer, or chain of custody.
- **Permanent retention guarantees; deletion/legal-hold/privacy lifecycle.**
- **Encryption-at-rest guarantees** beyond whatever the storage backend / host
  provides.
- **Image processing, thumbnails, OCR, transcoding.**
- **Deduplication** (cross-tenant or same-tenant) and **per-tenant storage
  quotas / billing.**
- **A file-manager UI or a generic polymorphic attachment system.**
- **PostgreSQL Row-Level Security** — the stored-file records are RLS-ready but
  RLS is not enabled or configurable; the physical storage layer needs its own
  provider-side isolation independently of the database.
- Deleting a tenant currently removes its stored-file **metadata** but not the
  **physical objects** — orchestrated physical cleanup on tenant deletion is a
  future capability.

**Configuration**
Operator/deployment only: `PROTEUS_STORAGE_PROVIDER` (`local`),
`PROTEUS_STORAGE_LOCAL_ROOT` (an absolute path that must be outside any
web-served directory), and an optional `PROTEUS_STORAGE_MAX_BYTES` ceiling.
No client-visible setting.

**Implementation evidence**
`docs/adr/ADR-014-files-storage-foundation-v1.md`; `packages/files/AGENTS.md`;
`packages/database/AGENTS.md`; `ARCHITECTURE.md` Section 9b.

---

### Tenant Invitations

**Status:** IMPLEMENTED (foundation — see the precise scope and the explicit
exclusions below)

**Customer value**
An authorized member of a workspace (tenant) can invite another person by email
into that same workspace, optionally with one starting role, so a product built
on Proteus is multi-user from day one — without building invitation security,
token handling, email identity binding, or membership/role bookkeeping itself.
This is a **Proteus tenant invitation**; it is not the same thing as a Better
Auth "organization" invitation, and organizations are not involved.

**Included**
- A **secure single-use invite token**: 256 bits of randomness, delivered only
  in the invitation link, **stored only as a SHA-256 hash**, and cleared once
  the invitation reaches a final state.
- **Verified-email binding**: acceptance requires an authenticated session whose
  **verified** email address matches the invited address. Holding the link is
  never enough. Works for password and social-sign-in accounts alike.
- **One optional initial role** per invitation, applied on acceptance. A normal
  invitation **can never grant the owner role** (or any system / all-powerful
  role) — rejected both when the invitation is created and when it is accepted.
- **Transactional acceptance**: creating (or reactivating) the membership,
  applying the initial role, marking the invitation accepted, and writing the
  durable audit record all succeed together or not at all. If the intended role
  is no longer valid at acceptance time, the whole acceptance fails — no partial
  membership.
- **Revoke, resend, and decline.** Resend rotates the token (the old link stops
  working). Decline lets the recipient explicitly say no; a fresh invitation can
  follow.
- **Configurable expiry** (default 72 hours) — derived, with no background jobs.
- **A small per-address cooldown** on creating/resending invitations to the same
  address (default 60 seconds) as a basic anti-spam measure.
- **Generic, localized invitation email content** (US English and Brazilian
  Portuguese) that a product can use as-is or replace with its own branded copy.
- **Durable audit** for invitation created / revoked / accepted / declined.
- A **tenant-scoped administration API**: create, list (newest-first, paged),
  view, revoke, resend. Invitation tokens are never exposed in any response.
- **Account-enumeration-safe** public errors — the acceptance flow never reveals
  whether an email address already has an account.
- A **ready-made acceptance page** (`/invite/[token]`) that composes the
  existing sign-in / sign-up pages and returns the user to the invitation
  afterwards, plus an invite form and revoke action on the Members page.
- **Product mail branding**: application name, logo, support address, and
  footer text for transactional and invitation email, set through
  `PROTEUS_APP_NAME`, `PROTEUS_MAIL_LOGO_URL`, `PROTEUS_MAIL_SUPPORT_EMAIL`,
  and `PROTEUS_MAIL_FOOTER_TEXT`.

**Not included (do not describe these as implemented, in progress, or
imminent):**
- **Bulk invitations, CSV import, email-domain allowlists, approval workflows,
  per-tenant email templates.**
- **Organizations / organization membership** — a separate, optional, not-started
  capability (see "Not part of the current foundation" below).
- **Guest accounts, time-limited or expiring memberships.**
- **Owner / co-owner transfer** — a separate future capability.
- **Seat / license billing** tied to invitations or membership.
- **Invitation analytics or reporting.**
- **Asynchronous / queued email delivery or automatic retries** — delivery is
  synchronous; if the email fails to send, the invitation still exists and can
  be resent. There is no background worker.
- **SCIM, enterprise directory sync, SSO-driven provisioning.**
- **A general rate-limiting platform** — only the per-address cooldown exists.
- **Multiple initial roles per invitation.**
- **PostgreSQL Row-Level Security** — the invitation records are RLS-ready but
  RLS is not enabled or configurable.
- A previously **removed** member can be brought back only through a new
  authorized invitation they accept with a verified matching email (and it is
  audited); there is no permanent-ban concept beyond "removed".

**Configuration**
Operator/deployment only: `PROTEUS_INVITE_TTL_HOURS` (default 72, range 1–720)
and `PROTEUS_INVITE_RESEND_COOLDOWN_SECONDS` (default 60, range 0–3600). No
secrets, no client-visible setting.

**Implementation evidence**
`docs/adr/ADR-015-invites-foundation-v1.md`;
`docs/adr/ADR-028-tenant-invite-acceptance-web-flow-and-mail-branding-v1.md`;
`packages/invites/AGENTS.md`; `packages/database/AGENTS.md`;
`ARCHITECTURE.md` Section 9c.

---

### Platform Admin, User Access Scope, and Bootstrap Gate

**Status:** IMPLEMENTED (command line and server API only — no web interface)

**Customer value**
A fresh installation cannot be taken over by whoever signs up second: only one
bootstrap user may register until a Platform Admin exists, and that Platform
Admin must have a verified email and two-factor authentication enabled.

**Included**
- **One Platform Admin per installation**, enforced by the database schema,
  separate from tenant roles. Eligibility (verified email, 2FA enabled) is
  re-checked live on every use. Assigned with
  `pnpm proteus platform-admin:set`.
- **No implicit tenant access for the Platform Admin** (ADR-033, Unreleased):
  the Platform Admin reaches a tenant only through an ordinary membership and
  holds only the roles that tenant assigned. Support access is granted by the
  tenant's administrator through an invitation and withdrawn by removing the
  member. *Breaking for products derived earlier:* the previous cross-tenant
  override (ADR-019) is gone.
- **User access scope**: each user is `SINGLE_TENANT` (default — at most one
  active membership) or `MULTI_TENANT`. Changing the scope is a server API
  (`setUserAccessScope`) restricted to the Platform Admin; there is no command
  or page for it yet.
- **Bootstrap gate**: until a Platform Admin is assigned, a second user cannot
  be created through sign-up, social sign-in, or an invitation.

**Not included**
- A platform-administration web interface (user list, tenant list, tenant
  creation, scope changes).
- More than one Platform Admin, or delegated platform roles.

**Implementation evidence**
`docs/adr/ADR-019-user-access-lifecycle-platform-admin-v1.md`;
`docs/adr/ADR-027-platform-admin-bootstrap-gate-v1.md`;
`packages/access/src/server/platform-admin.ts`;
`packages/auth/src/server/bootstrap-gate.ts`.

---

### Tenant Member Directory

**Status:** IMPLEMENTED

**Customer value**
A product can list the people in the current tenant (for an assignee picker,
for example) without reading identity tables directly.

**Included**
- `listTenantMembers(tenantContext, page?)` and
  `getTenantMember(tenantContext, userId)` from `@proteus/directory/server`,
  returning safe display fields only (user id, name, email) for ACTIVE
  members, gated by `proteus.directory.read`.

**Implementation evidence**
`docs/adr/ADR-023-tenant-member-directory-v1.md`;
`packages/directory/`.

---

### Product Development Contracts

**Status:** IMPLEMENTED

**Customer value**
A team (or a coding agent) building a product on Proteus has named places and
entry points for its own code, UI, permissions, and tests, so product work does
not require editing foundation internals.

**Included**
- **Product-owned code root**: `product/<product-name>/` is a reserved
  workspace root, empty in this repository and never inherited by
  `proteus create` from a derived product (ADR-020).
- **Shared UI package**: `@proteus/ui` owns the shadcn-based primitives and a
  form-composition layer used by both `apps/web` and product packages
  (ADR-025).
- **Permission registry runtime contract**: `ensureActivePermissionRegistry`
  activates the Foundation + product permission set idempotently in each
  server module graph (ADR-024).
- **Product test support**: test-only entry points create a disposable user,
  tenant, and membership for negative cross-tenant tests, and an audit context
  for testing audited mutations (ADR-021, ADR-022). They refuse to run unless
  `NODE_ENV === "test"`.
- **Test database safety**: database-writing tests run only against an
  explicit `TEST_DATABASE_URL` that is distinct from `DATABASE_URL` and was
  stamped by `pnpm proteus test-db:init` (ADR-026).

**Implementation evidence**
`docs/adr/ADR-020` … `ADR-022`, `ADR-024` … `ADR-026`; `product/README.md`;
`packages/ui/AGENTS.md`; `packages/database/src/test-database-safety.ts`.

---

## F. Application Foundation

### Modern Application Stack

**Status:** IMPLEMENTED

**Customer value**
A product built on Proteus starts on a current, actively maintained web
stack rather than something a team will need to migrate off of soon.

**Included**
Next.js (App Router), React, and TypeScript throughout; Tailwind CSS and
shadcn/ui for styling and component primitives; a pnpm-workspace/Turborepo
monorepo that keeps reusable capabilities (`packages/*`) cleanly separated
from the application that consumes them (`apps/web`), enforced by
directional dependency rules (packages never depend on apps).

**Implementation evidence**
`ARCHITECTURE.md` Sections 3–4; root `package.json`/`pnpm-workspace.yaml`.

---

### Security-Oriented Server/Client Boundaries

**Status:** IMPLEMENTED

**Customer value**
Reduces an entire class of real-world security mistakes (secrets or
privileged logic accidentally shipped to the browser) by construction
rather than by developer discipline alone.

**Included**
Server-only code is enforced at the module level (a client-bundle build
fails if server-only logic leaks in); the application never imports the
underlying authentication library directly, only Proteus's own facade;
environment configuration (database connection, auth secret, SMTP, OAuth
credentials) is validated once at startup and fails loudly on
misconfiguration rather than degrading silently. Confirmed directly: no
secret values are present in the built client-side JavaScript bundle.

**Implementation evidence**
`packages/auth/AGENTS.md`; `packages/config/src/server/*.ts`;
`ARCHITECTURE.md` Section 6.

---

### Reverse-Proxy Origin Compatibility (opt-in)

**Status:** CONFIGURABLE

**Customer value**
Optional compatibility mode for affected CyberPanel/OpenLiteSpeed reverse
proxy deployments. That specific proxy stack duplicates the browser `Origin`
request header on the way to the Node backend. A standards-compliant
CSRF/origin check correctly rejects it — breaking signup and login — and
Next.js's Server Action origin check cannot even parse it, so every Server
Action (e.g. switching the interface language) fails with an error screen.
Rather than weakening those checks or requiring a different proxy, a
deployment behind such a proxy can turn on a narrow, documented compatibility
mode and keep strict origin validation intact on both paths.

**Included**
- A single server-side setting, `PROTEUS_PROXY_COMPAT`, **disabled by
  default**. With no value set, behavior is unchanged and the browser
  `Origin` header reaches every check exactly as received.
- One mode, `cyberpanel-ols`, with **one shared normalization rule** applied
  at two ingress points — before Better Auth's API-route check, and (via an
  `apps/web` Proxy) before Next.js's Server Action check. An exact
  byte-identical duplicate of the genuine `Origin` value is collapsed back to
  one; anything else — mixed values, malformed values, a single value, no
  `Origin` — is passed through untouched.
- It makes no trust decision: whether the resulting origin is allowed is
  still decided solely by each framework's own trusted/allowed-origin list. A
  duplicated *untrusted* origin is still rejected. No hostname is hardcoded.
- Server-side only; never shipped to the browser bundle.

**When not to enable it:** any other proxy (or none); when the proxy can be
configured to forward a single `Origin`; when the backend already receives
one `Origin`. This is a compatibility shim for a known vendor defect, not
general "OpenLiteSpeed support." See
[`docs/HOSTING_COMPATIBILITY.md`](HOSTING_COMPATIBILITY.md) for the operator-facing
hosting compatibility matrix (CyberPanel/OpenLiteSpeed is the first validated
environment).

**Implementation evidence**
[ADR-009](adr/ADR-009-reverse-proxy-origin-compat.md); `docs/PROXY_COMPATIBILITY.md`;
`packages/config/src/proxy-compat.ts` (shared rule);
`packages/config/src/server/proxy-compat-env.ts`;
`packages/auth/src/server/handlers.ts` (guard #1);
`apps/web/proxy.ts` (guard #2);
`packages/config/test/proxy-compat.test.mjs`,
`packages/auth/test/proxy-compat.test.mjs`.

---

### Project Initialization

**Status:** IMPLEMENTED (foundation — see the precise scope and the explicit
exclusions below)

**Customer value**
A team with authorized access to the Proteus source runs one command to create a
clean, independent product source tree — ready for dependency installation and
the application installer — instead of hand-copying files and risking that
secrets, Git history, or build artifacts leak into the new project.

**Included**
- `proteus create <destination>` — copies an **explicit allowlist** of
  foundation source (`apps/`, `packages/`, `tooling/`, `docs/`, and root
  configuration) into a new directory, fail-closed: anything not on the
  allowlist is not copied, and when the source is a Git repository every copied
  file must be tracked and its **committed** content is what is written (an
  uncommitted local edit is never silently included).
- A **zero-dependency** entrypoint that runs on a pristine checkout with no
  dependency installation or build, plus the same behavior as a subcommand of
  the `proteus` CLI and as a root `create-project` script.
- **Safe exclusions** — Git history and configuration, `node_modules`, every
  `.env` file (the `.env.example` templates are kept), build output, caches,
  local file storage, captured development email, installer runtime state, and
  local editor / AI-tooling state are never copied; symlinks are never followed.
- **Governance and documentation are inherited** — `AGENTS.md`, `CLAUDE.md`,
  `ARCHITECTURE.md`, and the full `docs/` tree (every architectural decision
  record) come across so the new project can safely extend the foundation.
  Reserved `docs/internal/` and `docs/commercial/` paths are held back for
  future maintainer-only material.
- **Destination protection** — refuses a non-absolute, system, shallow, or
  symlinked destination; a destination inside the source (or the source inside
  it); and any **non-empty** destination. There is no merge, overwrite, or
  `--force`. The copy is atomic — a failure leaves the destination untouched.
- **Source provenance** — writes a committed, secret-free `proteus.source.json`
  recording the exact Proteus commit the tree was created from, and the release
  tag **only** when the source is exactly that release (a later commit records
  no release, never a mislabelled one).
- **`--dry-run`** — shows the full plan (what would be copied, what is excluded,
  the provenance, ownership warnings, next steps) and writes nothing.
- **Root-ownership warning** — when run as `root`, warns that the new directory
  must be owned by the application's runtime user; it does not change ownership.
- Minimal identity update — the new project's root `package.json` `name` (and,
  with a supplied display name, its `description`); the `@proteus/*` foundation
  package names are unchanged.

**Not included (do not describe these as implemented, in progress, or
imminent):**
- GitHub or repository provisioning, licensing, entitlement checks, payments, or
  any source delivery / authentication mechanism — `proteus create` begins from
  a source you already have.
- Automatic `git init`, commits, or remote configuration — the new project has
  no Git repository until the operator creates one.
- Dependency installation (`pnpm install`) or running the application installer —
  these remain separate, operator-controlled steps.
- Upstream synchronization, a `proteus upgrade` / `proteus diff`, or a non-Git
  release-artifact pipeline — the provenance file is written to make these
  possible later; none are built.
- Package-namespace rebranding, deployment, or server provisioning of any kind.

**Configuration**
`proteus create <destination> [--name "<Display Name>"] [--slug <slug>]
[--source <path>] [--dry-run] [--yes] [--non-interactive] [--allow-dirty]
[--json]`. Runs from an authorized local Proteus source with Node ≥ 20; Git is
used read-only when present and is not required.

**Implementation evidence**
`docs/adr/ADR-017-project-initialization-foundation-v1.md`;
`docs/PROJECT_INITIALIZATION.md`; `tooling/installer/create.mjs`,
`tooling/installer/create-core.mjs`, `tooling/installer/template-manifest.mjs`,
`tooling/installer/src/create.ts`; `proteus.template.json`;
`ARCHITECTURE.md` Section 14b.

---

### Application Bootstrap / Installer

**Status:** IMPLEMENTED (foundation — see the precise scope and the explicit
exclusions below)

**Customer value**
A team standing up a new Proteus-derived SaaS instance runs one command to
prepare the application — environment configuration, secrets, database
migrations, permission catalog, local file storage and health checks — instead
of repeating fragile manual steps. It is safe to re-run, and it never touches
the server infrastructure around the application.

**Included**
- An **interactive** installer and an **automation-friendly non-interactive**
  mode (flags + environment), both producing the same validated configuration —
  suitable for a person or a scripted pipeline.
- **Database connectivity validation** for an existing database — supplied
  either as a full connection URL or as friendly interactive fields (host,
  port, database, user, password with hidden input, SSL), which the installer
  assembles into the connection string for you. It checks the database is empty
  or an existing Proteus schema and refuses to touch an unrelated non-empty
  database. It makes no assumption about how the database was created.
- **Optional, least-privilege database + role creation** (opt-in) using a
  separate administrative connection that is held in memory only — the created
  application role is not a superuser and cannot create other roles or
  databases. Nothing is ever dropped, recreated, or truncated.
- **Environment-file setup**: writes the application and database `.env` files
  atomically with restrictive permissions, generates a strong authentication
  secret if one is absent, **never overwrites an existing value**, backs up any
  existing file, and never prints a secret.
- **Schema migrations** via the safe deploy workflow (never the development
  workflow); migration drift or failure stops the run with a clear message and
  no partial rollback.
- **Prisma client generation** — a generation failure stops the installation
  (fail-closed) unless the operator explicitly skips it.
- **Permission-catalog synchronization** — the Proteus core permissions plus,
  optionally, a product's own permission list supplied through a small project
  file. This runs at install/deploy time, never on application boot.
- **Local file-storage configuration**, including an optional gated creation of
  the storage directory with safe permissions, validated to be outside the
  repository and any web-served directory. If the installer is run as `root`
  while the application runs as a different user, it warns that ownership /
  permissions must be verified for that user — it does not change ownership.
- **Structural mail-configuration validation** — it checks the SMTP settings are
  internally consistent; it never connects to a mail server and never sends a
  message.
- An **optional, audited first workspace/owner bootstrap**: the operator signs
  up and verifies their email through the normal authentication flow, then the
  installer attaches owner access to that verified account through the audited
  administrative path. Safe to repeat: running the same command again when
  that workspace already has that owner changes nothing; if the workspace
  already belongs to a different owner it fails with a clear message rather
  than reassigning ownership. The installer never creates a login account
  itself and never issues an owner invitation.
- A read-only **`doctor`** health command (PASS / WARN / FAIL, JSON output) that
  never changes anything.
- A **`--dry-run`** mode that writes nothing and shows a real, read-only
  preview (including the permission-catalog difference).
- **Idempotent re-runs** driven by the real state of the system, plus a
  secret-free runtime provenance file (`.proteus/instance.json`) recording how
  and when the instance was installed — the installer/tool version and a copy of
  the product's source provenance (which Proteus commit / release the source
  came from, read from `proteus.source.json`). Installer and source identity are
  kept separate; if source provenance cannot be determined it is recorded as
  "unknown" rather than guessed.

**Not included (do not describe these as implemented, in progress, or
imminent):**
- **VPS / server provisioning of any kind** — DNS, Cloudflare, CyberPanel,
  OpenLiteSpeed or any reverse proxy, systemd, TLS certificates, firewall,
  Linux package installation, PostgreSQL **server** installation or upgrades,
  Node.js installation, Docker, OS hardening.
- **Database backup or restore.**
- **CI/CD, deployment automation, or deployment recipes** (a `docs/deployment/`
  stub exists; recipes are future documentation, not automation).
- **Production hardening or an automatic upgrade manager.**
- **Customer onboarding / signup** — the installer prepares one deployed
  instance; customer users and workspaces come from normal product operation.
- **Organizations, Jobs/Queue, S3/R2/MinIO, a test-email send, or a destructive
  reset command.**
- It makes **no database schema change** and adds **no migration**.

**Configuration**
Install-time only, never persisted: `PROTEUS_INSTALL_ADMIN_DATABASE_URL` (used
only with the opt-in database-creation mode). The installer writes the standard
runtime variables into `packages/database/.env` and `apps/web/.env`. Its
`pg` PostgreSQL driver dependency is scoped to the installer and never reaches
the application runtime.

**Implementation evidence**
`docs/adr/ADR-016-install-bootstrap-foundation-v1.md`;
`tooling/installer/` (`@proteus/installer`, bin `proteus`);
`tooling/installer/AGENTS.md`; `@proteus/database/installer`;
`docs/deployment/README.md`; `ARCHITECTURE.md` Section 14a.

---

## Not part of the current foundation

The following are part of Proteus's longer-term direction but have **not
started** in this repository. They must not be described as implemented,
in progress, configurable, or imminent in any description of Proteus:

- **Organizations / organization membership** — a separate, **optional**
  capability (`docs/adr/ADR-011` and `docs/adr/ADR-012` make it explicitly not
  required, not part of the initial tenancy or access sequence). Not started; a
  future dedicated decision record will define it and any relationship to
  `Tenant`. Multi-tenant *isolation*, *role/permission authorization*, and
  *tenant invitations* are implemented (see "Multi-Tenant Isolation Foundation",
  "Tenant-Scoped Role & Permission Authorization", and "Tenant Invitations"
  above) — but organizations, tenant billing, and PostgreSQL RLS are not.
  **Tenant invitations are Proteus-owned and distinct from Better Auth
  "organization" invitations** (`docs/adr/ADR-015`, refining `docs/adr/ADR-004`);
  the latter would only exist if an Organizations capability is ever built.
- **Entitlements / plan- or billing-based access** — not built. Access v1
  keeps Permission, Policy, and Entitlement distinct; only Permission (via
  roles) exists (`docs/adr/ADR-012`).
- **Contextual policy / ABAC, instance-level rules, a policy engine, direct
  user→permission grants, a client permission summary** — deferred; each is a
  separate future decision record (`docs/adr/ADR-012`).
- **PostgreSQL Row-Level Security** — PLANNED (`docs/adr/ADR-011`..`ADR-014`).
  The tenancy, access, audit, and file-storage schemas are RLS-ready, but RLS
  is not enabled or configurable and is gated on a dedicated future decision
  record.
- **S3 / Cloudflare R2 / MinIO storage; public / signed / pre-signed URLs; a
  CDN; direct-to-cloud or resumable upload; malware scanning; object backups;
  deduplication; storage quotas; a file-manager** — the **file-storage
  foundation** (see "Tenant-Scoped File Storage" above) is implemented with a
  local filesystem provider only; all of these are explicitly not built
  (`docs/adr/ADR-014`). Physical cleanup of stored objects when a tenant is
  deleted is future work (a Tenant Lifecycle decision record).
- **Domain events / event bus / outbox** — a separate future foundation
  (`docs/adr/ADR-013` §1). The **durable audit** capability (see
  "Tenant-Scoped Durable Audit" above) is implemented, but it records history;
  it is not a message bus, and Audit export / retention / anonymization /
  IP-user-agent capture / database-level immutability are not built.
- **Billing, subscriptions, credits, API keys, webhooks, background jobs, and
  a platform-administration web interface** — all explicitly listed as deferred, not-yet-scaffolded capabilities
  in `ARCHITECTURE.md` Section 5; none exist in this repository in any form.
  (File storage is now implemented as a foundation — see "Tenant-Scoped File
  Storage" above — with the exclusions listed there.)
- **Independent per-product Prisma projects / migration histories, and any
  Foundation → derived-product update / sync operation** — Product-Owned
  Persistence (see "Product-Owned Persistence" above) is implemented as a
  transitional v1 on **one** shared Prisma project and **one** migration
  history. Physical project separation is a PLANNED v2 direction
  (`docs/adr/ADR-018` §9), and pulling later Foundation changes into an
  already-derived product remains an open architectural question
  (`ARCHITECTURE.md` §18.2) — not a delivered capability.

---

## Known gaps

Verified gaps that matter when evaluating Proteus today:

- **Google and Microsoft sign-in** are implemented but have not been validated
  end to end with real provider credentials.
- **Sign-in, password reset, and the two-factor gate have no automated
  end-to-end tests**; the two-factor gate was verified manually
  (`packages/auth/AGENTS.md`).
- **Account settings** are limited to the two-factor panel: no password,
  email, or profile change, and no account deletion.
- **No platform-administration web interface**; Platform Admin and first-tenant
  setup are command-line steps.
- **Tenant isolation is enforced in the application layer only**; PostgreSQL
  row-level security is planned.
- **No update mechanism** for products already created from Proteus
  (`ARCHITECTURE.md` §18.2). A manual, whole-release process is decided in
  `docs/adr/ADR-032` (ACCEPTED — not implemented, not yet rehearsed).
- **Version identity is inconsistent**: `proteus --version` reports `0.1.0` on
  the `v0.2.0` release (ADR-034, pending).
- **Not production-hardened**: no backup/restore tooling, metrics, tracing,
  queued email, or container images.

---

## Documentation discrepancies found

Both discrepancies originally recorded here have since been corrected at
the source, in a dedicated documentation-consistency cleanup:

1. ~~Root `README.md`/`ARCHITECTURE.md` describing a pre-scaffold, "no
   application code exists" state.~~ **Resolved.** `README.md`'s "Current
   Status" section and `ARCHITECTURE.md`'s Section 16 now state the
   verified current implementation (working application foundation, Design
   System, Auth Foundation v1, Internationalization Foundation v1,
   PostgreSQL/Prisma persistence). Section 16 has since been updated again
   for Tenancy Foundation v1 (ADR-011): the multi-tenant isolation
   foundation is now implemented, while Organizations, `packages/access`,
   and PostgreSQL RLS have not started.
2. ~~`docs/design/PROTEUS_DESIGN_SYSTEM.md` Sections 11 and 18 headed
   "Conceptual only — no implementation."~~ **Resolved.** Both section
   introductions now state plainly that the Application Shell and the
   Appearance Selector are implemented in `apps/web` (per Section 20),
   while still correctly noting the Appearance Selector remains an
   evaluation tool with `localStorage`-only persistence, not a finished
   customer-facing settings feature — no design decision or historical
   content in either section was altered.

3. ~~This catalog omitting the capabilities delivered by ADR-019 through
   ADR-031 (Platform Admin, bootstrap gate, member directory, default tenant
   roles, the Members / Roles / invite-acceptance pages, mail branding, and
   the product development contracts), and describing invitations as having
   no acceptance page.~~ **Resolved** in the public-release preparation, by
   checking each entry against the code.

No other disagreement between documentation and implementation is currently
known for the capabilities recorded in this catalog.
