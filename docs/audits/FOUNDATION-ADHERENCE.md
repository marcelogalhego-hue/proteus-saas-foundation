# Foundation Adherence Audit

**Revision audited:** `main` at `1139f77` (2026-12-22), equal to `origin/main`.
Latest release tag: `v0.2.0` at `50ee055`. **Audit date:** 2026-12-24.
**Status:** read-only inspection. Nothing in this report was built, run, or
tested unless it says so.

## 1. Scope, limits, and method

**Object.** How well Proteus adheres to its own foundation guidance as a
domain-independent foundation: mandatory core, optional cross-cutting
capabilities, and product-only domain. It is **not** an assessment of whether
any product's roadmap is complete.

**Limits.**

- Static inspection only: no build, no test run, no migration, no deploy.
  Where this report says "tested", it refers to an existing automated test in
  the repository, not to a run performed for this audit.
- GitHub settings (branch protection, tag protection, release immutability)
  were not verified.
- No derived product was opened. Nothing here assumes what a derived product
  contains.
- No secrets were opened; `.env` files were not read.

**Method.** Starting from the consolidated guidance (section 1.1), the audit
read package manifests and public entrypoints, imports, the `apps/web`
composition layer, the `proteus` CLI and the `proteus create` manifest, the
Prisma schemas and migrations, configuration readers, tests, the CI workflow,
and documentation. File location was treated as a hint only; imports,
configuration, and runtime wiring were checked. Each responsibility was
classified as core, optional, product, or mixed, then rated **Meets**,
**Partial**, **Diverges**, **Not verified**, or **N/A**.

### 1.1 Inputs, destinations, and conflicts

Four proposal documents were reviewed (principles, architecture boundaries,
an update-process ADR, and an agent-instruction draft). None was copied over an
existing file.

| Input | Destination | Notes |
|---|---|---|
| Foundation principles | `ARCHITECTURE.md` §2, new subsection "Foundation scope: core, optional capabilities, and product" | §2 already held the product principles; no separate principles file was created, to avoid a competing copy. |
| Architecture boundaries | `ARCHITECTURE.md` new §4a "Responsibilities and Dependency Direction"; §18.2 pointer | The "how to verify separation" checklist is an audit procedure; it is applied in this report (method above) rather than added as a rule. |
| Update-process ADR | `docs/adr/ADR-032-foundation-evolution-and-derived-product-updates.md`, **PROPOSED** | Next free number after ADR-031; the unused ADR-010 was not filled. Context updated with current facts. Index row added in `ARCHITECTURE.md` §0. |
| Agent-instruction draft | Root `AGENTS.md`: "Safe foundation evolution" (classification, Proteus Foundation Question template), reporting rules, `## AI Development`, `## Resource-Constrained Environments`, `## Documentation` | Most of the draft already existed ("Foundation-evolution checkpoint", "Safe foundation evolution", Mode A conflict rule). Only missing parts were merged. Pointer added in `docs/WORKING_WITH_AGENTS.md` §5. |

| # | Conflict | Resolution | Justification |
|---|---|---|---|
| K1 | `AGENTS.md` `## Stack` listed Redis, BullMQ, FastAPI/Python, and Docker as stack. `ARCHITECTURE.md` §3 says they are planned and unused; the repository has no such code or dependency. | `AGENTS.md` now lists them as planned and not used, citing §3 and §5. Their future classification is FQ-4. | Repository truth: no such dependency in any `package.json`. |
| K2 | `AGENTS.md` (B. Stack) pinned "Node ≥20 <21". Root `package.json` `engines.node` is `>=20 <25`; CI uses Node 24. | Pin corrected to `≥20 <25 (CI and recommended: 24)`. | Root `package.json`, `.github/workflows/ci.yml`. |
| K3 | The new guidance asks for exceptional administrative operations to have their own authorization and record. ADR-019 (ACCEPTED) makes the Platform Admin a silent global override. | ADR-019 stays in force. The conflict is written into `ARCHITECTURE.md` §4a and raised as FQ-1. | An ACCEPTED ADR outranks guidance (`AGENTS.md`, "Source-of-truth order"). |
| K4 | The ADR proposal asks for a separate update record "following the repository's documentation convention". No such convention exists. | ADR-032 proposes `product/FOUNDATION_UPDATES.md` as a candidate and marks it as needing a decision. | `product/**` is never overwritten (ADR-020) and is not copied by `create` (`template-manifest.mjs` `productOwnedRoot`). A file under `docs/` would leak into the next product. |
| K5 | The architecture proposal asks §18.2 to incorporate "the decision". The decision is only proposed. | §18.2 points to ADR-032 as PROPOSED and stays OPEN. | Nothing may be described as decided or implemented before acceptance. |
| K6 | ADR-008 (ACCEPTED) is written in Portuguese; `AGENTS.md` requires repository documentation in American English. | Not changed. Raised as FQ-6. | An ACCEPTED ADR is not rewritten without the project's ritual. |

