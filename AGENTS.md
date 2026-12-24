# Proteus SaaS Foundation — Agent Instructions

## Project

Proteus SaaS Foundation is an AI-native, self-hostable foundation for building modern SaaS applications.

Read `ARCHITECTURE.md` for the consolidated architecture. Read `docs/adr/` for the authoritative decisions behind it.

## For Coding Agents: Start Here

This is the map for an agent entering this repository to build a **product feature**. It is a routing layer — the detailed rules are the sections below and the linked ADRs; do not skip them for substantial work. For the copy-paste patterns, read `apps/web/AGENTS.md`. For the human-facing walkthrough of the two workflows below, see `docs/WORKING_WITH_AGENTS.md`.

### Development modes — infer your role from the task

Proteus supports two equally first-class AI-assisted workflows. **Both** are governed by the same ADRs, `AGENTS.md` rules, public contracts, tests, and invariants — there is no mode-specific architecture and no separate architecture doc per mode.

| The task sounds like… | Your role |
|---|---|
| "Implement exactly this approved plan…" · "Make only these approved changes…" · "Here is the architecture — implement Phase 1…" | **Coder / implementer** (Mode A, coder side) |
| "Build mission management." · "Design and implement tenant-scoped aircraft records." | **Single agent** — architect *then* coder (Mode B) |
| "Analyze how we should implement billing. Do not code." | **Architectural analysis only** — no code |

No flags or explicit mode names are required — read the intent.

**Mode A — Architect + Coder.** A separate architect (human or agent) has already done the discovery/architecture and hands you an implementation spec. As the coder you still: read this file + the nearest scoped `AGENTS.md` + the cited ADRs, verify the spec against repository truth, implement only the approved scope, run scoped checks, and report. **Do not silently redesign an architectural decision the architect supplied.** But an architect instruction never overrides an ACCEPTED ADR, a security / tenant invariant, repository-local `AGENTS.md`, an actual public contract, or repository truth. On a **material** conflict: (1) stop the conflicting part, (2) name the conflict precisely, (3) cite the repository evidence (file / ADR / section), (4) give the smallest viable alternatives, (5) return the decision to the architect / user. Ordinary implementation choices are yours — do not escalate those. The model is disciplined separation of responsibilities, not blind obedience.

**Mode B — Single Agent.** You perform both roles for substantial work: **Discover** (this file, affected packages, ADRs) → **Classify** (product-specific vs reusable-foundation) → **Design** (data model, tenant / auth / access / permissions / audit / storage / i18n / UI / migration implications as applicable) → **Plan** (state a concise plan for substantial work) → **Implement** (via existing public boundaries) → **Verify** (scoped tests / typecheck / lint) → **Report**. Do not impose this ceremony on trivial edits.

**Foundation-evolution checkpoint (both modes).** Do not turn a missing product capability into a reusable Proteus abstraction merely because it is convenient.
- **Mode A:** the coder *identifies and reports* the gap; the architect classifies it (product-specific / reusable foundation / intentionally deferred). A cross-cutting foundation change proceeds only after that classification — unless the approved spec already made the call.
- **Mode B:** before modifying any `packages/*` for a product requirement, explicitly answer *"why is this reusable foundation rather than product-domain behavior?"* and surface that classification in the plan before implementing.

See "Safe foundation evolution" below for the mechanics. The unresolved product-persistence question (in "Where should this code go?") is this checkpoint's first likely trigger — surface it, do not resolve it in passing.

**Reporting after substantial work.** A useful report for someone who did not edit the code covers, as relevant: implementation summary · files changed · architectural compliance (which ADRs / invariants apply and how they were honored) · schema / migrations · permissions & security implications · tests / checks run and results · deviations from the approved plan · issues discovered · decisions needing architect / user input · impact on derived products · `git diff` / status · commit / push status. Distinguish what was only **read** (static inspection), what an **automated test** covers, and what was **demonstrated by running it** — never report inspection as testing. Never reproduce secrets or private data in a report. Relevant sections only — no report bureaucracy for small changes. The architect → coder spec and coder → architect report checklists live in `docs/WORKING_WITH_AGENTS.md`; natural-language prompts remain valid and no mega-prompt is required (the repository carries the stable architecture).

### A. What this repository is

This repository is **either the Proteus foundation itself, or a product created from it** with `proteus create`. Tell them apart at the repo root:

- **`proteus.source.json` present** → a **derived product**. `projectName` / `projectSlug` name the product; `proteusCommit` / `proteusRelease` record the Proteus source it came from; root `package.json` `name` is the product's. After `proteus install`, `.proteus/instance.json` (gitignored) adds runtime provenance; `pnpm proteus doctor` cross-checks them.
- **`proteus.source.json` absent** → the **Proteus foundation repo** itself.

Either way: **Proteus provides reusable foundations** (auth, tenancy, access, invites, audit, storage, config, mail, i18n, UI, database). **Product / domain functionality is built on top of them — in the application layer (`apps/web/`) and/or the reserved `product/<product-name>/` code root ([ADR-020](docs/adr/ADR-020-product-owned-code-root-v1.md) — Product-Owned Code Root v1) — never inside the foundation packages.**

### B. Stack (repository truth — verify before relying on a version)

Full list and the "no swaps without an ADR" rule: `## Stack` below. Current pins:

| Area | Detail |
|---|---|
| Language / build | TypeScript 5.9 · Node ≥20 <25 (CI and recommended: 24) · pnpm 10 · Turborepo 2.10 |
| App | Next.js 16 (App Router) + React 19 · Tailwind CSS v4 · shadcn/ui |
| Auth | Better Auth 1.7 — **only** behind `@proteus/auth` (direct `better-auth` imports are lint-blocked elsewhere) |
| Data | PostgreSQL + Prisma 6.19 — **only** via `@proteus/database` factories (never `PrismaClient` directly) |
| i18n | next-intl 4.14 — en-US (canonical) + pt-BR |

### C. Architectural direction (ADR-001)

- **apps consume reusable packages; reusable packages never depend on `apps/*`.** No deep imports into a package's internals — use its public entrypoint.
- **Product / domain code lives in the application layer and/or `product/<product-name>/`** — routes, server actions, components, product-permission wiring, and product audit events stay in `apps/web/` (how-to: `apps/web/AGENTS.md`); a product's own domain/application/repository/UI code MAY instead live under the reserved `product/<product-name>/` workspace root (ADR-020) when a product wants it physically separate from the composition shell. Either way, never inside `packages/*` / `tooling/*`.
- **A new `packages/*` is only for a capability genuinely reusable by future Proteus products** — an architectural decision, not the default home for one product's feature. Never scaffold an empty package "for later" (ADR-001).

### D. Foundation map — capability → use it via → authoritative detail

