# Backlog — Foundation Stabilization

Status: OPEN. A living backlog for stabilizing and evolving Proteus as an
independent foundation. Created 2026-12-24 from the foundation adherence audit
(`docs/audits/FOUNDATION-ADHERENCE.md`) and the architect decisions FQ-1 to
FQ-7. Nothing here is implemented unless an item says so.

This backlog is not tied to any consuming product's roadmap. It has no dates
and no delivery commitments. Items are taken one at a time, in priority
order, and each one still goes through the normal rules: an ADR when a
contract changes, tests, and an update to `docs/PRODUCT_CAPABILITIES.md` and
`CHANGELOG.md` when behavior changes.

Related records, not duplicated here:
- `docs/BACKLOG_PILOT_DEPLOYMENT.md` — findings from the first real deployment
  (ownership after `create`, low-resource builds, manual deployment, local
  PostgreSQL bootstrap, web installer, production readiness / email gate,
  custom-domain sender). Items below link to it where they overlap.
- `ROADMAP.md` — the public, high-level direction.

## How to read an item

Each item has an ID and these fields: **Type**, **Status**, **Evidence**,
**Risk**, **Priority**, **Depends on**, **Minimal recommendation**, and
**Done when**.

| Type | Meaning |
|---|---|
| Confirmed weakness | A behavior in the current code that the accepted decisions say must change. |
| Potential risk | Not confirmed; needs verification before it is treated as a defect. |
| Functional gap | A capability that most products need and that does not exist. |
| Improvement | Makes an existing guarantee easier to keep or to check. |

Priority within a front: **High**, **Medium**, **Low**.

**Security reporting.** This repository is public. A suspected vulnerability
must not be described in detail here or in a public issue before it is fixed.
Report it through a private channel (see SEC-OPS-04). Items below describe
risks at the level needed to plan the work, not to reproduce a problem.

---

## Priority 1 — Security and authorization

### Identity and authorization

**SEC-ID-01 — Remove the Platform Admin override completely.**
- Type: Confirmed weakness. Status: implemented (ADR-033, Unreleased); the
  real-database tests pass locally against a stamped test database (ADR-026);
  CI run pending.
- Evidence (before the fix): `packages/tenancy/src/resolve.ts` (step 5 and
  `validateTenantSelection`); `packages/access/src/server/authorize.ts`
  (eligibility checked before the role lookup).
- Risk (before the fix): the Platform Admin could act in any ACTIVE tenant
  without a membership, and had every permission even inside a tenant where it
  was a member with a limited role.
- Priority: High. Depends on: none (SEC-ID-02 to end support access cleanly).
- Minimal recommendation: implement ADR-033 — remove both behaviors, narrow
  `accessBasis` and the reason codes, record the breaking change.
- Done when: a Platform Admin without a membership is refused; a Platform
  Admin with a limited role is refused a permission that role lacks; no
  `PLATFORM_ADMIN_OVERRIDE` remains in runtime code.

**SEC-ID-02 — Membership revocation.**
- Type: Functional gap. Status: implemented (ADR-035, Unreleased);
  `packages/access/test/member-removal.test.mjs` passes locally against a
  stamped test database (ADR-026); CI run pending.
- Evidence (before the fix): `TenantMembershipStatus.REVOKED` existed
  (`prisma/schema/foundation/tenancy.prisma`); no operation set it. Only role
  removal and invitation revocation existed.
- Risk: a member cannot be removed from a tenant; support access granted by
  invitation cannot be fully withdrawn.
- Priority: High. Depends on: a short ADR extending ADR-030.
- Minimal recommendation: one audited operation that sets the membership to
  REVOKED and removes its role assignments in one transaction, with the
  existing OWNER protections; a "Remove" action on `/workspace/members`.
- Done when: a removed member is refused on the next request; the last OWNER
  cannot be removed; the event is in the tenant audit log.

**SEC-ID-03 — Effect of revocation on existing sessions.**
- Type: Potential risk. Status: not verified.
- Evidence: tenant resolution checks the membership on every request
  (`resolve.ts`), which should end access immediately; not covered by a test.
- Risk: if any path caches the tenant context, a removed member could keep
  access until the session ends.