## 2. Responsibility matrix

Legend: **Class** = Core / Optional / Product / Mixed / Composition.
Evidence gives file and symbol, or line, at `1139f77`.

| # | Responsibility | Class | Status | Evidence | Impact | Minimum recommendation |
|---|---|---|---|---|---|---|
| R1 | Identity and session | Core | Meets | `packages/auth/src/server/auth.ts` (`betterAuth({...})`); `better-auth` imports are lint-blocked outside `@proteus/auth` (`tooling/eslint/index.js`, group `better-auth`) | — | None. |
| R2 | Google and Microsoft sign-in | Optional | Meets | `packages/config/src/server/oauth-env.ts` `readPairOrNull` (neither variable set → disabled; only one set → error); `auth.ts` `socialProviders` spread only when configured; `packages/auth/src/server/providers.ts` `getEnabledAuthProviders` hides buttons server-side | Disabled providers need no credentials and open no connection. Live behavior is **not verified** (`docs/PRODUCT_CAPABILITIES.md`, "Known gaps"). | Validate end to end with real credentials before relying on it. |
| R3 | Email OTP and 2FA | Core (identity) | Meets | `auth.ts` `twoFactor(...)`, `emailOTP(...)`; `two-factor-gate.ts` | Always enabled; depend only on SMTP. | None. |
| R4 | Transactional mail transport | Core | Partial | `packages/mail/src/server/send-mail.ts` (dev outbox outside production; throws in production when unconfigured, around line 33); the installer allows skipping SMTP (`docs/BACKLOG_PILOT_DEPLOYMENT.md` item 6) | A production install can finish with no mail; failures appear only when a flow runs. | Readiness gate (already a backlog item). |
| R5 | Tenant context and fail-closed isolation | Core | Meets | `packages/tenancy/src/resolve.ts` (steps 1–7, `deny(...)` reason codes); invariants 9 and 21 (`ARCHITECTURE.md` §17) | — | None. |
| R6 | Authorization (RBAC, default deny) | Core | Meets | `packages/access/src/server/authorize.ts` (unregistered → deny; owner / role-permission ALLOW paths) | — | None. |
| R7 | Platform Admin override | Core | Diverges from new guidance (conforms to ADR-019) | `authorize.ts` around lines 123–125 returns `PLATFORM_ADMIN_OVERRIDE` for every registered permission; `resolve.ts` step 5 admits the Platform Admin to any ACTIVE tenant without membership. No audit record is written on either path. *(Corrected in section 5.1: an operational stdout log exists; the override also applies inside a membership.)* | Routine superuser access to tenant content, without a trace. Material for products holding confidential data. | FQ-1. |
| R8 | Durable audit | Core | Meets | `packages/audit` (`withAuditTransaction`, metadata sanitizer that throws); read API `queryAuditEvents` (`packages/audit/src/server/query.ts`) | No audit UI; not required by the foundation. | None. |
| R9 | Private file storage | Optional or core: undecided | Partial | `@proteus/files` exists, but `apps/web` does not import it (no route or UI). The installer always writes `PROTEUS_STORAGE_PROVIDER` / `PROTEUS_STORAGE_LOCAL_ROOT` (`tooling/installer/src/env.ts` `envTargets`) and its storage step can abort an install (`tooling/installer/src/plan.ts`, `storage`) | Mandatory configuration for a capability no shipped flow uses. | FQ-2. |
| R10 | Configuration | Core | Meets | `packages/config/src/server/*-env.ts`: validated lazily on first read and cached; only `getOAuthEnv()` runs at `auth.ts` import (fail-fast on half-configured OAuth) | No hidden side effects at startup. | None. |
| R11 | Reverse-proxy compatibility | Optional | Meets | Opt-in `PROTEUS_PROXY_COMPAT` (ADR-009); `apps/web/proxy.ts` | — | None. |
| R12 | Internationalization | Core / Mixed | Partial | `apps/web/i18n/request.ts` line 22 loads a single `messages/<locale>.json`; product keys must go into the foundation-owned files | Every foundation update that touches messages can conflict with product keys. | FQ-5. |
| R13 | UI primitives and design system | Core | Partial | `@proteus/ui` owns the primitives (ADR-025). `apps/web/package.json` lists the `shadcn` CLI (4.21.0) as a runtime dependency only for `@import "shadcn/tailwind.css"` (`apps/web/app/globals.css` line 3); the CLI depends on Babel, dotenvx, and the MCP SDK | Install-time weight and supply-chain surface for one stylesheet. | Move it to `devDependencies` or vendor the stylesheet; build verification needed. |
| R14 | Shell navigation | Composition | Diverges (defect) | `apps/web/components/shell/nav-items.ts` `NAV_ITEMS` links `/activity` and `/settings`; no such routes exist under `apps/web/app/` | Two navigation entries lead to a 404 in every derived product. | Remove them or mark them as product placeholders (code change; not done here). |
| R15 | Registry wiring | Composition / Mixed | Partial | `apps/web/lib/permissions.ts` lines 22 and 59, `apps/web/lib/theme-presets.ts` line 5: a product un-comments imports in foundation-owned files | Mixed files; each update needs a hunk-by-hunk merge. | FQ-5 (same question as R12). |
| R16 | Product-owned code root | Product | Meets | `tooling/installer/template-manifest.mjs` `productOwnedRoot`; ADR-020 | — | None. |
| R17 | Product persistence | Product on a core seam | Partial | ADR-018: one history (§1); ordering is unsolved (§6); `productPersistence` exclusion in the manifest; `@proteus/database/product` seam | Foundation migrations that are timestamp-earlier than migrations already applied in a product are an untested interaction. | Future test (section 4). |
| R18 | Dependency direction | Core | Meets | No `packages/*` or `tooling/*` source imports `apps/*` or `product/*` (static search); private `@proteus/database/*` entrypoints are lint-restricted (`tooling/eslint/index.js`); workspace manifests declare the graph | No explicit lint rule forbids `packages → apps`; pnpm's isolated resolution blocks undeclared imports in practice. | Optional: an explicit restricted-import pattern. |
| R19 | No product knowledge in common code | Core | Meets (code); Partial (docs) | No product identifier in runtime code; `apps/web` tests assert the absence of the `pilotapp` placeholder (for example `test/workspace-members.test.mjs`). Examples come from one domain: `AGENTS.md` (Mode B examples), `ARCHITECTURE.md` §8 (`pilotapp.mission.close`), `packages/database/prisma/schema/product/README.md` (`Mission`), ADR-014 | Allowed as examples; they create no runtime dependency, but they tilt guidance toward one domain. | Use neutral examples in mutable docs over time; leave ACCEPTED ADRs as history. |
| R20 | Derivation (`proteus create`) | Core tooling | Meets | Fail-closed allowlist in `template-manifest.mjs` (`roots`, `files`, `excludeSegments`, `productPersistence`, `productOwnedRoot`); tested in `tooling/installer/test/create.test.mjs` and `packages/database/test/product-clean-room.test.mjs` | — | None. |
| R21 | Provenance and versioning | Core tooling / process | Partial; one defect | Tag `v0.2.0` with GitHub release notes; no `CHANGELOG`. `tooling/installer/src/version.ts`: `INSTALLER_VERSION = "0.1.0"` (line 29), `INSTALLER_BUILD_COMMIT = "3951a53"` (line 35) names a commit absent from the rewritten history. `proteusRelease` is recorded only when the source HEAD is exactly a tag (ADR-017 §11), and HEAD `1139f77` is not tagged. | A product derived from `main` today records only a commit; the installer identity is stale and points nowhere. | FQ-7; derive from an exact tag (section 4). |
| R22 | Updating derived products | Process | Gap by design | `ARCHITECTURE.md` §18.2 (OPEN); ADR-017 backlog A; ADR-032 (PROPOSED) | Divergence grows silently with each consumer. | FQ-3. |
| R23 | Test safety and CI | Core | Meets | `.github/workflows/ci.yml` (build, lint, typecheck, full test suite with PostgreSQL); ADR-026 guard in `getBasePrismaClient()`; `database` and `access` run test files serially (`package.json` `test` scripts) | — | None. |
| R24 | Governance gates (ADR-008 "Validation") | Process | Diverges | ADR-008 lists CI checks of ADR links and of non-duplication in `CLAUDE.md`, an aggregator job, and branch protection. The workflow has one job and no such checks; branch protection was not verified. | Documented enforcement that does not exist. | Implement the checks, or record that they remain planned. |
| R25 | Repository language | Process | Diverges | ADR-008 is written in Portuguese *(incomplete; see section 5.1)* | Breaks the stated language rule. | FQ-6. |
| R26 | No empty scaffolding (ADR-001) | Core rule | Diverges (minor) | `tooling/testing/package.json` is a placeholder with no content ("intentionally has no dependencies"); `ARCHITECTURE.md` §4 lists `docker/`, which is not tracked | Small drift between rule and tree. | Decide whether to keep the placeholder; fix the topology listing. |
| R27 | Account and tenant lifecycle | Core | Partial | `TenantStatus` (`SUSPENDED`, `ARCHIVED`) and `TenantMembershipStatus.REVOKED` exist (`packages/database/prisma/schema/foundation/tenancy.prisma`) and resolution refuses non-ACTIVE tenants, but no operation sets them. No password change, session list, or account deletion. | Core identity and tenancy gaps that most products need. | Foundation work, through FQs per item. |
| R28 | Abuse protection | Core | Not verified | Better Auth default rate limiting, in memory; client-IP warning behind proxies (`docs/BACKLOG_PILOT_DEPLOYMENT.md`, "Operational findings") | Unknown effectiveness in multi-instance or proxied deployments. | Runtime verification. |
| R29 | Jobs, notifications, billing and entitlements, AI | Optional | N/A | Not present (`ARCHITECTURE.md` §5; `docs/PRODUCT_CAPABILITIES.md`) | Absence of an optional capability is not a conformance failure. | Decide per capability when a product needs it (`ARCHITECTURE.md` §2). |