| Capability | Public entrypoint | Scoped guide | ADR |
|---|---|---|---|
| Authentication / session / OAuth / 2FA | `@proteus/auth/server` (`getAuthenticatedActor`), `@proteus/auth/client` | `packages/auth/AGENTS.md` | ADR-004 |
| Tenant resolution (`TenantContext`) | `@proteus/tenancy` (`resolveTenantContext`) | `packages/tenancy/AGENTS.md` | ADR-002/003/011 |
| Authorization (RBAC / permissions) | `@proteus/access/server` (`authorize` / `requirePermission`) | `packages/access/AGENTS.md` | ADR-005/012 |
| Tenant invitations | `@proteus/invites/server` (`createInviteService`) | `packages/invites/AGENTS.md` | ADR-015 |
| Durable audit log | `@proteus/audit/server` (`recordAuditEvent` / `withAuditTransaction`) | `packages/audit/AGENTS.md` | ADR-013 |
| Tenant member directory (list/lookup ACTIVE members, safe display identity only) | `@proteus/directory/server` (`listTenantMembers` / `getTenantMember`) | `packages/directory/AGENTS.md` | ADR-023 |
| Private tenant-scoped file storage | `@proteus/files/server` (`createFilesService`) | `packages/files/AGENTS.md` | ADR-014 |
| Env / config, product theme, proxy-compat | `@proteus/config` · `@proteus/config/server` | — | ADR-009 |
| Transactional email transport | `@proteus/mail/server` (`sendMail`) | `packages/mail/AGENTS.md` | — |
| Schema / migrations / repositories / IDs | `@proteus/database` (+ allowlisted subpaths) | `packages/database/AGENTS.md` | ADR-006/007/011 |
| UI primitives / generic form composition / design system / theming | `@proteus/ui` (shadcn primitives + `FormContainer`/`FormSection`/`FormGrid`/`FormFieldGroup`/`FormActions`) · `@proteus/config` theme | `packages/ui/AGENTS.md`, `docs/design/PROTEUS_DESIGN_SYSTEM.md` | ADR-025 |
| Localization (all user-facing text) | `next-intl` + `apps/web/messages/*.json` | `docs/I18N.md` | — |
| Install / bootstrap / `doctor` (operator CLI) | `pnpm proteus …` (`tooling/installer`) | `tooling/installer/AGENTS.md` | ADR-016/017 |

**IMPLEMENTED / CONFIGURABLE / PLANNED** status for every capability: `docs/PRODUCT_CAPABILITIES.md` (status legend + "Not part of the current foundation"). Never treat a PLANNED capability (Organizations, RLS, S3 storage, entitlements/billing, jobs, event bus, …) as available.

### E. Source-of-truth order

When sources disagree, the earlier wins:

1. **ACCEPTED ADRs** in `docs/adr/` and explicit architecture decisions (ADR-008).
2. **Root `AGENTS.md` + the nearest scoped `AGENTS.md`.**
3. **A package's actual public contract + implementation** (`src/index.ts` / `src/server/*`, its types, its tests).
4. **`ARCHITECTURE.md` and the rest of `docs/`.**
5. **Examples, historical material, code comments, prior task descriptions.**

Follow the higher source and note the drift when a lower one contradicts it.

### F. Product vs foundation — the default

**Do not modify Proteus foundation code (`packages/*`, `tooling/*`) merely because the product needs a feature.**