- Priority: High. Depends on: SEC-ID-02.
- Minimal recommendation: a test that a session opened before revocation is
  refused right after it.
- Done when: that test runs in CI.

**SEC-ID-04 — Support accounts get only the roles granted.**
- Type: Confirmed weakness (consequence of SEC-ID-01). Status: implemented
  with SEC-ID-01; CI run pending with it.
- Evidence: ADR-033 §3; current override grants every permission to the
  Platform Admin even when invited with a limited role.
- Risk: invitation-based support is not limited until SEC-ID-01 ships. Until
  then, do not rely on invitations to limit the Platform Admin's account.
- Priority: High. Depends on: SEC-ID-01.
- Minimal recommendation: covered by the SEC-ID-01 tests.
- Done when: SEC-ID-01 is done.

**SEC-ID-05 — Session management and revocation.**
- Type: Functional gap. Status: not implemented (Better Auth stores sessions
  in the database; Proteus exposes no session list or "sign out everywhere").
- Evidence: `docs/PRODUCT_CAPABILITIES.md`, "Known gaps" (account settings).
- Risk: a user cannot end a session on a lost device; an administrator cannot
  end a compromised account's sessions.
- Priority: Medium. Depends on: none.
- Minimal recommendation: use Better Auth's own session APIs behind the
  `@proteus/auth` facade; a list-and-revoke panel in account settings.
- Done when: a user can see and end their sessions; covered by a test.

**SEC-ID-06 — Mandatory email verification policy.**
- Type: Improvement. Status: decided as optional today (sign-in is allowed
  with an unverified email; invitations already require a verified email).
- Evidence: `packages/auth/src/server/auth.ts` comment on
  `requireEmailVerification`; `packages/auth/AGENTS.md`.
- Risk: an unverified account can sign in; low today because it holds no
  tenant without an invitation.
- Priority: Medium. Depends on: none.
- Minimal recommendation: decide the policy explicitly (record it in an ADR);
  if mandatory, enable Better Auth's own option.
- Done when: the policy is recorded and enforced as decided.

**SEC-ID-07 — Password change and account management.**
- Type: Functional gap. Status: not implemented (account settings has only
  the two-factor panel; no password, email, or profile change, no deletion).
- Evidence: `docs/PRODUCT_CAPABILITIES.md`, "Known gaps".
- Priority: Medium. Depends on: none (account deletion depends on SEC-PRIV-06).
- Minimal recommendation: password change with current-password check and
  revocation of other sessions, using Better Auth's API.
- Done when: available in en-US and pt-BR, with tests.

**SEC-ID-08 — Access recovery.**
- Type: Functional gap. Status: password reset and 2FA backup codes exist; no
  procedure when a user loses both the authenticator and the backup codes.
- Risk: lockout handled ad hoc by an operator, without a record.
- Priority: Medium. Depends on: SEC-PRIV-01 (durable record).
- Minimal recommendation: a documented, audited operator procedure; no new
  self-service mechanism until there is a need.
- Done when: the procedure is documented and leaves an audit record.

**SEC-ID-09 — Automated authentication and 2FA tests.**
- Type: Functional gap. Status: not implemented; the 2FA gate was verified
  manually.
- Evidence: `docs/PRODUCT_CAPABILITIES.md`, "Known gaps";
  `packages/auth/AGENTS.md`.
- Priority: High. Depends on: none.
- Minimal recommendation: server-level integration tests with the existing
  `node:test` setup: sign-in, password-reset token single use, and the 2FA
  gate for each sign-in method. No browser framework unless needed.
- Done when: these cases run in CI.

**SEC-ID-10 — Live validation of Google and Microsoft sign-in.**
- Type: Potential risk. Status: implemented, not validated end to end.
- Evidence: `docs/PRODUCT_CAPABILITIES.md`, "Known gaps".
- Priority: Medium. Depends on: provider test credentials.
- Minimal recommendation: one documented manual run per provider, including
  account linking and the 2FA gate.
- Done when: the result is recorded in `docs/PRODUCT_CAPABILITIES.md`.