## 3. Classification of findings

### 3.1 Real blockers before deriving another product

None of the findings prevents a derivation technically: `proteus create`
works, and the boundaries hold in code. Three findings make a second
consumer **costly or unsafe without a decision**:

1. **No accepted update process** (R22): every fix will be propagated by hand
   to two independent consumers.
2. **The release baseline is ambiguous** (R21): `main` is ahead of the last
   tag, and the installer identity is stale.
3. **The Platform Admin override is silent** (R7), if the new product will hold
   confidential tenant data.

### 3.2 Later improvements

- Neutral examples in mutable documentation (R19).
- Move or vendor the `shadcn` CLI dependency (R13).
- Remove the dead navigation entries (R14).
- An explicit `packages → apps` lint rule (R18).
- Implement or downgrade the ADR-008 governance gates (R24).
- Resolve the empty-scaffolding drift (R26).
- The mail readiness gate (R4).
- Account and tenant lifecycle operations (R27).

### 3.3 Questions for the architect (Proteus Foundation Questions)

| ID | Need | Evidence | Alternatives | Recommendation |
|---|---|---|---|---|
| FQ-1 | Platform-level support access that does not routinely expose tenant content. | R7 | Keep ADR-019 as is; audit every override use; require an explicit, time-boxed break-glass with a reason; remove the RBAC override and keep only tenant resolution. | At minimum, record every override use in the system audit log. Any change in scope needs an ADR that supersedes part of ADR-019. |
| FQ-2 | Is file storage core or optional? | R9 | Core (configured on every install); optional (installer step skippable, configuration only when enabled). | Optional, consistent with `ARCHITECTURE.md` §2 ("Files" is shareable, but not every product needs it). |
| FQ-3 | How derived products receive foundation changes. | R22, ADR-032 | Accept ADR-032 as is; amend it (log location, release-notes owner, tag immutability policy); defer. | Accept with amendments before a second consumer starts, and run the validation rehearsal in ADR-032. |
| FQ-4 | Planned infrastructure (Redis/BullMQ, FastAPI, Docker): core or optional when adopted? | K1 | Decide now; decide per capability when it is introduced. | Decide per capability, using `ARCHITECTURE.md` §2. Background jobs is the first likely case. |
| FQ-5 | Product strings, permissions, and presets without editing foundation-owned files. | R12, R15 | Keep the mixed files and merge by hand; per-namespace message files plus generated registry wiring. | Evaluate before the update process scales; it directly lowers update cost under ADR-032. |
| FQ-6 | ADR-008 language. | R25, K6 | Leave as historical; add an English translation marked editorial with no decision change; supersede it. | An editorial translation, if the ADR ritual allows one; otherwise leave it. |
| FQ-7 | Installer identity after the history rewrite. | R21 | Update `INSTALLER_VERSION` / `INSTALLER_BUILD_*` at each release; derive them from the release process; drop the build commit. | Define the rule together with FQ-3 (versioning). |