- **Compose** existing foundation public APIs from the application layer (`apps/web/`) or a `product/<product-name>/` package (ADR-020).
- Implement product-specific behavior (a model's *meaning*, routes, product permissions, product audit event names, product UI) in `apps/web/`.
- Change a `@proteus/*` package **only** when the requirement genuinely belongs to the reusable foundation (it would help any product, not just this one) and breaks no foundation invariant.
- If a foundation change looks necessary: **stop and say so explicitly** — name the gap, the package, and the invariant in play, and whether it needs an ADR — before making a cross-cutting change (see "Safe foundation evolution").

### Startup protocol (substantial product work — not every small edit)

1. Read this section and the root `AGENTS.md`.
2. Identify the app / package(s) the change touches.
3. Read the nearest scoped `AGENTS.md` (`apps/web/AGENTS.md` for app-layer work).
4. Check the ADR(s) governing the area (Foundation map, column 4).
5. Inspect the relevant package's public entrypoint before importing — never reach into internals.
6. Identify tenancy / auth / access / audit / storage implications up front.
7. For substantial or cross-cutting work, state a short implementation plan.
8. Implement the smallest coherent change, then add/adjust tests (`## Testing`).

### Where should this code go?

| You are building… | It goes… |
|---|---|
| A product domain feature (screens, flows, rules) | `apps/web/` — routes, server actions, components |
| A product permission | `proteus.registry.mjs` (`productPermissions`) → `pnpm proteus permissions:sync` → checked with `requirePermission(...)` |
| A product audit event | your own event name `<product-ns>.<domain>.<action>` via `@proteus/audit/server`, composed by the app |
| The authenticated actor | `getAuthenticatedActor(headers)` — never re-parse a session/cookie |
| The current tenant | `resolveTenantContext(headers)` — never build a `TenantContext` yourself |
| An authorization check | `requirePermission(...)` / `authorize(...)` imported from the app's `lib/permissions.ts` (ADR-024) — **not** directly from `@proteus/access/server` — so the registry is guaranteed ensured in the same server module graph, server-side |
| Listing/resolving the current tenant's ACTIVE members for a picker/selector UI (safe display identity only) | **Decided and IMPLEMENTED by [ADR-023](docs/adr/ADR-023-tenant-member-directory-v1.md) — Tenant Member Directory v1 (ACCEPTED; IMPLEMENTED).** `@proteus/directory/server`'s `listTenantMembers` / `getTenantMember` — gate with `requirePermission("proteus.directory.read")` first (not self-gated). Never query `User`/`TenantMembership` directly for this. |
| A reusable shadcn UI primitive or a generic (non-domain) form-composition wrapper needed by both `apps/web` and `product/<product-name>/` | **Decided and IMPLEMENTED by [ADR-025](docs/adr/ADR-025-foundation-ui-ownership-and-form-composition-v1.md) — Foundation UI Ownership and Product Form Composition v1 (ACCEPTED; IMPLEMENTED).** `@proteus/ui` — the shadcn primitives plus `FormContainer`/`FormSection`/`FormGrid`/`FormFieldGroup`/`FormActions`. Never add a shadcn primitive under `apps/web/components/ui/` or a product's own UI folder — `@proteus/ui` is the single owner, consumed by `apps/web` and `product/<product-name>/` as peers, never through each other. |
| A capability reusable by *future* Proteus products | a new `packages/*` — an architectural decision; raise it explicitly |
| Product domain/application/repository/UI code the product wants physically separate from `apps/web/` | `product/<product-name>/` — **Decided by [ADR-020](docs/adr/ADR-020-product-owned-code-root-v1.md) — Product-Owned Code Root v1 (ACCEPTED; IMPLEMENTED).** A first-class pnpm/Turborepo workspace root (`product/*`); `proteus create` excludes its product-authored contents when run from a derived product; a future `proteus update` must never overwrite it implicitly. Foundation does **not** define `product/<product-name>/`'s internal structure — that is the product's decision. |
| A **tenant-owned product data model** + repository + migration | **Decided and IMPLEMENTED by [ADR-018](docs/adr/ADR-018-product-persistence-foundation-v1.md) — Product Persistence Foundation v1 (ACCEPTED; IMPLEMENTED).** `.prisma` source under `packages/database/prisma/schema/product/**` (non-null `tenantId String @db.Uuid @map("tenant_id")` + tenant index + tenant-inclusive `@@unique`; **no** `tenant Tenant @relation(...)`; **never** edit `prisma/schema/foundation/**`; primary key `id String @id @db.Uuid` with **no** `@default` — ADR-007); a `<timestamp>_product_<name>` migration in the one shared history at `prisma/schema/migrations/`, with a hand-authored `FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE`; repositories/queries **outside** foundation packages on the allowlisted `@proteus/database/product` seam — `import { newId, withProductTenantDb } from "@proteus/database/product"` (`data: { id: newId(), … }`); the model ships its own negative cross-tenant test (ADR-011 §14) — build its disposable fixture state via `@proteus/database/product-test-support` (see next row). **Follow ADR-018 — do not reopen the location/ownership decision.** Never add a product model, repository, or query to `packages/database` beyond the `prisma/schema/product/**` sources. |
| The disposable Foundation identity/tenancy state a product's mandatory negative cross-tenant test needs (a test `User`, `Tenant`, ACTIVE membership) | **Decided and IMPLEMENTED by [ADR-021](docs/adr/ADR-021-product-cross-tenant-test-support-v1.md) — Product Cross-Tenant Test Support v1 (ACCEPTED; IMPLEMENTED).** The narrow, TEST-ONLY `@proteus/database/product-test-support` seam — `createProductTestTenant()` / `cleanupProductTestTenant()`. **Never** `@proteus/database/test-support` (Foundation's own unrestricted internal fixture contract) from product code. Allow the seam only for your test files in your own `eslint.config.js` (`PRODUCT_TEST_RESTRICTED_IMPORT_PATTERNS` from `@proteus/eslint-config`), never package-wide. |
| A real audit-wrapped mutation path (`@proteus/audit/server`'s `withAuditTransaction`) a product test wants to exercise end-to-end, with a real actor | **Decided and IMPLEMENTED by [ADR-022](docs/adr/ADR-022-product-test-actor-context-v1.md) — Product Test Actor Context v1 (ACCEPTED; IMPLEMENTED).** The narrow, TEST-ONLY `@proteus/audit/product-test-support` seam — `createProductTestAuditContext(fixture)`, where `fixture` is a `@proteus/database/product-test-support` `ProductTestTenant`. Pass the result directly to `withAuditTransaction`; its actor is always the fixture's own disposable User, and it validates the fixture's branded `scope` before use. ADR-011 §14's negative cross-tenant test itself does NOT require this — `withProductTenantDb` + `scope` remains valid on its own for that test. |

### Foundation invariants to preserve

Pointer list — the linked section/ADR is authoritative, and code boundaries + tests + CI enforce them:

- **Tenancy** — `TenantContext` minted only by `@proteus/tenancy`; fail-closed resolution; every tenant-owned op is scope-bound, no caller `tenantId`; new tenant-owned model ⇒ negative cross-tenant test. (`## Tenancy…`, ADR-003/011)
- **Auth** — Better Auth only behind `@proteus/auth`; no re-implemented session parsing; `session.user.role` is never an auth decision; the 2FA-pending gate holds. (`packages/auth/AGENTS.md`, ADR-004)
- **Access** — authorize server-side, default deny; UI hiding ≠ authorization; product permissions extend the registry, never bypass it. (`## Authorization…`, ADR-012)
- **Invites** — verified-email + single-use + non-OWNER role + atomic acceptance; a normal invite can never grant OWNER. (`packages/invites/AGENTS.md`, ADR-015)
- **Audit** — write only via `@proteus/audit/server`; actor from context, not input; sanitizer throws; append-only **by API contract only, not tamper-proof** — never claim otherwise. (`## Auditability…`, ADR-013)
- **Storage** — server-generated keys; pass the `TenantContext`; app-streamed private download after *your* permission check; no public/signed URLs; no `proteus.files.*` permission. (`packages/files/AGENTS.md`, ADR-014)
- **Database** — no direct `PrismaClient`/generated-client import; Prisma migrations only; an applied migration is append-only (ship a corrective one); UUIDv7 from the one generator; tenant ownership explicit on every tenant-owned model. (`## Prisma…`, `## Migrations…`, ADR-006/007)
- **Test database isolation** — a database-writing test requires `NODE_ENV=test` + an explicit, non-overlapping, marker-stamped `TEST_DATABASE_URL`; no fallback to `DATABASE_URL`; enforced centrally by `getBasePrismaClient()`, never by per-file checks. (`packages/database/AGENTS.md`, ADR-026)
- **i18n** — user-facing text via `next-intl` keys, never hardcoded; en-US + pt-BR both stay populated. (`docs/I18N.md`)
- **UI** — reuse `@proteus/ui`'s primitives/form-composition layer and the theme-preset system; no second UI framework; `@proteus/ui` has no runtime dependency on any other `@proteus/*` package, `apps/web`, or `product/**`. (`packages/ui/AGENTS.md`, `docs/design/PROTEUS_DESIGN_SYSTEM.md`, ADR-025)
- **Security** — never commit secrets or expose server secrets to client components; never weaken auth / tenant isolation to make a test pass. (`## Security`)

### Safe foundation evolution

Product development is expected to surface real foundation gaps. Before changing the foundation, classify each responsibility as **Core**, **Shared Capability**, or **Product Feature** (`ARCHITECTURE.md` §2, "Foundation scope"), and tell a defect in an existing contract apart from a change of contract. Look for an existing solution first; avoid a new dependency, abstraction, or extension mechanism when configuration meets the requirement. Never decide behavior in a common package by a product's name. When a product feature reveals a genuinely reusable Proteus gap:

1. Do **not** silently hard-code a workaround into a foundation package's internals.
2. Name the gap precisely (what is missing, which package, which caller needs it).
3. Decide: **this product** (→ app layer) or the **reusable foundation** (→ a `@proteus/*` change)? If the boundary is not already decided, raise a **Proteus Foundation Question** (below) and wait for the architect.
4. If foundation: preserve existing public contracts and invariants; smallest coherent, scoped change.
5. Update that package's scoped `AGENTS.md` and tests; for a material architectural change, write/amend an **ADR** (ADR-008 — a material change needs an ADR, not just a note).
6. Update `docs/PRODUCT_CAPABILITIES.md` (and `README.md` / `ROADMAP.md` if a public claim changes) if a capability's status changed.

#### Proteus Foundation Question

When a product requirement exposes a missing, ambiguous, or inadequate foundation capability, record the question below and wait for the architect's decision on that boundary. Continue with independent work that is already authorized. Do not modify Proteus automatically, and do not build a parallel local solution.

| Field | Minimum content |
|---|---|
| Need | The action the user must perform and the expected result. |
| Evidence | Contract, file, behavior, or gap observed, with the revision examined. |
| Reuse | The common part, the specific part, and an example from another domain, if applicable. |
| Alternatives | Use what exists, evolve the core, offer an option, keep it in the product, or defer. |
| Impact | Cost, dependencies, compatibility, data, tests, and updates of derived products. |
| Recommendation | The smallest sufficient change and the decision required. |

If a recorded decision (an ACCEPTED ADR or an answered question) fully covers the case, proceed with the authorized work without asking again, and cite the record used.

**`ARCHITECTURE.md` §18 tracks the derived-product foundation questions — keep them separate:**
- **§18.0 — Product-owned code root:** **RESOLVED and IMPLEMENTED by [ADR-020](docs/adr/ADR-020-product-owned-code-root-v1.md)** (ACCEPTED; IMPLEMENTED). `product/<product-name>/` is the reserved top-level workspace root for a product's own domain/application/repository/UI code; Foundation does not define its internal structure. See "Where should this code go?" above.
- **§18.1 — Consuming-product domain persistence:** **RESOLVED and IMPLEMENTED by [ADR-018](docs/adr/ADR-018-product-persistence-foundation-v1.md)** (ACCEPTED; IMPLEMENTED). Follow ADR-018 for where product models/migrations/repositories live — do not reopen it. See "Where should this code go?" above.
- **§18.1a — Product cross-tenant test support:** **RESOLVED and IMPLEMENTED by [ADR-021](docs/adr/ADR-021-product-cross-tenant-test-support-v1.md)** (ACCEPTED; IMPLEMENTED), extended by **[ADR-022](docs/adr/ADR-022-product-test-actor-context-v1.md) — Product Test Actor Context v1** (a separate `@proteus/audit/product-test-support` seam — `createProductTestAuditContext(fixture)` — for `withAuditTransaction`; `packages/database`'s fixture never carries a `TenantContext`-shaped field, only the plain `tenantSlug`). The narrow, TEST-ONLY `@proteus/database/product-test-support` seam builds the disposable `User`/`Tenant`/ACTIVE-membership state ADR-011 §14's mandatory negative cross-tenant test needs — never `@proteus/database/test-support`. See "Where should this code go?" above.
- **§18.2 — Derived product foundation updates:** strategy **ACCEPTED** in [ADR-032](docs/adr/ADR-032-foundation-evolution-and-derived-product-updates.md) (whole-release, manual, agent-assisted updates; history in `product/FOUNDATION_UPDATES.md`) — **not implemented and not validated** by a rehearsal. There is **no** `proteus update` / `sync` / upgrade operation today; `proteusCommit` records only what the product was *created* from. ADR-018's single shared migration history and ADR-020's `product/**` ownership boundary are explicit inputs to §18.2, not a resolution of it — **`product/**` is product-owned, and any future update/sync operation must never overwrite it implicitly.** If a task needs to pull later Proteus changes into a derived product, follow ADR-032's procedure only when the product owner authorizes it in that product's repository — do **not** build an updater or an Update Center, invent a sync command, or overload a provenance field.

**Agent-friendly is not agent-autonomous.** This map makes correct implementation easier and the architecture discoverable. It does not mean an agent may change architecture without review, that documentation replaces tests, or that a security boundary can be inferred from a prompt. Implementation boundaries + tests + explicit ADRs remain the enforcement layers.

## Fundamental Rule

> Proteus must never know Acme CRM. Acme CRM may depend on Proteus.

"Acme CRM" stands for any product built on Proteus.

Proteus is a reusable foundation. Never introduce product-specific business logic, terminology, models, routes, UI, or assumptions into the foundation.

## ADRs Are Authoritative

`docs/adr/` holds ACCEPTED Architecture Decision Records. They outrank `ARCHITECTURE.md`, this file, README.md, code comments, and any example or starter referenced during research.

- Before changing an architectural decision (topology, tenancy, auth boundary, authorization model, data access, IDs/migrations, or governance), read the relevant ADR(s) first.
- Never silently diverge from an ACCEPTED ADR to make code simpler or a test pass. If a decision genuinely needs to change, propose a new/updated ADR — do not just code around the existing one.
- If `ARCHITECTURE.md` or this file ever disagrees with an ACCEPTED ADR, the ADR wins; fix the document.

## Core Principles

- Self-hostable by design.
- Own the data.
- Own the runtime.
- Abstract external providers.
- Prefer explicit architecture over hidden conventions.
- Prefer maintainability and predictability over unnecessary complexity.
- Keep modules independently understandable.
- Preserve strict tenant isolation.
- Security boundaries must never depend only on UI behavior.
- International-first: Proteus is not built English-only and localized later — see "Repository Language & Internationalization" below.

### Working principles — how to apply them (`ARCHITECTURE.md` §2)

- **Current need only.** Build what the current phase needs. "It may be useful later" is not a justification for a feature, abstraction, configuration option, or dependency. If you see a likely future need, mention it in the report instead of building it.
- **State the cost.** When a change adds a dependency, a service, a process, a configuration variable, a mechanism, or noticeable resource use, say in the report what it costs — effort, maintenance, CPU / memory / storage, recurring cost, operational complexity, effect on derived-product updates, agent context — and why the benefit is worth it. Prefer the option with the lowest operating cost that adequately meets security, reliability, maintenance, and evolution.
- **Existing first.** Check the framework, current libraries, and current configuration before adding anything. No premature abstraction, no new service or microservice, no plugin or extension mechanism without a demonstrated benefit.
- **Shared Capabilities need no switch by default.** Add an install / enable / disable mechanism only when its benefit is proportional to its cost (for example, to avoid requiring credentials or opening connections for an unused provider).

## Repository Language & Internationalization

Two distinct rules — do not conflate them:

- **Repository language:** all repository-authored and product-development content (README/AGENTS.md/CLAUDE.md files, architecture docs, ADRs, design docs, code comments meant as documentation, examples, sample data, developer-facing error/documentation text, transactional email *source* copy before localization, UI source keys/naming) is written in natural, professional American English (en-US) — organization/behavior/color/center, not organisation/behaviour/colour/centre. Code identifiers, APIs, protocol names, and established technical/library terminology keep their native conventions regardless. Portuguese (or any other language) never appears in repository documentation or source code except as actual localization content. **Reports and replies to the architect** (chat answers, work reports) are written in Brazilian Portuguese; this does not change the language of anything written into the repository.
- **Product UI localization:** `apps/web`'s user-facing product surfaces are internationalized via `next-intl`, with en-US as the canonical/default locale and pt-BR as the initial secondary locale. New product-facing copy is introduced through translation keys, not hardcoded strings. Full architecture, key conventions, locale resolution order, and how to add a locale: `docs/I18N.md`.

## Stack

- TypeScript
- Next.js / App Router
- React
- Tailwind CSS
- shadcn/ui
- Node.js
- pnpm
- Turborepo
- PostgreSQL
- Prisma
- Better Auth

**Deferred, not mandatory** (architect decision FQ-4; no code or dependency in the repository — `ARCHITECTURE.md` §3): Redis, BullMQ, FastAPI/Python, and Docker / Docker Compose. Do not add a queue, an AI service, a container setup, or a new dependency ahead of a real need. When asynchronous processing is needed, first evaluate a solution that uses the existing PostgreSQL database and compare cost and benefit before proposing a dedicated queue.

Do not replace core technologies without an explicit architectural decision (new/updated ADR).

## Package Boundaries (ADR-001)

- Reusable capabilities belong in `packages/`. Applications under `apps/` consume those capabilities.
- Packages never depend on apps. Avoid circular dependencies between packages.
- Do not import product-specific code into reusable Proteus packages.
- Do not create a package or app before it owns a real, demonstrable capability — no empty scaffolding "for later." See `ARCHITECTURE.md` Section 4/5 for what exists in v0.0.1 and what is deliberately deferred.
- No deep imports into another package's internals; use stable workspace package names.

## Tenancy and Fail-Closed Enforcement (ADR-002, ADR-003, ADR-011)

- `Organization` (Better Auth) and `Tenant` (Proteus) are distinct entities. Never rename `organizationId` to `tenantId`, copy one into the other, or treat them as permanently equivalent — even where their values happen to coincide.
- `Tenant` is mandatory infrastructure; `TenantMembership` is a valid, canonical `User`↔`Tenant` association on its own. `Organization` is a **separate, optional, PLANNED** capability — do not add an `Organization` model, an `organizationId` column, or an `Organization`↔`Tenant` binding as part of tenancy work; that is a future dedicated ADR (ADR-011).
- `TenantMembership` is association only — it carries no role, permission, entitlement, or access decision (that is ADR-005).
- Tenancy must be accessed through the Proteus tenancy abstraction (`TenantContext`), never assumed from a raw ID.
- `TenantContext` is only constructed by the `@proteus/tenancy` resolver — never by client/browser input, feature code, or a cast.
- Tenant resolution is fail-closed and ordered: authenticated actor → candidate tenant selection (explicit selector or the `proteus_active_tenant` candidate cookie; exactly one active membership auto-resolves, zero or many without a selector deny) → tenant exists → tenant is `ACTIVE` → actor has an `ACTIVE` `TenantMembership` → mint. Any missing, ambiguous, or errored step results in **deny** with a stable reason code — no partial context, no best-effort fallback.
- Never trust a tenant identifier supplied by the client without full server-side revalidation.
- Every tenant-owned repository/operation must go through a `TenantContext`-scoped factory; never accept a caller-supplied override of that scope. Proteus itself ships no tenant-owned domain model — those come from consuming products, each with its own mandatory negative cross-tenant tests.
- PostgreSQL RLS is PLANNED, not active — do not enable RLS, add policies, or a bypass role before the dedicated future ADR exists (ADR-011).

## Prisma / Data Access (ADR-006)

- Apps and feature packages never import `PrismaClient` or the generated Prisma client directly. Use the repositories/factories exposed by `packages/database`.
- Do not "fix" a typing error by exporting the raw Prisma client or by adding an optional `tenantId` parameter to bypass scoping.
- Do not create a generic repository (`GenericRepository<T>`) or a repository per table. A repository exists only when it encapsulates real ownership, constraints, transactions, or access policy.
- Raw SQL is isolated in named, parameterized modules inside `packages/database` only — never inline in app/feature code — and must have a tenant-scope leakage test.

## SystemDataAccess (ADR-003, ADR-006)

- Cross-tenant or administrative data access goes exclusively through `SystemDataAccess`, never through a regular tenant-scoped repository with a widened scope.
- Every `SystemDataAccess` call requires a `SystemOperationContext` (actor/service identity, reason, correlation ID) and must be audited.
- `SystemDataAccess` is never a shortcut to work around a typing error, and never used to speed up an ordinary feature that should go through the tenant-scoped path.

## Migrations (ADR-007)

- Use Prisma migrations for all schema changes. Never modify production data or schema manually when a migration is appropriate.
- A migration that has been merged/shared/applied is **append-only** — never edit or rewrite it, including to make a test pass. Ship a corrective migration instead.
- Destructive or potentially blocking changes follow expand → migrate/backfill → contract; do not ship a change that depends on retroactively editing an already-applied migration.
- Do not delete migrations or persistent volumes merely to resolve a development problem.

## IDs (ADR-007)

- New Proteus-owned entities use UUIDv7, generated through the single centralized generator — never `autoincrement()`, ad hoc `cuid()`, or UUIDv4 for new Proteus-owned models.
- Tables controlled by Better Auth keep their own adapter-supported ID format; never coerce them into Tenant IDs.
- No ID — public or internal, Proteus-owned or Better-Auth-owned — is ever treated as authorizing by itself.

## Authorization (ADR-004, ADR-005, ADR-012)

- Better Auth authenticates. Tenancy resolves the `TenantContext`. Proteus Access (`packages/access`) authorizes. Do not couple application authorization to Better Auth internals; do not use `session.user.role` (or similar session data) to authorize; a valid `TenantMembership` is **not** an authorization decision (ADR-011).
- Authorize by calling `@proteus/access/server`'s `authorize(...)` / `requirePermission(...)` — server-side, with an already-resolved `AuthenticatedActor` + `TenantContext`. Never add `if (role === ...)` in a route/action to bypass it.
- Default is **deny**; the only ALLOW paths are the built-in OWNER role (`grantsAllInTenant`) and a matched role permission. Environment never changes an ALLOW outcome. Absence of information never produces an allow.
- Access v1 is **tenant-scoped RBAC only**: a canonical dotted permission string, tenant-owned `Role` (one built-in `owner`) + `RolePermission` + `RoleAssignment` (multiple roles per user → union), a GLOBAL `PermissionDefinition` catalog synced from a code registry by an explicit deploy step (`syncPermissionRegistry`, **not** on app boot). No Organizations, no ABAC/policy engine, no policy DSL, no direct user→permission grants, no client permission summary, no durable audit DB — each is a separate future decision.
- Permission, Policy, and Entitlement stay distinct and never merged: an entitlement never grants a permission that doesn't otherwise exist; billing/plan concepts never enter `Permission`. (Policy/Entitlement are not built in v1.)
- Access persistence is reached only via `@proteus/database/access` (allowlisted to `@proteus/access`) — feature/app code must not create a `RoleAssignment` / `RolePermission` directly. `SystemDataAccess` is the sanctioned bootstrap/sync path.
- Hiding something in the UI is never a substitute for a server-side authorization check. Reason codes returned to the client carry no sensitive detail.
- **Platform Admin and tenant data ([ADR-033](docs/adr/ADR-033-platform-admin-tenant-data-boundary-v1.md), implemented).** The Platform Admin has no implicit access to a tenant's private data: it resolves a tenant only through an ACTIVE membership and is authorized only by the roles it holds there. Never add a Platform Admin special case to tenant resolution, `authorize()` or any page/action. Support happens through a normal invitation, role assignment, and removal of the member by the tenant's administrator (`removeMember`, [ADR-035](docs/adr/ADR-035-member-removal-v1.md)). Do not build impersonation, a support portal, approval flows, break-glass access, or access timers.
- **Removing a member ([ADR-035](docs/adr/ADR-035-member-removal-v1.md)).** Use `removeMember` from `apps/web/lib/permissions.ts`; never set `TenantMembership.status` or delete `RoleAssignment` rows directly. It refuses OWNER/system/grants-all holders and self-removal unconditionally.

## Auditability (ADR-013)

- **Durable audit is different from operational logging.** `packages/database/src/audit.ts` (`emitAuditEvent`) is the operational structured **stdout** sink — keep it. `@proteus/audit` is the **durable, append-only PostgreSQL** accountability record: who did what, to which resource, in which tenant, when, with what outcome.
- Record audit only through `@proteus/audit/server` — `recordAuditEvent(input, ctx)` (requires an explicit `durability: "required" | "best_effort"`), `withAuditTransaction(tenantContext, cb)` (business mutation + audit in ONE transaction — use this when a missing audit line is unacceptable), `recordAuditEventTx(tx, …)`, `recordSystemAuditEvent(input, systemContext)`. Never write `AuditEvent` / `SystemAuditEvent` rows directly; never import `@proteus/database/audit` outside `packages/audit`.
- The audit actor is taken from `TenantContext` / `SystemOperationContext` — the event input has **no** actor / tenant field. Do not pass an actor id.
- `AuditEvent` is tenant-owned (RLS-ready); `SystemAuditEvent` is GLOBAL (tenant-less control-plane history). No synthetic "system tenant".
- **Metadata is sanitised and the sanitizer throws** (never redacts): ≤ 4 KB, ≤ 2 nested object levels, ≤ 1 KB strings, no arrays / Dates / blobs / whole-entity dumps, and no password / token / secret / credential / cookie / session / API-key / OAuth / TOTP key. Pass identifiers and scalar deltas; the only nesting allowed is `changes: { field: { from, to } }`.
- Audit is **append-only by API contract, NOT tamper-proof / not DB-immutable in v1** — never claim otherwise. `actorId` / `resourceId` are not FKs; history survives deletion.
- Reading audit is default-deny and **caller-enforced**: `requirePermission("proteus.audit.read")` then `queryAuditEvents(...)`. `@proteus/audit` never imports `@proteus/access`. `proteus.audit.export` does not exist in v1.
- Do not add an event bus / outbox / queue, a persisted event catalog, before/after snapshots, IP/User-Agent columns, a `requestId` column, DB-level immutability, or `proteus.audit.export` as part of Audit — each is a separate future decision. A Domain Events / Outbox foundation is separate and not built.

## File Storage (ADR-014)

- **Binary file content is NEVER stored in PostgreSQL.** `StoredFile` is tenant-owned metadata + a **server-generated** storage key; the bytes live behind a pluggable `StorageProvider`.
- Store / fetch / delete files only through `@proteus/files/server`'s `createFilesService()` — `beginUpload` → `finishUpload` (two-step, streamed), `putGenerated` (server-generated files), `getFile` / `getReadableFile` / `listFiles`, `deleteFile`, `reconcile`. Never write `StoredFile` rows directly; never import `@proteus/database/files` outside `packages/files`.
- **Storage keys are server-generated ONLY** (`tenants/<tenantId>/<yyyy>/<mm>/<fileId>`). Never derive a key from a filename / browser MIME / caller input; never accept a key from a request; never expose one in a DTO or to a client. `originalName` / `displayName` are sanitised METADATA ONLY — never a path, never a raw header.
- Pass a `TenantScope` (your `TenantContext`) to every operation; `tenantId` is never a caller parameter; a forged scope is rejected. Uploads are **streamed** (never fully buffered); SHA-256 + byte count are one pass; only the head is sniffed. `checksumSha256` is a **content hash only** — never claim legal-evidence / tamper-proof / chain-of-custody.
- The **`UploadPolicy`** (`allowedMediaTypes`, `maxBytes`, `allowZeroByte? = false`) is trusted, server-side, from application code — never browser params. The **detected** media type must satisfy the allowlist; browser `Content-Type` and the extension are advisory. Proteus hard ceiling is `PROTEUS_STORAGE_MAX_BYTES` (default 100 MiB, configurable up). Zero-byte files are rejected unless the policy allows them.
- **Download is app-streamed and private** — no public / permanent / signed / presigned URLs. The application composes `requirePermission(<product permission>)` before a Files call. `@proteus/files` imports **neither `@proteus/access` nor `@proteus/audit`**; there is **no `proteus.files.*` permission**; durable audit is the consuming product's own domain event.
- **Local provider:** `PROTEUS_STORAGE_LOCAL_ROOT` must be an absolute path OUTSIDE any web-served directory (no `public_html` / `apps/web/public` / static path) — **no deployment-specific path is hardcoded in source**. Every path is `resolve(root, key)` and must stay inside root; temp-then-`fsync`-then-`rename()` atomic write; symlinks refused for read/head; delete idempotent + non-recursive.
- Do not add an S3 / R2 / MinIO provider, signed / presigned URLs, resumable / chunked upload, a checksum index / deduplication, thumbnails / image processing, `proteus.files.*` permissions, a `files → audit` dependency, a background reconciliation worker, or reference upload/download routes in `apps/web` as part of Files v1 — each is a separate future decision. **Tenant deletion is not object-safe** (the FK cascade deletes metadata, not physical objects) — a future Tenant Lifecycle ADR must orchestrate object cleanup.

## Tenant Invitations (ADR-015)

- A **Proteus `Tenant` invitation is NOT a Better Auth Organization-plugin invitation** (ADR-015 refines ADR-004). It creates Proteus-owned `TenantMembership` + `RoleAssignment` state. Organizations are not involved; `Tenant` ≠ `Organization` and "Better Auth authenticates, Proteus authorizes" are unchanged.
- Create / resolve / accept / decline invites only through `@proteus/invites/server`'s `createInviteService()` — `createInvite` / `listInvites` / `getInvite` / `revokeInvite` / `resendInvite` / `resolveInvite` / `acceptInvite` / `declineInvite`. Never write `TenantInvite` / `TenantMembership` / `RoleAssignment` rows for an invite directly; never import `@proteus/database/invites` outside `packages/invites`.
- **The raw invite token is never stored / logged / audited.** `crypto.randomBytes(32)` → base64url (256 bits), returned once in memory. Only `sha256(rawToken)` hex is persisted, in `TenantInvite.tokenHash`, and it is NULLed on every terminal state (ACCEPTED / DECLINED / REVOKED). No JWT.
- **Acceptance is fail-closed and atomic.** It requires an authenticated `AuthenticatedActor` with `emailVerified === true` whose normalized email equals the invited email (possession of the URL is never enough), a `tenant.status === "ACTIVE"`, and — if the invite carries a `roleId` — a still-valid **non-OWNER** role (re-checked inside the transaction; an invalid role aborts the whole acceptance). One transaction creates/reactivates the `TenantMembership`, applies the `RoleAssignment`, marks the invite `ACCEPTED`, clears `tokenHash`, and writes a tenant-owned `proteus.invite.accepted` `AuditEvent` — all or nothing.
- **A normal invite can NEVER grant OWNER** (`key === "owner"` / `isSystem` / `grantsAllInTenant` rejected at creation AND acceptance). Owner transfer is a separate future capability.
- **Expiry is derived** (`status === "PENDING" && expiresAt <= now`) — no persisted `EXPIRED`, no scheduler, no `@proteus/jobs`. TTL `PROTEUS_INVITE_TTL_HOURS` (default 72). A per-`(tenant, email)` cooldown `PROTEUS_INVITE_RESEND_COOLDOWN_SECONDS` (default 60) is the only abuse control; do not build a rate-limit platform.
- **A deliberately-revoked member CAN re-enter** — but only through a fresh invite from a holder of `proteus.invite.write`, accepted with a verified matching email, and audited. It is never silent.
- `@proteus/invites` imports **neither `@proteus/access` nor `@proteus/audit` nor `@proteus/mail`**. It owns `proteus.invite.write` / `proteus.invite.read` (`PROTEUS_INVITE_PERMISSIONS`); the application composes them into the registry and calls `requirePermission(...)` before the admin operations, resolves the actor via `@proteus/auth/server`, builds `/invite/<rawToken>`, and renders + sends the email (or its own branded copy) via `@proteus/mail`. DB and SMTP are not atomic — on send failure the invite stays PENDING and `resendInvite` (revoke-and-replace, new token) is the compensation.
- Do not add multi-role invites, a scheduler / worker, a rate-limit platform, an `apps/web` acceptance route or UI, an `invites → audit` / `invites → mail` dependency, or `proteus.invite.*` to `@proteus/access` as part of Invites v1. RLS remains PLANNED / not enabled; the pre-membership token-resolution path is a documented control-plane exception.

## Install / Bootstrap (ADR-016)

- `@proteus/installer` (`tooling/installer`, CLI bin `proteus`) is **operator/dev tooling** — it orchestrates existing public/server APIs and is **never a runtime dependency of `apps/web`** or any feature package. Use `pnpm proteus install` / `pnpm proteus doctor` / `pnpm proteus permissions:sync` / `pnpm proteus tenant:bootstrap`; do not re-implement its steps ad hoc.
- **`bin.proteus` is the committed, dependency-free `bin/proteus.mjs`** (never `dist/cli.js` — `dist/**` is git-ignored + excluded by `proteus create`, so a fresh derived tree has no compiled CLI and `pnpm install` could not link it). It is a **pure entry point** — no `process.argv[1]`/main-module guard (that broke `pnpm proteus` under pnpm's symlinked `.bin` shim); helpers live in `bin/bootstrap-lib.mjs`. It answers `create` / `--version` / `--help` / `prepare` build-free and, for any other command, compiles the installer's `@proteus` closure **once** via `turbo run build --filter=@proteus/installer...` (order from the workspace graph — do NOT hard-code a package build list), then dispatches. Preparation is **quiet** (`✓ Installer ready`) unless `--verbose` / `PROTEUS_VERBOSE=1`; a failure prints operator guidance, never a maintainer build command by default. Keep these `.mjs` `node:*`-only, no `@proteus/*` imports, no DB. `@proteus/database`'s `build` runs `prisma generate` **before** `tsc`; that generate is schema-only codegen — the fail-closed *instance* `prisma generate` (ADR-016 §22) is unchanged.
- **Operator Installation Experience (ADR-016 §31, §31a–c):** `proteus install` interactive asks **semantic** questions only (app URL, DB host/port/login/password, storage folder, email, first workspace) — **never** a `postgresql://…` URL, SSL-mode jargon, or internal paths — seeds defaults from `proteus.source.json`/`package.json`, shows one secret-free **Review screen**, then **one** `Proceed?`; after which no per-step prompts. `--advanced` unhides technical prompts; flags/env always work. Mode A uses an operator-created `<slug>_installer` bootstrap login (`CREATEDB CREATEROLE NOSUPERUSER`) — Proteus never runs `sudo`/`psql`/`pg_hba`. Privilege + reachability are checked **before** any mutation; a Mode-A generated password is persisted immediately so a re-run resumes. Every operator error states what failed / what to do next / safe-to-re-run. Operator guide: `docs/INSTALL.md` (not the ADRs).
- **Installer vs deployment is a hard boundary.** The installer prepares the *application* (env, secrets, DB connectivity, optional non-destructive app role/db creation, `migrate deploy`, `generate`, permission sync, local storage, structural mail validation, optional first Tenant/OWNER, health checks). It does **nothing** with DNS, Cloudflare, CyberPanel/OpenLiteSpeed / any reverse proxy, systemd, TLS, firewall, Linux packages, the PostgreSQL server, Node install, Docker, OS hardening, backups, or CI/CD. Deployment recipes are documentation (`docs/deployment/`), per environment — never automated inside the installer.
- **DB-admin DDL and `pg` stay out of the runtime graph.** `CREATE ROLE` / `CREATE DATABASE` live only in `@proteus/installer` (via `pg`, an installer-scoped optional dependency); `pg` and `@proteus/database/installer` are lint-allowlisted to `tooling/installer` only. Never add DB-admin to `@proteus/database`. Mode A is opt-in and **non-destructive** — it never `DROP`s / `ALTER`s an existing role's password / recreates a database / `TRUNCATE`s; an existing role/database is preserved.
- The installer runs only `prisma migrate deploy` / `migrate status` / `generate` (argv arrays, never a shell string). **Never** `migrate dev` / `db push` / `migrate reset` / `migrate resolve --force`. `drift-or-failed` status → STOP (raw redacted output). A `deploy` failure → STOP for idempotent forward recovery; **no destructive rollback**. **`prisma generate` is fail-closed** — a failure STOPS the install unless the operator explicitly passed `--skip-generate`.
- **Existing-database (Mode B) input:** a full `DATABASE_URL` (non-interactive/CI), or semantic interactive fields (`Host [localhost]` / `Port [5432]` / `Database name` / `Database login` / `Database password` echo-off) the installer assembles into a URL internally — the operator never composes one. `SSL auto` → `disable` (local) / `require` (remote) — the `pg` driver has no opportunistic-TLS fallback (`prefer` behaves like `require`, failing hard against a non-TLS server), so `disable` is the coherent default for local PostgreSQL; SSL is `--advanced`-only interactively. The password comes from the prompt or `PROTEUS_DB_PASSWORD` / `PGPASSWORD`, **never a flag**. Generic PostgreSQL — no hosting-panel assumption.
- **Running as root:** when the installer (or `doctor`) runs as `root`, it WARNs that the application's runtime Linux user must have read/write access to the storage root; it does **not** `chown` and `doctor` will not claim runtime-user writability from root's own `fs.access`. Run the installer as the app's runtime user, or verify ownership/permissions before starting the app. `--app-user` is PLANNED/backlog.
- **Env:** canonical split kept (`packages/database/.env` + `apps/web/.env`); refuse an existing file unless `--update`; `--update` merges missing keys only (existing keys preserved; a differing value is a WARN, left as-is); atomic write, `0o600`, `.bak` first; **secret values never printed**. `BETTER_AUTH_SECRET` is generated only if absent and **never rotated**. `BETTER_AUTH_URL` is the one canonical origin (no `APP_PUBLIC_URL`).
- **First Tenant / OWNER is optional (default OFF).** Canonical command `proteus workspace:create` (`tenant:bootstrap` is the technical alias). The installer **never** creates a Better Auth user, **never** issues an OWNER invite, and **never** weakens Invites' OWNER restrictions. The operator signs up + verifies email through normal Auth; then `proteus workspace:create --owner-email …` attaches OWNER to that existing verified user via the audited `SystemDataAccess` control plane. Idempotent via the real `findTenantBootstrapState` lookup (ADR-016 §26): absent → provision; this user already has valid OWNER access (ACTIVE membership + OWNER role, not a Role row alone) → clean no-op; ownerless → confirm, then restore complete OWNER access atomically; a different user already owns it → explicit conflict, never an automatic owner change. Installer ≠ customer onboarding.
- **Permission-catalog sync** is an explicit installer/deploy step (`syncPermissionRegistry`), **never** on app boot. The installer composes the three Proteus-core descriptor lists plus an optional project `proteus.registry.mjs` (`productPermissions`) — no product permission strings live in installer source.
- Idempotency is decided from real system state, not `.proteus/instance.json` (provenance is advisory, secret-free, gitignored). No install-state journal. **`--dry-run` writes nothing anywhere.** Central `redact()` over all output including child-process errors. Install Foundation v1 makes **no Prisma schema change** and adds **no migration** or install-state table.
- **Without explicit per-command authorization**, do not run the installer's real `prisma` / `pg` / first-tenant / permission-write / end-to-end paths without explicit per-command authorization; unit tests mock every one of them (ADR-016 §22, and "Resource-Constrained Environments" below).

## Project Initialization — `proteus create` (ADR-017)

- **`proteus create <destination>` is the step BEFORE `proteus install`:** it turns a Proteus source tree into a clean, independent product source tree, ready for `pnpm install` then `pnpm proteus install`. Same `proteus` lifecycle CLI (`tooling/installer`). Full detail: [ADR-017](docs/adr/ADR-017-project-initialization-foundation-v1.md); operator guide: [docs/PROJECT_INITIALIZATION.md](docs/PROJECT_INITIALIZATION.md).
- **Two entrypoints, one shared core.** `node tooling/installer/create.mjs <dest>` (zero-dependency bootstrap — runs on a pristine checkout, `node:*` only, no `pnpm install`/build), `pnpm proteus create <dest>` (installed CLI), and `pnpm create-project <dest>` all delegate to `tooling/installer/create-core.mjs`. Never duplicate the copy/safety logic; never make those three `.mjs` files import anything but `node:*` + each other.
- **Fail-closed allowlist.** An entry not covered by the template manifest is **not copied**. When the source is a Git repo, every copied file must be tracked at HEAD and its **committed** bytes are written (an uncommitted edit is never silently included). Symlinks are never followed. Edit BOTH `template-manifest.mjs` (truth) and `proteus.template.json` (byte-identical mirror) — a test enforces parity. No second denylist.
- **Never copied:** `.git/`, `.env*` (≠ `.env.example`), `node_modules/`, build output, `.turbo/`, `.proteus/`, `.dev-outbox/`, storage roots, **`.claude/`**, **`skills-lock.json`**, editor state, keys/logs, symlinks, and `docs/internal/**` + `docs/commercial/**` (reserved for future maintainer/commercial docs). **Inherited:** all `AGENTS.md` / `CLAUDE.md` / `ARCHITECTURE.md` / `docs/**` including every ADR.
- **No Git writes, no `--git-init` in v1.** `.git/` is never copied; the derived project has no repository until the operator runs `git init` themselves. Read-only Git only (`rev-parse`, `describe`, `status`, `ls-files`, `cat-file`).
- **Atomic** (temp sibling dir → `rename`; cleanup on any failure). **Destination:** absolute + safe; not the source / inside it / containing it; parent exists; no symlink components; missing → create after confirm; empty → after confirm; **non-empty → ABORT** (no merge/overwrite/clean/`--force`).
- **Root:** WARN (injected `getuid` seam); **never `chown`**. `--app-user` PLANNED.
- **Provenance — three distinct records, never conflated** (ADR-016 §28, ADR-017 §11): **source** = `proteus.source.json` (authoritative, committed; `proteus create` writes it from live read-only Git — full HEAD SHA always, release tag only when HEAD is exactly that tag, never relabelled); **installer identity** = `tooling/installer/src/version.ts` `INSTALLER_VERSION` (what `proteus --version` prints) + `INSTALLER_BUILD_RELEASE`/`INSTALLER_BUILD_COMMIT` (the installer package build `proteus-v0.1.0`/`3951a53` — renamed from `PROTEUS_RELEASE`/`PROTEUS_COMMIT`; both values name objects from before publication that are not in this repository, and [ADR-034](docs/adr/ADR-034-versioning-and-release-policy-v1.md) will replace them — until it is implemented, do not change them as a side effect of other work); **runtime** = `.proteus/instance.json` (`schemaVersion 2`), where `proteus install` copies source provenance into a `source` block via `resolveSourceProvenance()`. Installer build constants are NEVER written as a product's `proteusCommit`/`proteusRelease`; a malformed `proteus.source.json` → `origin:"unknown"` + WARN, never invented.
- **Boundary:** `create` never runs `pnpm install` / the installer / Prisma / a DB or service op / Docker / a Git write. Non-Git distribution + baked provenance are DEFERRED / PLANNED.
- **Safety rule:** do not run a real `create` into a real destination without explicit authorization; tests use fixture repos + temp dirs.

## External Providers

- Core functionality must not require a hosted third-party SaaS.
- Providers such as payment gateways, email services, object storage, and AI APIs must remain replaceable where practical, accessed through provider abstractions.
- Baseline self-hostable options must be preserved.

## Security

Never:

- commit secrets
- commit `.env` files containing secrets
- hard-code credentials or API keys
- expose server secrets to client components
- bypass authorization for convenience
- trust a tenant identifier supplied by the client without server-side validation
- weaken authentication or tenant isolation merely to make a test pass

## Testing

New behavior should have appropriate automated coverage:

- unit tests for isolated logic
- integration tests for package/database boundaries
- E2E tests for critical user flows

Critical authentication, authorization, tenancy, and billing behavior requires tests. Specifically:

- every new tenant-owned repository/operation requires a **negative cross-tenant isolation test** (create two tenants, attempt a cross-tenant read/update/delete, and assert it fails);
- every new protected Proteus Access action requires at least one enforcement test (unauthenticated actor, invalid membership, and a resource belonging to another tenant).

**Test Database Safety / Isolation v1 ([ADR-026](docs/adr/ADR-026-test-database-safety-isolation-v1.md)):** a database-writing Foundation or Product test must run with `NODE_ENV=test` and an explicitly configured, dedicated `TEST_DATABASE_URL` — there is no fallback to `DATABASE_URL`, ever. `NODE_ENV` is the *only* signal this rests on — Proteus cannot otherwise tell "a test" from ordinary runtime, so `NODE_ENV !== "test"` (including an ad hoc `node --test` run that skips the sanctioned script) is always unguarded, ordinary `DATABASE_URL` access, exactly as before this ADR; do not describe or rely on any stronger detection. Every DB-writing package's own `test` script — Foundation's and any `product/<name>/`'s alike — MUST set `NODE_ENV=test` itself (`product/README.md` documents the required pattern). `getBasePrismaClient()` (`packages/database`) enforces the rest centrally; provision the test database with `pnpm proteus test-db:init` (never a manual SQL procedure), and check readiness with `proteus doctor`. Never add a per-file or per-model safety check of your own — the guard is structural, at `getBasePrismaClient()`, and covers every existing and future call site automatically.

## AI Development

Coding agents are first-class contributors to this repository.

Before changing code:

1. Inspect the relevant existing implementation.
2. Check whether an ADR governs the area you're touching; read it before proceeding.
3. Understand package boundaries and dependencies.
4. Prefer the smallest coherent change.
5. Preserve existing public contracts unless the task explicitly changes them.
6. Update tests and documentation when behavior changes.

Do not invent APIs, database fields, environment variables, or architectural conventions without checking the repository (and its ADRs) first.

An audit or a documentation task does not authorize implementation, operational configuration changes, dependency updates, migrations, publishing, or changes to derived products.

## Scoped Instructions in High-Risk Directories (ADR-008)

When a high-risk package is created — `packages/database`, `packages/auth`, `packages/tenancy`, `packages/access`, and similarly sensitive future packages — it must receive its own scoped `AGENTS.md` **at the time it is created**, explaining its specific invariants, boundaries, and escape hatches. Do not defer this to "later," and do not create such a package without one.

`CLAUDE.md`, if it exists, is only a short bridge pointing to this file and to `docs/adr/` — it must never contain a second, divergent set of normative rules.

## Commands and Environment

- Use `pnpm` as the package manager. Do not introduce npm, Yarn, or Bun lockfiles.
- Prefer repository-defined scripts over ad-hoc commands.

## Resource-Constrained Environments

Proteus is often developed on small servers. Keep validation proportionate:

- Prefer the **smallest check scoped to the files or package you changed** — e.g. `tsc --noEmit` on the one touched package, `node --test test/<one-file>.mjs`, `eslint <changed-paths>`. Full builds and repo-wide lint/typecheck/test runs belong in CI (`.github/workflows/ci.yml`).
- Never run more than one heavy CPU/memory process at a time.
- Never leave Node, Next, `tsc`, test runners, watchers, or dev servers running in the background after a task.
- Never restart infrastructure services (database, web server, reverse proxy, containers) without explicit authorization from the human operator.
- Clean up only the temporary files the task itself created, and only after confirming the task succeeded.

Machine-specific rules (hardware limits, local service names, stricter authorization requirements) belong in an untracked `CLAUDE.local.md` or equivalent local agent file, never in this file.

## Destructive / Forbidden Operations

Never perform, without explicit authorization from the human operator:

- destructive database, filesystem, Docker, or infrastructure operations
- running a migration against a shared/production database
- deleting migrations or persistent volumes to resolve a development problem
- installing, removing, or upgrading dependencies beyond what the current task requires
- starting containers, scaffolding apps/packages, or running project setup commands "to see if it works"

## Git Rules

- Do not run `git commit`, `git push`, create branches, rewrite history, or modify remotes unless explicitly instructed by the human operator.
- Do not discard unrelated working-tree changes.

## Documentation

- Architectural decisions that materially change Proteus require an ADR, not just a note in `ARCHITECTURE.md` or this file.
- Keep documentation synchronized with implementation; when a contract changes, update the relevant ADR/architecture doc in the same change set.
- When a user-visible Proteus capability is completed, removed, or materially changed, update `docs/PRODUCT_CAPABILITIES.md` in the same change set. Planned capabilities must never be described there (or anywhere else) as already implemented.
- Before creating a document, look for an equivalent one. Preserve history, IDs, and decisions in force; consolidate duplicates and link the rest to the primary source. Never rewrite an ACCEPTED ADR to erase history — supersede or complement it with a new ADR.
- When documents conflict substantively and no decision in force resolves it, record the alternatives and the consequence of each choice. Do not delete the divergence or present it as resolved.
- Keep status words honest: *decision approved*, *documentation updated*, *implementation pending*, *implementation existing*, and *behavior validated* are different states. Never mark a deficiency as fixed because its resolution was approved or documented.
- **Versioning ([ADR-034](docs/adr/ADR-034-versioning-and-release-policy-v1.md)).** Proteus uses Semantic Versioning with `vX.Y.Z` tags. Record notable changes under "Unreleased" in `CHANGELOG.md` in the same change set, with breaking changes listed explicitly. Write only what the history shows. Never create, move, or delete a tag or publish a release without explicit authorization.

## Decision Priority

When requirements conflict, prioritize:

1. Security and tenant isolation
2. Data integrity
3. Architectural invariants
4. Self-hostability
5. Backward compatibility
6. Maintainability
7. Developer experience
8. Performance optimization

Do not optimize prematurely at the expense of architecture or correctness.