**SEC-ID-11 — Rate limiting behind a reverse proxy.**
- Type: Potential risk. Status: not verified.
- Evidence: Better Auth's default rate limiting is in memory; a deployment
  behind a proxy chain logged that it could not determine the client address
  (`docs/BACKLOG_PILOT_DEPLOYMENT.md`, "Operational findings").
- Risk: rate limiting may be ineffective or apply to the wrong clients in
  proxied or multi-instance deployments.
- Priority: High. Depends on: SEC-ID-12.
- Minimal recommendation: verify the behavior on a supported deployment and
  document the required configuration. Handle any concrete weakness found
  through the private channel first.
- Done when: the supported configuration is documented and verified.

**SEC-ID-12 — Trusted identification of the client address.**
- Type: Potential risk. Status: not verified.
- Evidence: same finding as SEC-ID-11; the address is also stored with
  sessions.
- Priority: High. Depends on: none.
- Minimal recommendation: document which proxy headers are trusted, and only
  for the configured proxy; check it in `proteus doctor` where possible.
- Done when: documented and covered by a configuration check or test.

### Tenant isolation

**SEC-ISO-01 — Periodic review of tenant-scope guarantees.**
- Type: Improvement. Status: the guarantees exist and are tested
  (`packages/database/test/isolation.test.mjs`, `schema-invariant.test.mjs`).
- Priority: Low. Depends on: none.
- Minimal recommendation: review them whenever a tenant-owned model, a raw
  query, or a new `SystemDataAccess` method is added.
- Done when: the review step is part of the definition of done in the scoped
  `packages/database/AGENTS.md`.

**SEC-ISO-02 — Operations the Prisma extension does not protect.**
- Type: Potential risk. Status: documented limit (ADR-011 §8): nested relation
  reads and writes, raw SQL, and `SystemDataAccess` are not covered by the
  backstop.
- Risk: a mistake in those paths is not caught at runtime.
- Priority: Medium. Depends on: none.
- Minimal recommendation: an inventory of such paths with a negative test for
  each; keep raw SQL inside named, allowlisted modules.
- Done when: the inventory exists and every path has a test.

**SEC-ISO-03 — Review of privileged administrative operations.**
- Type: Improvement. Status: `SystemDataAccess` requires an operation context
  and is lint-allowlisted.
- Priority: Medium. Depends on: SEC-PRIV-01.
- Minimal recommendation: list every `SystemDataAccess` method and CLI
  command, and confirm each one writes a durable system audit event.
- Done when: the list exists and gaps are closed.

**SEC-ISO-04 — Negative isolation tests for every tenant-owned path.**
- Type: Improvement. Status: mandatory by rule (ADR-011 §14); coverage per
  package has not been inventoried.
- Priority: Medium. Depends on: none.
- Minimal recommendation: inventory per package (access, audit, files,
  invites, directory) and add missing cross-tenant tests.
- Done when: every tenant-owned repository has a cross-tenant read, update,
  and delete test.