### 3.4 Items that must stay outside Proteus

Domain vocabulary and records (for example a product's own record types and
their classification); a product's plan catalog, prices, and allowances; its
visual identity and copy; its role policy and object-level access rules; its
navigation; and any AI instructions, tools, or sources. These belong to the
product's extension points (`ARCHITECTURE.md` §4a).

## 4. Conclusion: derive with conditions

The foundation itself adheres well to the core / optional / product model:
- Optional sign-in providers are optional in use, in execution, and in
  configuration.
- Configuration has no startup side effects beyond fail-fast validation.
- No product knowledge exists in runtime code.
- Derivation is fail-closed.

The weak points are about **evolution**, not about the boundary: there is no
accepted update process, the versioning baseline is ambiguous, several
composition files are mixed, and the shared migration history is unresolved.

**Recommendation: derive the next product with conditions**, not now
unconditionally, and without waiting for every gap to close.

| # | Condition | Evidence | Future test needed |
|---|---|---|---|
| C1 | Derive from an exact release tag, so `proteus.source.json` records a release, not only a commit. Either tag the current `main` or derive from `v0.2.0`. | R21; ADR-017 §11 | Check `proteus.source.json` of the new product after `create`. |
| C2 | The architect decides FQ-3: accept or amend ADR-032, including the log location, before the new product accumulates changes. | R22; ADR-032 | The ADR-032 validation rehearsal on a disposable derived product. |
| C3 | Decide FQ-1 before the product stores confidential tenant content. | R7 | An enforcement test showing that override use is recorded, or restricted. |
| C4 | Foundation gaps the product needs early (for example background jobs, entitlements, account and tenant lifecycle) go through Proteus Foundation Questions and are built in Proteus first, not inside the product. | R27, R29; `ARCHITECTURE.md` §2 | Per capability: enabled and disabled tests, as in `ARCHITECTURE.md` §4a. |
| C5 | Product migrations use the `_product_` convention, and the interaction with later foundation migrations is rehearsed before the first foundation migration ships after the derivation. | R17; ADR-018 §6 | `prisma migrate deploy` on a copy holding an interleaved foundation migration. |

**Not verified by this audit and requiring future tests:** live OAuth sign-in
(R2); rate limiting behind a proxy (R28); migration interleaving (R17); the
ADR-032 update rehearsal; branch and tag protection on GitHub (R24, R21).

## 5. Architectural decisions (2026-12-24)

The architect decided FQ-1 to FQ-7 after this audit. Sections 1–4 above are
kept as originally written; they describe the state at `1139f77` and the
options as they were presented. This section records the decisions and where
each one stands.

Status words: **approved** — the architect decided; **documented** — the
repository documentation reflects the decision; **pending** — the code does not
implement it yet; **existing** — the implementation is already in the code;
**validated** — the behavior was demonstrated by a test or rehearsal. No
finding is fixed because it was approved or documented.

| FQ | Decision | Record | Approved | Documented | Implementation | Validated |
|---|---|---|---|---|---|---|
| FQ-1 | The Platform Admin has no implicit access to tenant data. Support uses an invitation, a role, and a revocation by the tenant's administrator. No impersonation, support portal, approval flow, break-glass, or access timers now. | ADR-033 (supersedes ADR-019 §6, §8 override, §9) | Yes | Yes | **Pending** — the override is still in `resolve.ts` and `authorize.ts`; member removal does not exist yet | No |
| FQ-2 | Files is a Shared Capability. Local storage stays the starting point, with simple configuration and safe defaults. No credentials for unused external services. Future providers only for a concrete need; Google Drive and OneDrive are separate integrations, not S3 providers. No module system to disable it. | `ARCHITECTURE.md` §2, §9b, §12 | Yes | Yes | Local provider **existing**; the minimal configuration change to the installer (R9) is **pending** | No |
| FQ-3 | Products adopt whole foundation releases through a manual, agent-assisted procedure. One version per release; origin in `proteus.source.json`; history in `product/FOUNDATION_UPDATES.md`. Update Center and GitHub Releases are a future direction only. | ADR-032 (now ACCEPTED) | Yes | Yes | **Pending** — no tooling is needed for the manual procedure, but the procedure has never been run | No — rehearsal pending |
| FQ-4 | Redis, BullMQ, FastAPI, and Docker are deferred and not mandatory. For async work, evaluate PostgreSQL first. | `ARCHITECTURE.md` §3, §5, §12, §13, §15, §16; `AGENTS.md` Stack | Yes | Yes | Nothing to implement (none exists) | N/A |
| FQ-5 | Separate foundation definitions from product customizations through the existing `proteus.registry.mjs`, without plugins. | `ARCHITECTURE.md` §4a "Composition without editing foundation files" | Yes | Yes (design proposal) | **Pending** (`docs/BACKLOG_FOUNDATION.md`, COMP-01..04); ADR-024 and ADR-017 to be amended with the implementation | No |
| FQ-6 | English is the language of technical documentation; reports to the architect stay in Brazilian Portuguese. ADR-001 to ADR-008 translated with no decision change. | ADR-008; `AGENTS.md` "Repository Language" | Yes | Yes | Translation **existing** | N/A |
| FQ-7 | SemVer; one version source; coherent installer metadata; automatic commit identification; `CHANGELOG.md`; tags preserved; development builds distinct from releases; breaking changes listed before 1.0; foundation version independent of product versions. | ADR-034; `CHANGELOG.md` | Yes | Yes | `CHANGELOG.md` **existing**; version source and installer metadata **pending** | No |