**SEC-ISO-05 — PostgreSQL row-level security.**
- Type: Improvement. Status: PLANNED (ADR-011, "RLS-ready now, activation
  deferred"); the schema is ready.
- Priority: Low. Depends on: a dedicated ADR on transaction-scoped context.
- Minimal recommendation: evaluate when there is a concrete need; do not
  enable partially.
- Done when: an ADR decides it.

**SEC-ISO-06 — Isolation of files, caches, jobs, and exports.**
- Type: Improvement. Status: files use tenant-prefixed, server-generated keys
  (`packages/files/src/keys.ts`); caches, jobs, and exports do not exist.
- Priority: Low. Depends on: each capability being introduced.
- Minimal recommendation: when a capability is added, its ADR states how the
  tenant is carried and checked.
- Done when: applied to each new capability.

### Audit and privacy

**SEC-PRIV-01 — Durable audit of relevant administrative operations.**
- Type: Functional gap. Status: partial — tenant provisioning, registry sync,
  owner bootstrap, Platform Admin assignment, and access-scope changes write
  `SystemAuditEvent` (`packages/database/src/system-data-access.ts`); member
  removal writes a tenant `AuditEvent` (ADR-035). The Platform Admin override
  that had only an operational log was removed (ADR-033).
- Priority: High. Depends on: none.
- Minimal recommendation: a durable system event for every privileged
  operation (see SEC-ISO-03).
- Done when: each operation on the list writes one.

**SEC-PRIV-02 — Authentication events.**
- Type: Functional gap. Status: not in the durable audit log.
- Priority: Medium. Depends on: none.
- Minimal recommendation: record sign-in, failed sign-in, 2FA changes, and
  password resets through Better Auth hooks, without secrets.
- Done when: those events are recorded and tested.

**SEC-PRIV-03 — Access to private files.**
- Type: Functional gap. Status: by design, `@proteus/files` does not audit;
  the product records its own domain event.
- Priority: Low. Depends on: a product need.
- Minimal recommendation: document the recommended pattern for products.
- Done when: the pattern is documented.

**SEC-PRIV-04 — Sensitive information in logs.**
- Type: Improvement. Status: the audit metadata sanitizer rejects secrets;
  the CLI masks emails; operational logs carry identifiers.
- Priority: Medium. Depends on: none.
- Minimal recommendation: review every structured log for personal data and
  secrets; document what may be logged.
- Done when: the review is recorded and any finding fixed.

**SEC-PRIV-05 — Data retention and deletion.**
- Type: Functional gap. Status: no retention policy for audit, invitations,
  sessions, or files.
- Priority: Medium. Depends on: SEC-PRIV-06.
- Minimal recommendation: define defaults and a deletion procedure; no
  scheduler until needed.
- Done when: the policy is documented and the procedure exists.

**SEC-PRIV-06 — Closing accounts and organizations.**
- Type: Functional gap. Status: `TenantStatus` SUSPENDED and ARCHIVED exist and
  resolution refuses them, but no operation sets them; no account deletion.
- Priority: Medium. Depends on: an ADR on tenant lifecycle.
- Minimal recommendation: suspend / reactivate / archive by CLI first.
- Done when: the operations exist, are audited, and are tested.

**SEC-PRIV-07 — Physical files when records are deleted.**
- Type: Functional gap. Status: deleting a tenant cascades the metadata but not
  the stored objects (ADR-014).
- Priority: Medium. Depends on: SEC-PRIV-06.
- Minimal recommendation: delete objects as part of the tenant lifecycle
  operation, with a reconciliation step.
- Done when: no object remains after a tenant is deleted, verified by a test.

### Operation and recovery

**SEC-OPS-01 — Backup and restore.**
- Type: Functional gap. Status: no tooling or documented procedure.
- Priority: High. Depends on: none.
- Minimal recommendation: document a full backup (database and storage root)
  and its restore, using standard PostgreSQL tools.
- Done when: the procedure is in `docs/deployment/README.md`.

**SEC-OPS-02 — Recovery tests.**
- Type: Functional gap. Status: none.
- Priority: Medium. Depends on: SEC-OPS-01.
- Minimal recommendation: one documented restore drill on a disposable
  environment.
- Done when: the drill was run and recorded.

**SEC-OPS-03 — Monitoring and alerts.**
- Type: Functional gap. Status: none.
- Priority: Low. Depends on: a deployment need.
- Minimal recommendation: document a health check and the signals worth
  watching; no new service until needed.
- Done when: documented.

**SEC-OPS-04 — Security reporting and incident handling.**
- Type: Functional gap. Status: there is no `SECURITY.md` and no private
  reporting channel.
- Risk: a public repository with no private way to report a vulnerability.
- Priority: High. Depends on: a decision on the channel.
- Minimal recommendation: add `SECURITY.md` with a private reporting channel
  (for example GitHub private vulnerability reporting) and a short incident
  procedure.
- Done when: `SECURITY.md` exists and the channel is enabled.

**SEC-OPS-05 — Credential management and rotation.**
- Type: Functional gap. Status: no documented rotation for the auth secret,
  database password, OAuth secrets, or SMTP credentials.
- Priority: Medium. Depends on: none.
- Minimal recommendation: document how to rotate each, and what each rotation
  invalidates.
- Done when: documented.

**SEC-OPS-06 — Operational SMTP validation.**
- Type: Functional gap. Status: `proteus doctor` checks SMTP structurally only;
  an install can finish without mail.
- Evidence: `docs/BACKLOG_PILOT_DEPLOYMENT.md`, item 6.
- Priority: Medium. Depends on: that item.
- Minimal recommendation: see the pilot backlog item; do not duplicate it.
- Done when: that item is closed.

**SEC-OPS-07 — Release publishing and recovery.**
- Type: Functional gap. Status: policy decided (ADR-034), partly implemented
  (`CHANGELOG.md`).
- Priority: Medium. Depends on: ENG-01.
- Minimal recommendation: a short release checklist (see "Release criteria").
- Done when: the checklist is used for a release.

**SEC-OPS-08 — Artifact integrity.**
- Type: Improvement. Status: CI installs with a frozen lockfile; releases have
  no checksums or signed tags.
- Priority: Low. Depends on: SEC-OPS-07.
- Minimal recommendation: evaluate signed tags or published checksums.
- Done when: decided and applied.

---

## Priority 2 — Product independence

The design is recorded in `ARCHITECTURE.md` §4a, "Composition without editing
foundation files" (FQ-5). One change covers the four parts below.

**COMP-01 — Translations. COMP-02 — Permissions. COMP-03 — Themes.
COMP-04 — Navigation.**
- Type: Functional gap. Status: designed, not implemented. Products edit
  foundation files today (`apps/web/messages/*.json`,
  `apps/web/lib/permissions.ts`, `apps/web/lib/theme-presets.ts`,
  `apps/web/components/shell/nav-items.ts`).
- Risk: every foundation update needs a manual merge in each product.
- Priority: High. Depends on: amendments to ADR-024 and ADR-017.
- Minimal recommendation: the real `proteus.registry.mjs` as the single
  product-owned composition module, empty by default, imported
  unconditionally, with fail-closed validation. No plugin system.
- Done when: a fixture registry adds one permission, theme, message
  namespace, and navigation item without editing a foundation file; collisions
  fail; the `create` tests pass.

**COMP-05 — Extension contracts.**
- Type: Improvement. Status: the extension points are listed in
  `ARCHITECTURE.md` §4a, spread over several ADRs.
- Priority: Medium. Depends on: COMP-01 to COMP-04.
- Minimal recommendation: one short section that lists every supported
  extension point and its contract.
- Done when: it exists and is linked from `AGENTS.md`.

---

## Priority 3 — Engineering and distribution

**ENG-01 — Installer version and single version source.** Type: Confirmed
defect. Status: decided (ADR-034), not implemented — `proteus --version`
reports `0.1.0` and build constants name objects outside this repository
(`tooling/installer/src/version.ts`). Priority: High. Minimal recommendation:
root `package.json` `version` as the source; derive or remove the build
constants; mark development builds. Done when: ADR-034's validation checks
pass.

**ENG-02 — Source traceability.** Type: Improvement. Status: `proteus create`
records the full commit, and the release only for an exact tag (ADR-017 §11).
Priority: Medium. Depends on: ENG-01. Done when: development builds are marked
as such wherever a version is shown.

**ENG-03 — Changelog upkeep.** Type: Improvement. Status: `CHANGELOG.md`
exists. Priority: Medium. Minimal recommendation: every notable change adds an
"Unreleased" entry in the same change set (`AGENTS.md`, "Documentation").
Done when: the next release's notes match the changelog.

**ENG-04 — `proteus create` allowlist.** Type: Improvement. Status:
`CHANGELOG.md` is not in the template allowlist
(`tooling/installer/template-manifest.mjs`, `proteus.template.json`).
Priority: Low. Minimal recommendation: decide whether a derived product
receives it (ADR-034). Done when: decided and tested.

**ENG-05 — Navigation links that return 404.** Type: Confirmed defect.
Status: `nav-items.ts` links `/activity` and `/settings`, which have no routes.
Priority: High (very small). Minimal recommendation: remove both entries;
products add their own through COMP-04. Done when: every navigation entry
maps to an existing route, checked by a test.

**ENG-06 — Documentation versus CI.** Type: Confirmed divergence. Status:
ADR-008 "Validation" lists gates that do not exist (`ARCHITECTURE.md` §14).
Priority: Low. Minimal recommendation: decide which gates are worth their
cost; record the rest as not planned. Done when: documentation and CI agree.

**ENG-07 — Building outside the server.** Type: Improvement. Status: CI
builds without secrets; no documented off-server deployment
(`docs/BACKLOG_PILOT_DEPLOYMENT.md`, item 2). Priority: Medium. Minimal
recommendation: document building from an exact commit with the same Node
and pnpm versions and running it on the server; evaluate Next's standalone
output only if it simplifies the recipe. No containers. Done when: one
off-server build runs on the server and the recipe is documented.

**ENG-08 — Minimal storage configuration.** Type: Improvement. Status: the
installer's storage step can abort an install although no shipped flow uses
files (audit R9). Priority: Low. Minimal recommendation: a warning with the
exact command instead of an abort; keep safe defaults. Done when: covered by
an installer test.

**ENG-09 — Runtime dependency used only for a stylesheet.** Type:
Improvement. Status: `apps/web` lists the `shadcn` CLI as a runtime dependency
only for one stylesheet import (audit R13). Priority: Low. Done when: moved
or vendored, with the build verified.

**ENG-10 — Empty scaffolding and topology listing.** Type: Improvement.
Status: `tooling/testing` is a placeholder; `ARCHITECTURE.md` §4 lists an
untracked `docker/` directory (audit R26). Priority: Low. Done when: the tree
and the documentation agree.

**ENG-11 — Neutral examples in mutable documentation.** Type: Improvement.
Status: several examples come from one domain (audit R19). Priority: Low.
Done when: mutable docs use neutral examples; ACCEPTED ADRs stay as history.

---

## Priority 4 — Foundation evolution

**EVO-01 — Validate ADR-032.** Type: Functional gap. Status: the procedure is
accepted and has never been run. Priority: Medium. Depends on: COMP-01..04,
ENG-01, and two releases. Done when: ADR-032's "Validation" section records a
successful rehearsal.

**EVO-02 — Update rehearsal with a disposable product.** Covered by EVO-01:
derive a throwaway product from release N, add a customization and a product
migration, then adopt release N+1 by following ADR-032 step by step, on a
disposable database.

**EVO-03 — Interleaved migrations.** Type: Potential risk. Status: ordering
of foundation and product migrations in the shared history is unsolved
(ADR-018 §6). Priority: Medium. Done when: the rehearsal includes a
foundation migration that is timestamp-earlier than an applied product
migration, and the outcome is recorded.

**EVO-04 — Preserving customizations.** Type: Improvement. Status: depends on
COMP-01..04. Done when: the rehearsal shows no foundation file needed a
manual merge for product customizations.

**EVO-05 — Recovery procedure.** Type: Functional gap. Status: ADR-032 §5
describes it; not tested. Depends on: SEC-OPS-01. Done when: the rehearsal
includes a restore from backup.

---

## Deferred until there is concrete demand

Not commitments. Each needs a real need and a cost-benefit assessment
(`ARCHITECTURE.md` §2) before it is planned:

- Redis, BullMQ, and background jobs (evaluate PostgreSQL first — FQ-4).
- FastAPI or a separate AI service; shared AI services.
- Docker / Docker Compose.
- Amazon S3 and S3-compatible storage; Google Drive and Microsoft OneDrive as
  separate integrations (FQ-2).
- Billing, subscriptions, and entitlements.
- An administrative Update Center (ADR-032, "Future direction").
- Any other component without a concrete need.

## Release criteria

Recommended before publishing the next release (its number is not decided
here; ADR-034 governs it):

1. `CHANGELOG.md` "Unreleased" describes every notable change, with breaking
   changes listed explicitly.
2. CI is green on the exact commit to be tagged.
3. The version source and installer metadata agree (ENG-01).
4. `docs/PRODUCT_CAPABILITIES.md` matches the code for every changed
   capability.
5. No confirmed weakness that the release claims to fix is still open; any
   known security issue is handled through the private channel first.
6. The tag is created on that commit only with explicit authorization, and
   the release notes match the changelog.
7. Existing tags, including `v0.2.0`, are never moved or deleted.