Effect on the original findings:

| Finding | Status after the decisions |
|---|---|
| R7 | Decision approved (ADR-033) and implemented (Unreleased); real-database tests pass locally, CI pending. |
| R9 | Classified (Shared Capability); installer change pending. Still open. |
| R12, R15 | Design documented; implementation pending. Still open. |
| R14 | Not covered by an FQ; fix planned (`docs/BACKLOG_FOUNDATION.md`, ENG-05). Still open. |
| R21 | Policy approved (ADR-034) and `CHANGELOG.md` added; the installer constants are unchanged. Still open. |
| R22 | Strategy accepted (ADR-032); rehearsal pending. Still open. |
| R24 | Divergence recorded in `ARCHITECTURE.md` §14; no CI change. Still open. |
| R25 | Resolved after the full review in section 5.1: ADR-001 to ADR-008 are in English, and the remaining Portuguese labels and quotes in other documents were translated. |
| K1 | Settled by FQ-4: deferred and not mandatory; PostgreSQL evaluated first. |
| K3, K5 | Settled by FQ-1 (ADR-033) and FQ-3 (ADR-032 accepted); implementation pending. |
| K4 | Settled: `product/FOUNDATION_UPDATES.md` is the update log (ADR-032 §2). |
| K6 | Resolved by FQ-6. |

Section 4 was written for a possible derivation. Proteus is now planned as an
independent foundation: the open work, including what C1–C5 asked for, is
tracked without reference to any consuming product in
`docs/BACKLOG_FOUNDATION.md`.

### 5.1 Corrections (2026-12-24)

Found after sections 1–5 were written, during a later read-only investigation.
The original text above is kept; these corrections take precedence.

| Finding | Correction |
|---|---|
| R7 | Not "no record": `tenant.resolution` and `tenant.selection` events with `accessBasis: "PLATFORM_ADMIN_OVERRIDE"` go to the operational stdout log. What is missing is a **durable** audit record. In addition, `authorize()` checks Platform Admin eligibility before reading roles, so the override also grants every permission **inside a tenant where the Platform Admin is a member with a limited role**. ADR-033 was revised to cover both behaviors. |
| R25, K6 | The language divergence was not limited to ADR-008: ADR-001 to ADR-007 were also written in Portuguese. All eight were translated on 2026-12-24 without changing any decision, status, or date. Status labels in `docs/HOSTING_COMPATIBILITY.md` and two quoted instructions in `docs/design/` were also translated. |
| Model count | The Prisma schema has **18 models**: 12 listed in `GLOBAL_MODELS` (`packages/database/src/global-models.ts`) and 6 tenant-owned (`Role`, `RolePermission`, `RoleAssignment`, `AuditEvent`, `StoredFile`, `TenantInvite`). `TenantMembership` carries `tenantId` but is classified GLOBAL as part of the tenancy control plane. |
| SEC records | `SystemAuditEvent` is also written for Platform Admin assignment and access-scope changes, not only for provisioning, registry sync, and owner bootstrap. |
