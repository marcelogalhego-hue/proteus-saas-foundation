# Proteus SaaS Foundation — Architecture

## 0. Authoritative Decisions

This document is a consolidated view of the architecture. Where it conflicts with an ACCEPTED Architecture Decision Record (ADR), **the ADR is authoritative** and this document must be corrected to match it — not the other way around. Do not silently override an ACCEPTED ADR by editing this file; propose an ADR change instead.

| ADR | Title | Status |
|---|---|---|
| [ADR-001](docs/adr/ADR-001-monorepo-topology.md) | Monorepo Topology | ACCEPTED |
| [ADR-002](docs/adr/ADR-002-tenant-model.md) | Tenant Model | ACCEPTED |
| [ADR-003](docs/adr/ADR-003-tenant-enforcement.md) | Tenant Enforcement | ACCEPTED |
| [ADR-004](docs/adr/ADR-004-better-auth-boundary.md) | Better Auth Boundary | ACCEPTED |
| [ADR-005](docs/adr/ADR-005-proteus-access-v1.md) | Proteus Access V1 | ACCEPTED |
| [ADR-006](docs/adr/ADR-006-prisma-data-access.md) | Prisma Data-Access Strategy | ACCEPTED |
| [ADR-007](docs/adr/ADR-007-migration-id-strategy.md) | Migration and ID Strategy | ACCEPTED |
| [ADR-008](docs/adr/ADR-008-agent-native-governance.md) | Agent-Native Governance | ACCEPTED |
| [ADR-009](docs/adr/ADR-009-reverse-proxy-origin-compat.md) | Reverse-Proxy Origin Compatibility | ACCEPTED |
| [ADR-011](docs/adr/ADR-011-tenancy-foundation-v1.md) | Tenancy Foundation v1 (refines ADR-002 / ADR-003) | ACCEPTED |
| [ADR-012](docs/adr/ADR-012-access-rbac-foundation-v1.md) | Access / RBAC Foundation v1 (refines ADR-005) | ACCEPTED |
| [ADR-013](docs/adr/ADR-013-audit-event-log-foundation-v1.md) | Audit / Event Log Foundation v1 | ACCEPTED |
| [ADR-014](docs/adr/ADR-014-files-storage-foundation-v1.md) | Files / Storage Foundation v1 | ACCEPTED |
| [ADR-015](docs/adr/ADR-015-invites-foundation-v1.md) | Invites / Tenant Invitations Foundation v1 (refines ADR-004) | ACCEPTED |
| [ADR-016](docs/adr/ADR-016-install-bootstrap-foundation-v1.md) | Install / Bootstrap Foundation v1 | ACCEPTED |
| [ADR-017](docs/adr/ADR-017-project-initialization-foundation-v1.md) | Project Initialization Foundation v1 | ACCEPTED |
| [ADR-018](docs/adr/ADR-018-product-persistence-foundation-v1.md) | Product Persistence Foundation v1 | ACCEPTED (IMPLEMENTED) |
| [ADR-019](docs/adr/ADR-019-user-access-lifecycle-platform-admin-v1.md) | User Access Lifecycle & Platform Admin Semantics v1 | ACCEPTED (IMPLEMENTED) |
| [ADR-020](docs/adr/ADR-020-product-owned-code-root-v1.md) | Product-Owned Code Root v1 | ACCEPTED (IMPLEMENTED) |
| [ADR-021](docs/adr/ADR-021-product-cross-tenant-test-support-v1.md) | Product Cross-Tenant Test Support v1 | ACCEPTED (IMPLEMENTED) |
| [ADR-022](docs/adr/ADR-022-product-test-actor-context-v1.md) | Product Test Actor Context v1 | ACCEPTED (IMPLEMENTED) |
| [ADR-023](docs/adr/ADR-023-tenant-member-directory-v1.md) | Tenant Member Directory v1 | ACCEPTED (IMPLEMENTED) |
| [ADR-024](docs/adr/ADR-024-product-permission-registry-runtime-contract-v1.md) | Product Permission Registry Runtime Contract v1 | ACCEPTED (IMPLEMENTED) |
| [ADR-025](docs/adr/ADR-025-foundation-ui-ownership-and-form-composition-v1.md) | Foundation UI Ownership and Product Form Composition v1 | ACCEPTED (IMPLEMENTED) |
| [ADR-026](docs/adr/ADR-026-test-database-safety-isolation-v1.md) | Test Database Safety / Isolation v1 | ACCEPTED (IMPLEMENTED) |
| [ADR-027](docs/adr/ADR-027-platform-admin-bootstrap-gate-v1.md) | Platform Admin Bootstrap Gate v1 | ACCEPTED (IMPLEMENTED) |
| [ADR-028](docs/adr/ADR-028-tenant-invite-acceptance-web-flow-and-mail-branding-v1.md) | Tenant Invite Acceptance Web Flow + Product Mail Branding v1 | ACCEPTED (IMPLEMENTED) |
| [ADR-029](docs/adr/ADR-029-tenant-roles-v1.md) | Tenant Roles v1 (default ADMIN / MEMBER) | ACCEPTED (IMPLEMENTED) |
| [ADR-030](docs/adr/ADR-030-manage-member-access-v1.md) | Manage Member Access v1 | ACCEPTED (IMPLEMENTED) |
| [ADR-031](docs/adr/ADR-031-manage-tenant-role-permissions-v1.md) | Manage Tenant Role Permissions v1 | ACCEPTED (IMPLEMENTED) |
| [ADR-032](docs/adr/ADR-032-foundation-evolution-and-derived-product-updates.md) | Foundation Evolution and Derived-Product Updates | ACCEPTED (NOT IMPLEMENTED, NOT VALIDATED) |
| [ADR-033](docs/adr/ADR-033-platform-admin-tenant-data-boundary-v1.md) | Platform Admin Tenant-Data Boundary v1 (supersedes part of ADR-019) | ACCEPTED (IMPLEMENTED — Unreleased) |
| [ADR-034](docs/adr/ADR-034-versioning-and-release-policy-v1.md) | Versioning and Release Policy v1 | ACCEPTED (PARTIAL — CHANGELOG only) |
| [ADR-035](docs/adr/ADR-035-member-removal-v1.md) | Member Removal v1 (extends ADR-030) | ACCEPTED (IMPLEMENTED — Unreleased) |

There is no ADR-010 in this repository; the number is unused. When an ADR is
ACCEPTED but its implementation is pending, the code still behaves as before
until the implementation lands: read the "Implementation" line of each ADR.
For the Platform Admin, ADR-033 replaces part of ADR-019, and the code
follows ADR-033.

---

## 1. Purpose

Proteus SaaS Foundation is an AI-native, self-hostable foundation for building modern SaaS applications.

Its goal is to provide a reusable, production-oriented base for multiple products while keeping product-specific business logic outside the foundation.

**Core rule:**

> Proteus must never know Acme CRM. Acme CRM may depend on Proteus.

"Acme CRM" stands for any product built on Proteus.

---

## 2. Product Principles

### Self-hostable by design

Proteus must not require mandatory third-party SaaS services for core functionality.

> Own the data. Own the runtime. Abstract the providers.

External services may be supported through adapters, but the system must remain operational with self-hosted infrastructure.

### AI-native

Proteus must be designed so that coding agents such as Codex and Claude Code can understand, extend, test, and maintain the system safely.

Architecture, conventions, boundaries, security rules, and invariants must be explicitly documented — see Section 14 (Agent-Native Governance).

### Reusable

Business rules specific to a consuming SaaS product must not leak into Proteus.

Proteus provides capabilities. Products provide domain logic.

### Working principles

These principles apply to every change to the foundation (architect decision,
2026-12-24). `AGENTS.md` turns them into operational rules.

- **Build for the current need.** A possible future use does not justify a
  feature, an abstraction, or a dependency. Build only what the current phase
  needs, and leave a clear path to extend it later.
- **Weigh cost against benefit.** Before choosing a solution, consider its
  functional benefit, development effort, maintenance, CPU / memory / storage
  use, extra dependencies, recurring costs, operational complexity, the effect
  on derived-product updates, the context, time, and credits an AI agent
  needs to work with it, and how easily a person can understand it. Prefer
  the solution with the lowest operating cost that adequately meets security,
  reliability, maintenance, and evolution.
- **Keep it simple (KISS / YAGNI).** Look at what already exists first: the
  framework, a library, current configuration. Avoid premature abstractions,
  unnecessary dependencies, early microservices, and complex extension
  mechanisms without a demonstrable benefit.

### Foundation scope: Core, Shared Capabilities, and Product Features

*One foundation. Any product.* Proteus provides capabilities shared by
independent SaaS applications. Its core stays small and understandable. Each
product keeps control of its domain, visual identity, commercial rules, data,
and release schedule.

The first consumer may reveal a need that is legitimate for the whole
foundation. Where a request came from does not, by itself, decide where it is
implemented. A product need does not automatically become a foundation
requirement.

Every responsibility has one of three destinations:

| Destination | Criterion | Examples |
|---|---|---|
| **Core** | Basic operation of a SaaS application on Proteus depends on this capability or on a guarantee it provides. | Identity, tenant context, authorization, configuration, persistence, essential audit. |
| **Shared Capability** | Demonstrably cross-cutting, useful to many products, and not every product needs it. | Files, a sign-in provider, notifications; later, if justified, queues, billing, generic access to AI models. |
| **Product Feature** | Depends on the vocabulary, professional judgment, experience, or commercial policy of one market. | Who may read a patient record, a shipment's routing rules, course content, the price of a plan. |

The foundation does not know its concrete consumers: no code, configuration,
or document in Proteus chooses behavior by a product's name.

A Shared Capability does **not** automatically need its own mechanism to be
installed, enabled, or disabled. Add one only when the benefit is
proportional to the cost — for example, when an unused capability would
otherwise require credentials, open connections, or consume noticeable
resources. A capability whose idle cost is negligible can simply stay
unused.

The classification applies to a responsibility, not necessarily to a whole
package: one existing package may mix categories. Identifying such a mix in an
audit does not authorize a refactoring.

**How to decide:**

1. Describe the concrete problem and the minimum capability needed, without
   product names.
2. Show how the same solution would serve a scenario in another industry. A
   second active consumer is not required when the cross-cutting nature is
   evident.
3. Check whether the framework, a library, or existing configuration already
   solves it. Justify any extra abstraction by its gain in maintenance,
   consistency, or control.
4. Identify dependencies, running costs, data handled, the effect on install
   and update, and the impact on products that will not use the capability.
5. Choose the simplest place that preserves product independence. If the
   justification is still insufficient, record the question and wait for the
   architect's decision (`AGENTS.md`, "Proteus Foundation Question").

**Boundary examples:**

| Topic | Shareable responsibility | Product responsibility |
|---|---|---|
| Sign-in | Session and identity in the Core; Google and Microsoft as shared providers. | Which providers to enable and how to present them. |
| Authorization | Checking tenant, membership, role, and permission. | Defining resources, actions, and the access policy for each object. |
| Files | Access control, storage, and retrieval of private content. | Categories, evidence, links to the product's records, and the reading experience. |
| Queues | Scheduling, isolation, controlled retries, and task state. | What to process and how to interpret the output. |
| Plans | Checking enabled features and metering usage, when the product contracts it. | Catalog, prices, allowances, and billing decisions. |
| AI | If justified: transport, credentials, timeouts, and usage metering. | Instructions, specialized tools, sources, context, validation, and domain decisions. |

A simple call to an AI provider is not enough to justify an AI platform in
Proteus. A shared integration enters only with a clear benefit and defined
limits.

**Signs that the boundary holds:**

- A new product works with the documented minimum configuration, without
  contracting external services.
- Disabling a provider needs none of its credentials, opens no connections,
  and does not affect flows that do not depend on it.
- The foundation imports no product module and chooses no rule by a
  consumer's name, brand, or identifier.
- A product can adopt a foundation fix without losing its customizations.
- A Shared Capability that one product needs imposes no cost on the others.

Section 4a (responsibilities and dependency direction), ADR-032 (update
process), and the agent instructions in `AGENTS.md` complement these
principles. Each decision keeps one primary source in the repository.

---

## 3. Core Stack

- TypeScript
- Next.js with App Router
- React
- Tailwind CSS
- shadcn/ui
- Node.js
- pnpm
- Turborepo
- PostgreSQL
- Prisma
- Better Auth

**Deferred** (architect decision FQ-4, 2026-12-24; no code or dependency in
the repository): Redis, BullMQ, FastAPI / Python, and Docker / Docker Compose.
None of them is mandatory. When asynchronous processing becomes a real need,
first evaluate a solution that uses the existing PostgreSQL database and
compare its cost and benefit with a dedicated queue. Do not add queues, AI
services, containers, or new dependencies ahead of that need (Sections 5, 12,
13, and 15 describe the earlier target and are subject to this decision).

---

## 4. v0.0.1 Topology (ADR-001)

Only the following workspaces exist in the first milestone:

    proteus-saas-foundation/
    ├── apps/
    │   └── web/
    ├── packages/
    │   ├── auth/
    │   ├── tenancy/
    │   ├── access/
    │   ├── database/
    │   ├── ui/
    │   └── config/
    ├── tooling/
    │   ├── eslint/
    │   ├── typescript/
    │   └── testing/
    ├── docs/
    │   └── adr/
    └── docker/

Since v0.0.1 the repository has also gained `packages/audit`, `packages/files`,
`packages/invites`, `packages/directory`, `packages/mail`, `tooling/installer`,
and the reserved `product/` workspace root, each introduced by its own ADR.

Rules:

- Apps may depend on packages. Packages never depend on apps.
- Package dependencies are explicit, directional, and verified by lint/CI. Deep imports into another package's internals are forbidden; use stable workspace package names.
- No package or app is created empty to anticipate a future milestone — a workspace is created only once it owns a real, demonstrable capability.

---

## 4a. Responsibilities and Dependency Direction

Each product's application combines the Core with the Shared Capabilities
it uses and its own Product Features (Section 2). Domain code consumes the
foundation's public contracts. The Core does not depend on any concrete
consumer, and its basic flows do not require external integrations to be
configured.

| Component | May know | Must stay independent of |
|---|---|---|
| Core | Common contracts, basic infrastructure, isolation guarantees | Concrete products, commercial text, mandatory external providers |
| Shared Capability | The Core, public contracts, its declared dependencies | Domain rules and undeclared modules |
| Product Features | Public contracts of the capabilities it uses, its own policies and data | Internal details of foundation packages |
| Application composition (`apps/web`) | The capability registry, configuration, and selected implementations | Business rules duplicated outside the domain |

The composition layer may know the product it assembles. That knowledge must
not cross the contracts into common packages. Use configuration for simple
variations and documented extension points for different behavior. Avoid a
plugin system until a real case justifies its cost.

Today's extension points are: `product/<product-name>/` (ADR-020),
`packages/database/prisma/schema/product/**` and `_product_` migrations
(ADR-018), `proteus.registry.mjs` (`productPermissions`, product theme
presets — ADR-024), and environment configuration in `@proteus/config`.
Several inherited files in `apps/web` are **mixed**: they belong to the
foundation and are expected to receive product edits (registry wiring in
`lib/permissions.ts` and `lib/theme-presets.ts`, `messages/*.json`, shell
navigation). Ownership of a mixed file is decided per responsibility, not per
file.

### Composition without editing foundation files (planned)

Architect decision FQ-5 (2026-12-24) approves separating foundation
definitions from product customizations. The proposed solution, **not
implemented yet**, uses the extension point that already exists:

- The real `proteus.registry.mjs` at the repository root becomes the single
  product-owned composition module. Next to `productPermissions` and
  `productThemePresets` it may export `productNavItems` and `productMessages`
  (per locale). Proteus ships a default registry that exports empty lists, and
  `proteus create` writes the same empty default into a new product.
- `lib/permissions.ts`, `lib/theme-presets.ts`, the shell navigation, and the
  message loader in `i18n/request.ts` import that module unconditionally and
  merge its exports with the foundation definitions. Products stop editing
  those files.
- Validation stays fail-closed and simple: duplicate permission keys are
  already rejected by `buildPermissionRegistry`; a product message namespace
  that collides with a foundation namespace fails; a navigation item must
  reference a message key that exists; en-US and pt-BR keep key parity.
- No plugin system, dynamic discovery, or new dependency.

Impacts when implemented: ADR-024 (registry runtime contract) and ADR-017
(template manifest: the real registry becomes part of the template) need an
amendment; tests that assert today's commented imports change; a product that
already edited these files moves its edits into its registry when it adopts
that release (ADR-032). Backlog: `docs/BACKLOG_FOUNDATION.md`, COMP-01..04.

### Evaluating a Shared Capability

Add an enable / disable mechanism only when its benefit is proportional to its
cost (Section 2). When a Shared Capability does have one, document
activation, disabled behavior, configuration, dependencies, data changes,
permissions, tasks, failures, and how to remove it.

| Dimension | Evidence wanted |
|---|---|
| Configuration | A minimum install needs no credentials for disabled providers. |
| Execution | When disabled: no connections, costs, active routes, or unnecessary processes. |
| Dependencies | Libraries installed or bundled even when unused are identified, with a justification of the residual cost. |
| Data | Effect of migrations and of disabling on existing data, with no implicit deletion. |
| Interface | Unavailable actions are not offered; authorization is also checked on the server. |
| Update | Compatibility, required changes, and impact on consumers that did not enable it. |

Distinguish *use*, *execution*, and *installation*. An option hidden
in the UI does not prove technical independence. A dependency already in a
package does not require immediate removal: record the impact and propose the
smallest sufficient intervention.

### Common guarantees

Every operation on a tenant's data must identify the authorized scope
(Sections 7 and 17). This also applies to asynchronous tasks, files, history,
search, and exports when they exist. The unavailability of an external
integration may affect only the flows that depend on it, and never relaxes
access controls.

Exceptional administrative operations should have their own authorization and
record. **Platform Admin and tenant data (ADR-033, implemented).** ADR-019
made the Platform Admin a global override. ADR-033 (ACCEPTED 2026-12-24)
removed it: the Platform Admin has no implicit access to a tenant's private
data. It resolves a tenant only through an ACTIVE membership and is
authorized only by the roles it holds there, like any account. Support
happens through a normal invitation, role assignment, and later removal of
the member by the tenant's administrator (ADR-035), recorded in the tenant
audit log.

---

## 5. Deferred Capabilities (Not Part of v0.0.1)

The following are part of the long-term vision for Proteus but are **deliberately not scaffolded yet**. Each becomes a `packages/*` or `apps/*` workspace only when a concrete capability justifies it — never in advance:

- `packages/billing`, `packages/entitlements`, `packages/credits` — billing domain model (Section 11)
- ~~`packages/storage` — object storage abstraction~~ — **superseded** by the now-real `packages/files` capability (ADR-014, Section 9b): Proteus exposes a generic *file* capability; physical storage is an implementation detail behind `StorageProvider`.
- `packages/jobs` — background jobs. Redis/BullMQ was the earlier target; per FQ-4 (Section 3) a PostgreSQL-based option is evaluated first when the need is real
- `packages/notifications`
- `packages/webhooks`
- `packages/api`
- `apps/worker` — background job runner
- `apps/ai` — specialized AI service; FastAPI was the earlier target and is deferred (Sections 3 and 13)

There is also no root-level `agents/` directory. Agent-facing instructions live as **scoped `AGENTS.md` files inside the relevant package**, created at the same time as that package (Section 14) — not centralized in a separate top-level folder.

---

## 6. Authentication — Better Auth Boundary (ADR-004)

Better Auth owns: user identity, authentication, sessions, OAuth (Google, Microsoft), Email OTP, TOTP two-factor, and — once that work begins — organization lifecycle, memberships, and invitations. It does **not** own Tenant, permissions, policies, or entitlements. See `docs/AUTHENTICATION_METHODS.md` for the full, product-facing inventory of implemented vs. backlog authentication methods (Auth Foundation v1 is complete as of that document).

`packages/auth` is the exclusive boundary for Better Auth:

- It owns Better Auth configuration, the Prisma adapter, route handlers, and server/client calls.
- It exposes neutral Proteus contracts instead of raw Better Auth types whenever the caller doesn't need a provider-specific concept: `AuthenticatedActor`, `AuthSession`, `OrganizationIdentity`, `MembershipIdentity`, plus login/logout/session/organization/membership/invitation operations.
- Only `packages/auth`, and the authorized integration inside `packages/database`, may import Better Auth directly. Route handlers adapt requests to the facade; application code never queries Better Auth tables to make authorization decisions.
- Swapping the provider in the future does not need to be plug-and-play, but the blast radius must stay concentrated in this boundary.

**Rule: Better Auth authenticates. Proteus authorizes.**

Session/cookie data never carries definitive authority over permissions or entitlements — that decision belongs to `packages/access` (Section 8). Membership is revalidated whenever a `TenantContext` is resolved (Section 7), not assumed from the session.

The `packages/auth` route-handler adapter is also the one place a Proteus-owned request-compatibility layer may run **before** Better Auth sees a request. Today that is a single **opt-in, disabled-by-default** mode (`PROTEUS_PROXY_COMPAT`) that collapses an exact byte-identical duplicate of the browser `Origin` header produced by an affected reverse proxy, so Better Auth's own (unchanged) trusted-origin check can run normally. It makes no trust decision and never touches Better Auth config or internals — see [ADR-009](docs/adr/ADR-009-reverse-proxy-origin-compat.md) and `docs/PROXY_COMPATIBILITY.md`.

Before an installation has a Platform Admin, `packages/auth` also blocks a new `User` beyond the first bootstrap one from being created at all — `databaseHooks.user.create.before` wired to `@proteus/database/installation-readiness`'s `assertUserProvisioningAllowed()` (Platform Admin Bootstrap Gate v1, ADR-027, §17 invariant 54). Every other flow (sign-in, verification, 2FA, sign-out) is unaffected, since none of them create a `User` row.

---

## 7. Tenancy (ADR-002, ADR-003, ADR-011)

ADR-011 (Tenancy Foundation v1) refines the ADR-002 / ADR-003 sequencing. What is built and how it behaves is below; ADR-011 is authoritative for the detail.

### Tenant vs. Organization

`Tenant` and `Organization` are distinct entities, conceptually and in persistence (invariant: **`Tenant` ≠ `Organization`**, distinct ids, never treated as equivalent even where values coincide):

- **`Tenant`** (Proteus-owned) is **mandatory infrastructure** — the data-isolation boundary present in every deployment.
- **`TenantMembership`** (Proteus-owned) is the canonical `User` ↔ `Tenant` association. It is **complete on its own**: a product may run indefinitely on `Tenant` + `TenantMembership` with no `Organization` at all — Proteus must support individual-user / micro-SaaS products.
- **`Organization`** is a **separate, OPTIONAL** capability — **PLANNED, not started, not required**. Proteus does not ship it in v1 and does not assume every `Tenant` acquires one. If a consuming product needs it, its relationship to `Tenant` and any Better Auth Organization-plugin integration are defined by a **future dedicated ADR** at that time. ADR-011 deliberately does **not** pre-commit to an `Organization` ↔ `Tenant` 1:1 binding, and supersedes the ADR-002 assumption that such a binding arrives in the initial tenancy sequence.

`Tenant` is minimal: `id` (UUIDv7, native `uuid`), globally-unique `slug`, `name`, `status` (`PENDING | ACTIVE | SUSPENDED | ARCHIVED`), timestamps — **no** billing / plan / Stripe, branding, locale, role, permission, organization, or consuming-product fields. `TenantMembership` is association only — **no** role / permission / entitlement / access decision (that is ADR-005, not this phase). `User` has no fixed `tenantId`. Tenant-owned resources reference `Tenant.id` only.

### TenantContext and Fail-Closed Enforcement

`TenantContext` is an opaque/nominal branded type. Only the `@proteus/tenancy` resolver constructs one — never the client/browser, never feature code, never a cast (the brand does not survive a spread). Resolution, in order; any missing / ambiguous / errored step ⇒ **deny**, no partial context, no fallback:

1. an **authenticated actor** exists — else `NOT_AUTHENTICATED`;
2. a **candidate tenant** is selected — from an explicit selector or the `proteus_active_tenant` cookie (candidate only, revalidated every request); malformed ⇒ `INVALID_TENANT_SELECTOR`; with no candidate: exactly one `ACTIVE` membership auto-resolves, zero ⇒ `NO_TENANT_MEMBERSHIP`, two or more ⇒ `TENANT_SELECTION_REQUIRED` (never guesses);
3. the **tenant exists** — else `TENANT_NOT_FOUND`;
4. the tenant is **`ACTIVE`** — else `TENANT_INACTIVE`;
5. the actor has an **`ACTIVE` `TenantMembership`** for it — else `NOT_A_TENANT_MEMBER`;
6. only then is an **immutable `TenantContext`** minted.

Any thrown error ⇒ `RESOLUTION_ERROR` + a safe audit event. Deny reasons are a closed, stable set. A client-supplied tenant id is always fully revalidated (steps 3–5) before it can influence a context.

Tenant-owned operations go through repositories/factories built from a `TenantContext`; the factory captures the validated `tenantId` and **no method accepts a scope override**. Cross-tenant / administrative operations use `SystemDataAccess` (Section 9) — not available to ordinary feature packages.

**Database isolation is layered** (ADR-011 §8): PRIMARY = the `TenantContext`-bound repository layer; SECONDARY = a Prisma client-extension + `AsyncLocalStorage` backstop that fails loud on a tenant-owned operation with no ambient scope; STRUCTURAL = an automated schema invariant (every model is GLOBAL or a well-formed tenant-owned model); FUTURE = PostgreSQL RLS (below).

v1 ships **no consuming-product tenant-owned domain model** — the first ones come from consuming products (e.g. a pilot product), each with its own mandatory negative cross-tenant tests. The isolation guarantees are validated in v1 with test-only fixtures.

### RLS

PostgreSQL Row-Level Security is **PLANNED**, not an active or configurable control. The schema is **RLS-ready** (every tenant-owned model has the `tenant_id`-shaped column a policy needs), but RLS is **not enabled** until a dedicated future ADR (*"PostgreSQL RLS and Tenant Transaction Context"*) defines a least-privilege application role, `ENABLE`/`FORCE` policies, and a transaction-scoped tenant context (`SET LOCAL`) — enabling it prematurely risks pooling / context-leakage issues that are not yet resolved. When it lands it sits **beneath** the repository layer as an extra tier; the repository layer remains. See ADR-011 §"PostgreSQL Row-Level Security".

---

## 8. Authorization — Proteus Access V1 (ADR-005, ADR-012)

ADR-012 (Access / RBAC Foundation v1) refines the ADR-005 sequencing. What is built and how it behaves is below; ADR-012 is authoritative for the detail.

`packages/access` is a boundary of its own — application authorization is never coupled directly to Better Auth internals, and `TenantMembership` alone is never an authorization decision (ADR-011).

**Tenant-scoped RBAC, fail-closed, server-only.** The order is **Auth → `TenantContext` (Tenancy) → Access decision → tenant-bound data access**. Access consumes an already-resolved `AuthenticatedActor` + opaque `TenantContext`; it never calls Auth, never re-resolves Tenancy. `authorize({ actor, tenant, permission, resource?, context? })` returns `{ allowed, reason, matchedRoleKeys? }` — **default deny**. The only two ALLOW paths:

1. an assigned role has `grantsAllInTenant` (the built-in **OWNER**) → `OWNER_ROLE`;
2. the requested permission is in the **union** of the actor's role permissions in this tenant → `ROLE_PERMISSION`.

Everything else, and every unexpected error, denies. Environment never changes an ALLOW outcome. `requirePermission(...)` is the enforcement helper — returns on ALLOW, throws `AccessDeniedError` on DENY.

- **Role** (tenant-owned, UUIDv7): `key` immutable, `name` mutable, a named bundle of permissions. Proteus ships **exactly one** built-in role — `owner`, created per tenant at provisioning, `isSystem` + `grantsAllInTenant`, undeletable. No generic `admin`/`member` — products define their own roles. The last OWNER assignment cannot be removed.
- **Permission**: a canonical namespaced dotted string (`proteus.access.role.write`, `pilotapp.mission.close`). Code registry (`PROTEUS_ACCESS_PERMISSIONS` + each product's list, composed via `buildPermissionRegistry`) is the source of truth; **`PermissionDefinition`** (GLOBAL, id = the dotted string — a deliberate documented exception to ADR-007's UUIDv7 rule for a global catalog) is the synchronized persisted mirror, reconciled by the **explicit idempotent** `SystemDataAccess.syncPermissionRegistry(...)` deploy step (insert / reactivate / **deactivate-never-delete**), **not** run on app boot.
- **RoleAssignment** (tenant-owned, UUIDv7): a separate table linking a tenant's `Role` to a `user.id` — **not** a field on `TenantMembership`. Multiple roles per user → permissions union. No direct `user → permission` grants in v1.
- **`proteus.access.*` management permissions**: `proteus.access.role.write`, `proteus.access.assignment.write`. OWNER holds them via `grantsAllInTenant`.

Permission, Policy, and Entitlement remain distinct (ADR-005). **V1 is RBAC only** — type-level (permission-string) decisions. Instance/ownership/attribute conditions, a policy DSL, explicit deny rules, and entitlements are **deferred** to a future ABAC/policy ADR; the conceptual future rule is that a contextual policy may *restrict* an RBAC ALLOW but never *manufacture* one. No speculative policy machinery is built in v1.

**Database boundary:** Access persistence is exposed only through the internal `@proteus/database/access` subpath, lint-allowlisted to `@proteus/access` — so application code cannot write a `RoleAssignment`/`RolePermission` directly and bypass the permission checks. Every tenant-owned Access operation goes through the single `TenantContext`-bound `createAccessRepository(scope)` (no `tenantId` override; forged scope rejected); a cross-tenant role link is impossible at the DB composite-FK level. `SystemDataAccess` (allowlisted to `@proteus/tenancy` + `@proteus/access`) is the sole system/bootstrap path.

**Provisioning:** application composition + one atomic `SystemDataAccess.provisionTenantWithOwnerAccess(...)` transaction (Tenant → owner membership → OWNER role → owner assignment). Tenancy does not depend on Access.

**Logging:** every DENY and every admin mutation is logged (one structured line); **ALLOW decisions are not**. A durable Audit/Event Log database is a future foundation.

**RLS:** every tenant-owned Access model is RLS-ready (ADR-011); RLS is **not enabled**.

UI hiding is never a substitute for server-side enforcement. There is no client permission summary in v1. A reason code returned to the client never exposes sensitive detail; full detail goes to the structured log.

---

## 9. Data Access Strategy — Prisma (ADR-006)

`packages/database` is the exclusive owner of the Prisma schema, generated client, connection, migrations, and transaction primitives. **The raw Prisma client is not exported through the common public entrypoint.**

- The Better Auth adapter and other authorized infrastructure use explicit internal entrypoints.
- Tenant-owned domains use small repositories per aggregate/boundary. A factory takes a `TenantContext` and returns operations already bound to that tenant; methods take IDs/data for the operation, never a replaceable `tenantId`.
- Tenant-scoped transactions are opened by `packages/database`, which hands the callback repositories scoped to the same tenant and the same transaction client.
- Raw queries live in internal, named, parameterized modules — never inline in application/feature code — and are covered by a tenant-scope leakage test.
- There is no `GenericRepository<T>` and no one-repository-per-table pattern. A repository exists only where it encapsulates real ownership, constraints, transaction behavior, or access policy.
- The Prisma schema is a **folder** (`packages/database/prisma/schema/` — `datasource.prisma` + `foundation/**` + empty `product/**` + `migrations/`; ADR-018), composed into one project via `package.json` `prisma.schema`. One generated client, one `_prisma_migrations` history.
- A **consuming product's** tenant-owned models live under `prisma/schema/product/**` and its repositories are built on the allowlisted `@proteus/database/product` seam (`withProductTenantDb(tenantContext, ({ prisma, tenantId }) => …)`, plus `newId` — the canonical ADR-007 UUIDv7 generator) — never the base client or `@proteus/database` internals. Product work never edits `prisma/schema/foundation/**`; product entity primary keys are `id String @id @db.Uuid` with no `@default` (ADR-007); the product's `tenant_id → tenant(id)` foreign key is hand-authored in its `<timestamp>_product_<name>` migration (ADR-018 §5A).

### SystemDataAccess and SystemOperationContext

Cross-tenant/system access is exposed **only** through `SystemDataAccess`, in a separate entrypoint, not importable from the standard entrypoint. Every call requires a `SystemOperationContext` carrying actor/service identity, a reason, and a correlation ID. Importers of `SystemDataAccess` are allowlisted, and every mutation made through it emits an audit record.

`SystemDataAccess` is never a shortcut to work around a typing error, and never used to accelerate an ordinary feature that should go through the tenant-scoped path.

---

## 9a. Auditability — Audit / Event Log V1 (ADR-013)

A **durable** accountability record — distinct from the operational structured stdout logs Auth/Tenancy/Access already emit. It answers *who did what, to which resource, in which tenant, when, with what outcome* (+ optional correlation), and survives application-log rotation.

- **Two models.** `AuditEvent` is **tenant-owned** (non-null `tenant_id uuid` FK, tenant-leading indexes, `@@unique([tenantId, id])`) — satisfies the ADR-011 invariant unchanged and is RLS-ready. `SystemAuditEvent` is **GLOBAL** for genuinely tenant-less control-plane history (tenant provisioning, permission-registry sync, OWNER bootstrap); its `target_tenant_id` is plain traceability text, not a FK. No synthetic "system tenant".
- **Actor / resource are value snapshots, not FKs.** `actorType` (`USER`/`SERVICE`), `actorId?`, `actorLabel?` (display snapshot, never re-resolved), `resourceType?`/`resourceId?` (text)/`resourceLabel?`. History survives `User` and target deletion. The actor is taken from `TenantContext` / `SystemOperationContext` — the event input has **no actor/tenant field** (anti-spoofing).
- **Event names** are code-defined validated dotted strings (`<namespace>.<domain...>.<action>`, `proteus.*` reserved) — **no catalog**.
- **Metadata** is bounded `jsonb` with a strict write-time **sanitizer** that THROWS (never redacts): ≤ 4 KB serialized, ≤ 2 nested object levels, ≤ 1 KB strings, no arrays/Dates/blobs/whole-entity dumps, prohibited keys (passwords / tokens / secrets / credentials / cookies / session / API keys / OAuth / TOTP) rejected by **word-boundary** matching (`passenger_count` is fine). The only nesting is the optional `changes: { field: { from, to } }` convention (scalars only).
- **Outcome** is `SUCCESS | FAILURE | DENIED`. A `SUCCESS` state-mutation row exists only if the mutation committed.
- **Transactions.** `withAuditTransaction(tenantContext, cb)` puts the business mutation and the `AuditEvent` insert in **one transaction** — both commit or both roll back; an audit-insert failure rolls the business mutation back. `recordAuditEvent(input, ctx)` is the standalone path and **requires** an explicit `durability: "required" | "best_effort"` (no hidden default; `required` never downgraded; a metadata violation always throws).
- **Append-only by API contract** — the Audit APIs expose append + read only; `@proteus/database/audit` has no `update`/`delete`. **Not tamper-proof / not DB-immutable in v1** — DB-level `REVOKE`/trigger hardening is future work under the planned RLS ADR.
- **Read API.** `queryAuditEvents(filter, tenantContext, page)` — `tenantId` from the context, newest-first, cursor pagination, fixed filter set, DTO results. Default-deny and **CALLER-enforced** via `proteus.audit.read` (`@proteus/audit` has no runtime dependency on `@proteus/access`). `proteus.audit.export` does **not** exist in v1.
- **Boundary.** `packages/audit` (`@proteus/audit` safe barrel, `@proteus/audit/server`). Persistence is `@proteus/database/audit`, lint-allowlisted to `@proteus/audit` only — a **different file** from `packages/database/src/audit.ts` (the stdout sink, unchanged). `SystemDataAccess` writes its `SystemAuditEvent` rows in-transaction via a `packages/database`-internal helper. Dependency direction: `audit → { database (runtime), auth (type), tenancy (type) }`; `database`/`auth`/`tenancy`/`access` never import `audit`.
- **Not v1:** an event bus / outbox / queue / event sourcing / CQRS / SIEM / analytics / distributed tracing / legal archive / cryptographic integrity; a persisted event catalog; generic before/after snapshots; IP / user-agent capture; audit export / PDF; retention / anonymization policy; DB-level append-only enforcement. A **Domain Events / Outbox foundation is a separate future capability.** RLS remains PLANNED, not enabled. Organizations are not involved.

---

## 9b. Files / Storage — Files Foundation V1 (ADR-014)

A generic, tenant-safe file capability (`packages/files` — supersedes the deferred `packages/storage` concept). Consuming products store and retrieve binary files without their domain code touching filesystem paths, S3 APIs, VPS directories, or public URLs. The **DB record and the binary object are distinct concerns**: the row is metadata + a server-generated key; the bytes live in a pluggable provider, **never in PostgreSQL**.

- **`StoredFile`** is **tenant-owned** (non-null `tenant_id uuid` FK, tenant-leading indexes, `@@unique([tenantId, id])`, `@@unique([storageProvider, storageKey])`) — RLS-ready under ADR-011, RLS **not enabled**. Fields: `storageProvider`, `storageKey`, `originalName`/`displayName?` (sanitised metadata only), `mediaType` (server-**detected**), `sizeBytes BigInt`, `checksumSha256` (lowercase hex, one streaming pass — a **content hash only**, no legal-integrity claim), `status` (`PENDING | READY`), `origin` (`UPLOAD | GENERATED`), `createdByUserId?` (Better Auth id, **not a FK**). No `deletedAt`, no soft-delete. A consuming product owns the link from its own entity to `StoredFile.id` — there is **no generic polymorphic Attachment**.
- **`StorageProvider`** is a narrow, S3-compatible-shaped contract (`put`/`getStream`/`head`/`delete`, optional `createSignedDownloadUrl?`) — streams, no bucket enumeration, no vendor SDK type, no credential. v1 ships **one** real provider: **local filesystem**. `s3` / `r2` / `minio` are **PLANNED, not implemented** (`PROTEUS_STORAGE_PROVIDER=s3` fails loudly; no SDK dependency; no signed/presigned URL). Moving a `StoredFile` to another backend later needs **no change to any consuming-product entity**.
- **Keys are server-generated ONLY** (`tenants/<tenantId>/<yyyy>/<mm>/<fileId>`, both UUIDs) — never derived from a filename / MIME / caller input, never accepted from a request, never exposed in a DTO or to a client.
- **Lifecycle:** insert `PENDING` → stream to the provider (counting bytes, hashing SHA-256, sniffing only the head, one pass, no full-file buffering) → `markReady`. `PENDING` is never served. **Compensation** (best-effort object + row delete on any upload failure) + a plain callable **`reconcile(scope, { pendingOlderThanMs })`** (no worker, no cron, no `@proteus/jobs`) — DB and object storage are not ACID.
- **Upload** is two-step (`beginUpload` → `finishUpload`) so a future S3 direct-upload reuses the lifecycle; **no presigned or resumable upload in v1**. A trusted server-side **`UploadPolicy`** (`allowedMediaTypes`, `maxBytes`, `allowZeroByte? = false`) from application code — the browser `Content-Type` and extension are advisory; the **detected** type must satisfy the allowlist. Proteus hard ceiling **100 MiB** (`PROTEUS_STORAGE_MAX_BYTES`, configurable up); the streamed byte counter is authoritative. Zero-byte files rejected by default.
- **Download** is **app-streamed and private** (`getReadableFile` → `{ stream, mediaType, sizeBytes, downloadName }`, `READY` only, missing object → `FileObjectMissingError`). **No public / permanent / signed / presigned URLs.**
- **`@proteus/files` imports neither `@proteus/access` nor `@proteus/audit`.** No `proteus.files.*` permission — the consuming product's own domain permission gates a Files call. Durable audit is the product's **domain** event, composed by the application (avoid double-auditing). Persistence is `@proteus/database/files`, lint-allowlisted to `@proteus/files` only. Dependency direction: `files → { config (runtime, dynamically imported — server-only), database (runtime), tenancy (type) }`; `database`/`config`/`access`/`audit`/`tenancy` never import `files`.
- **Local-provider security:** absolute `PROTEUS_STORAGE_LOCAL_ROOT` outside any web root (operator responsibility); `resolve(root, key)` must stay inside root; temp-then-`fsync`-then-`rename()` atomic write; symlinks refused for read/head; idempotent, non-recursive delete; `0o750`/`0o640`. **No deployment-specific path in Proteus source.**
- **Classification and providers (architect decision FQ-2, 2026-12-24):** Files is a **Shared Capability** (Section 2). Local storage remains the starting point, with simple configuration and safe defaults; a product that does not use files must not need credentials for any external service. Future providers are added only for a concrete need: Amazon S3 and S3-compatible storage behind `StorageProvider`; Google Drive and Microsoft OneDrive are **separate integrations** with their own authorization model, not S3 providers. No complex module system is built just to disable a capability whose idle cost is negligible. The minimal configuration work is `docs/BACKLOG_FOUNDATION.md`, ENG-08.
- **Not v1:** a DMS / Dropbox / media library / CDN / backup infra / antivirus / OCR / image processing / thumbnails / quota engine / public asset hosting / generic attachments; S3 / R2 / MinIO; signed / presigned URLs; resumable / chunked upload; deduplication (no checksum index); a background reconciliation worker. **Tenant deletion is not object-safe** — the FK cascade deletes `StoredFile` metadata but not physical objects; a future Tenant Lifecycle ADR must orchestrate that. RLS remains PLANNED. Organizations are not involved.

---

## 9c. Tenant Invitations — Invites Foundation V1 (ADR-015)

A Proteus-owned way for an authorized tenant member to invite another person by email into the same `Tenant`, optionally with **one** initial non-OWNER role (`packages/invites`). **ADR-015 refines ADR-004:** a Proteus `Tenant` invitation is *not* a Better Auth Organization-plugin invitation — it creates Proteus-owned `TenantMembership` + `RoleAssignment` state, which Better Auth does not own. `Tenant` ≠ `Organization` and "Better Auth authenticates, Proteus authorizes" are unchanged; Organizations are not involved.

- **`TenantInvite`** is **tenant-owned** (non-null `tenant_id uuid` FK `ON DELETE CASCADE`, tenant-leading indexes, `@@unique([tenantId, id])`, tenant-inclusive composite relation to `role` `ON DELETE RESTRICT`) — RLS-ready under ADR-011, RLS **not enabled**. Fields: `email` (`trim → NFC → lowercase`, authoritative) / `emailOriginal` (display only), `tokenHash` (nullable), `status` (`PENDING | ACCEPTED | DECLINED | REVOKED`), `roleId?` + `roleKeySnapshot?`, `expiresAt`, `invitedByUserId` / `acceptedByUserId?` / `revokedByUserId?` (Better Auth ids, **not FKs**), timestamps. **No persisted `EXPIRED`** — an invite is usable iff `status == PENDING && expiresAt > now && tenant ACTIVE` (derived; no scheduler, no `@proteus/jobs`).
- **Token:** `crypto.randomBytes(32)` → base64url (256 bits), returned **once in memory** from `createInvite` / `resendInvite`, **never** stored / logged / audited. Only `sha256(rawToken)` hex is persisted, `@@unique` while non-null, and **cleared to NULL on every terminal state**. No JWT.
- **Acceptance is fail-closed + atomic.** Gate: authenticated `AuthenticatedActor` + `emailVerified === true` + normalized email equal to `invite.email` (URL possession is never enough) + `tenant.status === "ACTIVE"` + (if `roleId`) a still-valid non-OWNER role re-checked **inside** the transaction — an invalid role aborts the whole acceptance. One `@proteus/database/invites` transaction on the un-extended client: single-use guard → `TenantMembership` create / reactivate (`REVOKED → ACTIVE`) / no-op → `RoleAssignment` (idempotent) → mark `ACCEPTED` + clear `tokenHash` → tenant-owned `proteus.invite.accepted` `AuditEvent` (via a `packages/database`-internal helper — **no `database → @proteus/audit` edge**, ADR-013 §17 precedent). All or nothing.
- **OWNER protection:** a role with `key == "owner"` / `isSystem` / `grantsAllInTenant` (or missing / cross-tenant) is rejected at **creation AND acceptance** (`INVITE_ROLE_NOT_ASSIGNABLE`).
- **Lifecycle:** at most one live PENDING invite per `(tenantId, email)` (application transaction + a hand-written partial unique index `WHERE status = 'PENDING'`); `resendInvite` = revoke-and-replace with a **new** token (the old token dies); `declineInvite` = `PENDING → DECLINED` + `tokenHash` NULL; a per-`(tenant, email)` cooldown (`PROTEUS_INVITE_RESEND_COOLDOWN_SECONDS`, default 60) is the only abuse control — no rate-limit platform. TTL `PROTEUS_INVITE_TTL_HOURS` (default 72), server-only `getInviteEnv()`, fail-loud.
- **Pre-membership control-plane exception:** `resolveInviteByTokenHash(tokenHash)` — exact match on the unique index, at most one row, a minimal candidate projection (JOIN `tenant` + `role`), no filter, no collection, never returns `tokenHash`. Documented for the future RLS ADR.
- **Permissions & composition:** `@proteus/invites` owns `proteus.invite.write` / `proteus.invite.read` (`PROTEUS_INVITE_PERMISSIONS`) — **not** added to `@proteus/access`'s list. The application composes them into the registry, calls `requirePermission(...)` before the admin operations, resolves the actor via `@proteus/auth/server`, builds `/invite/<rawToken>` (path segment; recommend `Referrer-Policy: no-referrer`), and renders + sends the email via `@proteus/mail` (or its own branded copy from the pure `buildInviteEmailContent` helper — en-US + pt-BR). `@proteus/invites` imports **neither `@proteus/access` nor `@proteus/audit` nor `@proteus/mail`**. DB and SMTP are **not atomic** — on send failure the invite stays PENDING and valid; `resendInvite` is the compensation. Dependency direction: `invites → { database (runtime), config (runtime, dynamically imported — server-only), auth (type), tenancy (type) }`; nothing imports `invites`. Acyclic (ADR-001).
- **A deliberately-revoked member can re-enter** only via a fresh authorized invite accepted with a verified matching email, audited with `membershipReactivated: true` — never silently. A hard ban beyond `REVOKED` is backlog.
- **Not v1 / backlog:** bulk / CSV invites, email-domain allowlists, approval workflows, per-tenant templates, Organizations, guest / time-limited memberships, owner / co-owner transfer, seat billing, invitation analytics, async / queued delivery or retries, SCIM / directory sync / SSO provisioning, a general rate-limit platform, a reference acceptance UI or `apps/web` route, multi-role invites (a `TenantInviteRole` join table). Tenant Lifecycle / retention interaction is a future ADR. RLS remains PLANNED.
- **Platform Admin Bootstrap Gate (ADR-027):** `createInvite` calls `assertUserProvisioningAllowed()` (`@proteus/database/installation-readiness`) first, before any tenant-scoped work — a not-ready installation (no Platform Admin assigned yet) issues no invite token. See §17 invariant 54. The acceptance side is the `/invite/[token]` web flow (ADR-028, §17 invariant 55).

---

## 9d. UI — Foundation UI Ownership and Product Form Composition V1 (ADR-025)

The single, canonical owner of Proteus's shadcn-generated UI primitives and a generic Foundation form-composition layer (`packages/ui` — `@proteus/ui`, activated from a dormant reserved package that existed, unused, since the original v0.0.1 topology).

- **Ownership.** All 11 shadcn primitives (`Button`, `Input`, `Label`, `Select*`, `Popover*`, `DropdownMenu*`, `Sheet*`, `Table*`, `Tooltip*`, `Badge`, `Separator`) moved from `apps/web/components/ui/**` to `packages/ui/src/components/ui/**`, styling/behavior unchanged. `apps/web/components/ui/` no longer exists; there is exactly one owner.
- **Dependency direction.** `@proteus/ui` has **zero** runtime dependency on any other `@proteus/*` package, `apps/web`, or `product/**`, and no Next.js dependency (no routing/navigation/server actions/`next/font`/`next/image`) — React + Tailwind (via `className`) + shadcn's raw material (`radix-ui`, `class-variance-authority`, `lucide-react`, `cn`) only. `apps/web` and every `product/<product-name>/` package (ADR-020) depend on `@proteus/ui` directly, as peers of each other — never through one another. `apps/web` still composes `product/<product-name>/`; a product package never depends on `"web"`.
- **Form-composition layer.** Five components, explicit React composition, no framework: `FormContainer` (a Foundation-defined `width` scale — `narrow`/`standard`/`wide`, mapped to the three max-widths already in organic use — plus responsive padding, replacing three independently hand-typed widths), `FormSection` (heading + optional description + grouped content), `FormGrid` (responsive one/two-column layout), `FormFieldGroup` (label + optional description + control slot + optional error, with real `id`/`aria-describedby`/`aria-invalid`/`role="alert"` wiring — deliberately NOT named `FormField`, which shadcn's own not-yet-generated `form.tsx` reserves for its react-hook-form-bound component), and `FormActions` (a responsive action-row footer). None encode domain grouping, field ordering, field meaning, workflow, or validation rules — those stay product-owned.
- **react-hook-form / zod / shadcn `form.tsx` / a date picker are explicitly deferred**, not part of v1 — no concrete form in this repository needs them yet; adopting any of them is a separate, explicitly justified decision (`docs/design/PROTEUS_DESIGN_SYSTEM.md` §19's "never add a library without an explicit decision" rule). The five components above make no assumption that would need to change if that decision is made later.
- **No new package.** `packages/ui` already existed, reserved and unused, since the original topology (§4) — this decision activates it rather than creating a new one.
- **Boundary.** `packages/ui` (`@proteus/ui`, one safe barrel — no `/server` split; individual files keep their own `"use client"` directive where the underlying primitive needs one). No lint-boundary addition was needed — the package simply declares no `@proteus/*` runtime dependency.
- **Not v1:** a wired `components.json`/shadcn-CLI target inside `packages/ui` (adding a new primitive is a documented manual generate-then-relocate step, `packages/ui/AGENTS.md`); a declarative/schema-driven form-builder; any product-specific component or layout.

---

## 9e. Test Database Safety / Isolation V1 (ADR-026)

A database-writing Foundation or Product test must never run unless Proteus can prove its target database is `NODE_ENV === "test"`-scoped, comes from an explicit, dedicated `TEST_DATABASE_URL`, is distinct from the runtime `DATABASE_URL`, and was explicitly provisioned/stamped as a Proteus test database. There is no fallback from `TEST_DATABASE_URL` to `DATABASE_URL`, ever.

- **Central enforcement.** `packages/database/src/client.ts`'s `getBasePrismaClient()` — the one function every repository, `SystemDataAccess`, and both `test-support.ts`/`product-test-support.ts` already call — redirects to a verified `TEST_DATABASE_URL` under `NODE_ENV === "test"`. The synchronous half (NODE_ENV, presence, parsed-identity distinctness) fails closed before any client is even constructed; the async half (the marker proof) is enforced via a Prisma Client Extension's top-level `$allOperations` hook (covers model methods, raw queries, and interactive transactions alike), memoized so the DB round-trip happens once per process. No caller needs to remember to invoke anything.
- **Database identity — three layers, never string equality alone:** parsed configuration identity (host/port/database), CONNECTED PostgreSQL identity (`inet_server_addr()`/`inet_server_port()`/`current_database()`, loopback-normalized so `localhost` and `127.0.0.1` compare equal even when `localhost` resolves to the IPv6 loopback address — a real gap found and fixed during implementation), and the Proteus test-database marker (`_proteus_test_database`, outside the Prisma schema/migration history, stamped ONLY by `pnpm proteus test-db:init`, never self-created by the safety guard).
- **Provisioning.** `pnpm proteus test-db:init` requires an explicit `TEST_DATABASE_URL`, refuses a runtime/test overlap before doing anything, creates the database (owned by the role `TEST_DATABASE_URL` already names — never a new role) when installer PostgreSQL privileges permit, otherwise instructs a manual `createdb` + re-run (never a standalone manual stamping procedure), applies the one shared Foundation + Product migration history (ADR-018), then stamps the marker only after every safety check re-passes.
- **Doctor.** `TEST_DATABASE_URL` absent → WARN (optional infrastructure, does not degrade an otherwise healthy install); configured but overlapping → hard FAIL; configured with a missing/invalid marker → FAIL; isolated and marked → PASS. Doctor stays read-only — it never stamps.
- **Fold-in.** The duplicated NODE_ENV-only `assertTestOnlyEnv` checks from ADR-021 (`packages/database/src/product-test-support.ts`) and ADR-022 (`packages/audit/src/product-test-support.ts`) are both replaced by the shared, strictly stronger `requireTestDatabaseUrl()`. No PlatformAdmin-specific (or any other model-specific) safety logic was added — database isolation is the general fix; the `PlatformAdmin` singleton-row overwrite risk that motivated this ADR is closed by isolation, not by a special case.
- **Not v1:** any DB-writing test running without `NODE_ENV=test` (every DB-writing package's `test` script now sets it); a self-stamping guard; a manual/documented SQL stamping procedure.

---

## 10. Identity and Migration Strategy (ADR-007)

### IDs

Entities owned by Proteus domain packages use **UUIDv7**: application-generated, stored in a native PostgreSQL `uuid` column, represented as a string in TypeScript contracts. A single, centralized, standards-compliant generator is used for all Proteus-owned entities — no local or divergent ID generators.

Tables controlled by Better Auth keep whatever ID format its adapter officially supports. References to those IDs are explicitly typed and stored in a compatible type, and are **never** converted into Tenant IDs.

No public or internal ID — Proteus-owned or Better-Auth-owned — is ever treated as authorizing by itself: knowing an ID never grants access.

Tenant-owned entities carry a real `tenantId` foreign key. Tenant-scoped business uniqueness is expressed as `UNIQUE(tenantId, ...)`; relationships between tenant-owned resources use constraints — including composite/auxiliary ones where needed — that prevent cross-tenant association.

### Migrations

Prisma migrations are versioned in the repository. **Once merged/published, a migration is append-only** — corrections ship as a new migration, never as an edit to already-shared/applied history. Production changes follow **expand → migrate/backfill → contract**; deploys never depend on retroactively editing an already-applied migration. Potentially blocking operations require a deploy-safe plan before they reach a consumable release, and indexes reflect real query patterns.

Migrations live in the schema folder at `packages/database/prisma/schema/migrations/` (where Prisma 6.19.3 resolves them for a folder schema). Foundation and every consuming product share **one** append-only history. A **product-authored** migration is named `<timestamp>_product_<name>` (ADR-018) — an ordinary migration in the one timeline, distinguished only by the `_product_` infix, which `proteus create` uses to exclude a derived product's own migrations from the next generated product. A product tenant-owned table's `tenant_id → tenant(id) ON DELETE CASCADE` foreign key is hand-authored into its `_product_` migration (the product's Prisma model declares no `Tenant` relation, so `prisma migrate diff` does not emit the FK — ADR-018 §5A); a targeted check (`productMigrationTenantFkFindings`) enforces its presence.

---

## 11. Billing (Deferred — Not in v0.0.1)

Billing is part of Proteus's long-term domain ownership, but `packages/billing`, `packages/entitlements`, and `packages/credits` are **deferred capabilities** (Section 5) — not part of the v0.0.1 topology and not scaffolded yet.

When built, the intended model is:

- Proteus owns the billing domain model, including Plan, Subscription, Price, Entitlement, Usage, CreditAccount, CreditTransaction, and BillingEvent.
- Payment providers are adapters. The initial provider is Stripe; possible future providers include Mercado Pago and Paddle.
- Proteus retains authoritative internal knowledge of plans, entitlements, subscriptions, usage, and credits even if an external payment provider changes.
- Entitlement (commercial availability/limit, Section 8) is never conflated with Permission (role-granted capability).

---

## 12. Infrastructure Independence (Target Architecture)

These are baseline principles for infrastructure capabilities. Storage, Jobs, and Notifications are **deferred capabilities** (Section 5) — the principles below apply once each is actually built, not before.

### Database

PostgreSQL must run with a standard PostgreSQL installation or container. No proprietary hosted database service is required.

### Cache and Jobs

Deferred (FQ-4, Section 3). Redis/BullMQ was the earlier target. When asynchronous work is actually needed, evaluate first a solution that uses the existing PostgreSQL database, and adopt a dedicated queue only if its benefit justifies the extra service.

### Storage

Local filesystem is the starting point. S3-compatible providers are added when a concrete need exists; Google Drive and Microsoft OneDrive would be separate integrations (Section 9b). No specific cloud vendor is mandatory.

### Email

SMTP is the baseline transport. Additional providers may be implemented as adapters.

### AI

AI providers must be abstracted. Possible providers include OpenAI, Anthropic, Google Gemini, OpenAI-compatible APIs, and local models. Product code should not directly depend on a specific AI provider.

---

## 13. AI Service (Deferred — Not in v0.0.1)

`apps/ai` is a deferred capability (Section 5), and FastAPI is not mandatory (FQ-4, Section 3). The earlier target, to be re-evaluated against cost and benefit when there is a real need: specialized AI workloads run in a separate FastAPI service, with possible responsibilities including LLM orchestration, RAG, embeddings, OCR, document parsing, structured extraction, reranking, vector operations, and AI pipelines. The FastAPI service is not the primary SaaS backend.

---

## 14. Agent-Native Governance (ADR-008)

- `AGENTS.md` at the repository root is short and operational: principles, architecture map, routing to ADRs, boundaries, definition of done, and permitted/forbidden commands. It is not a copy of this document.
- When a high-risk package (`packages/database`, `packages/auth`, `packages/tenancy`, `packages/access`, and similarly sensitive future ones) is created, it receives its own scoped `AGENTS.md` **at creation time** — such instructions are not created empty in advance of the package existing.
- `docs/adr/` is the normative decision record. This document is a consolidated view for maps/flows, not a competing source of truth — when they disagree, the ADR wins and this document is corrected.
- `CLAUDE.md`, when present, is only a short bridge into `AGENTS.md` and the ADRs — never a second normative copy.
- High-risk rules aim for four reinforcing layers: a written rule, a type/system boundary, a test, and a CI gate.
- Definition of done (minimum): format/lint/typecheck/build pass; relevant unit/integration tests pass; negative tenant/access isolation tests pass; migrations verified; documentation/ADR updated when a contract changes; no unnecessary external dependency introduced; working tree reviewed for unintended changes.
- **Gap between ADR-008 and CI (recorded 2026-12-24, not fixed).** ADR-008 "Validation" lists an aggregator job that fails when a required gate is skipped, a check of ADR links and of non-duplication in `CLAUDE.md`, and branch protection that requires the gate set. Today `.github/workflows/ci.yml` has one job running install, build, lint, typecheck, a test-database setup, and every package's tests; the package-boundary, migration, and tenant-schema rules are enforced through lint rules and package tests, not as separate gates. The aggregator job and the link / `CLAUDE.md` checks do not exist, and branch protection has not been verified. This is recorded as audit finding R24; implementing the missing checks is a separate decision (`docs/BACKLOG_FOUNDATION.md`, ENG-06).
- **Language.** Repository content — code, comments, ADRs, and documentation — is written in American English (architect decision FQ-6). ADR-008 was translated on 2026-12-24 without changing its decision.

---

## 14a. Install / Bootstrap — Install Foundation V1 (ADR-016)

`@proteus/installer` (`tooling/installer`, CLI bin `proteus`) is **operator/dev tooling** that prepares one Proteus-derived **application** instance. It orchestrates already-sanctioned public/server APIs and is **never a runtime dependency of `apps/web`** or any feature package.

- **Commands:** `proteus install` (interactive unless `--non-interactive`; `--advanced` unhides technical prompts), `proteus doctor` (read-only PASS/WARN/FAIL, `--json`), `proteus permissions:sync`, `proteus workspace:create` (alias `tenant:bootstrap`), plus `proteus create` (ADR-017) and `proteus prepare`. Both modes feed **one** normalized `InstallConfig` (`assembleConfig`); secrets come from **env / prompts**, never argv.
- **Operator Installation Experience V1 (ADR-016 §31, §31a–c):** the interactive installer asks semantic questions about the operator's app + infrastructure (five sections: application / database / storage / email / first workspace), seeded from `proteus.source.json` + `package.json` (`deriveDefaults`), then shows a secret-free **Review screen** (no `Prisma` / `Turbo` / env-file paths / `DATABASE_URL` / SSL jargon) and takes **one** `Proceed?` consent — after which execution runs with no per-step prompts. It **never** asks the operator to compose a `postgresql://…` URL. Mode A uses a deterministic, operator-created `<slug>_installer` bootstrap login (`CREATEDB CREATEROLE NOSUPERUSER`); Proteus never runs `sudo` / `psql` / `pg_hba` edits. Database reachability, authentication, and (Mode A) `CREATEDB`/`CREATEROLE` are checked **before** any mutation; a Mode-A generated app-role password is persisted to its 0600 env file immediately so a partial-install re-run resumes. `docs/INSTALL.md` is the installation guide; ADRs are not.
- **`bin` is a build-free bootstrap (ADR-016 §35).** `bin.proteus` → committed dependency-free `tooling/installer/bin/proteus.mjs` (never `dist/cli.js`, which is git-ignored + excluded by `create`), so `pnpm install` in a freshly created tree always links the command. `create` / `--version` / `--help` / `prepare` are answered build-free; any other command compiles the installer's `@proteus` closure (`{config,mail,database,auth,tenancy,access,audit,invites}` + installer) **once** via the workspace build graph (`turbo run build --filter=@proteus/installer...`; no hard-coded order), then dispatches. That compile is codegen only — `@proteus/database`'s build runs `prisma generate` (schema → client types) **before** `tsc`; the installer's fail-closed instance `prisma generate` step is unchanged.
- **Installer vs deployment — hard boundary.** The installer handles: env + application secrets; DB connectivity validation (or opt-in, non-destructive app role/database creation); `prisma migrate deploy`; `prisma generate`; permission-registry sync; local storage config; **structural** mail validation; an optional, audited first Tenant/OWNER bootstrap; provenance; health checks. It handles **none** of: DNS, Cloudflare, CyberPanel, OpenLiteSpeed / any reverse proxy, systemd, TLS, firewall, Linux package install, the PostgreSQL **server**, Node install, Docker, OS hardening, backups, CI/CD. Deployment recipes are documentation (`docs/deployment/`), per environment.
- **Phase order:** `preflight → collect/validate config → plan → database → env write → migrate deploy → generate → permission sync → storage → mail validation → optional first Tenant/OWNER → provenance → doctor`. Bad config fails **before** any mutation.
- **Database — Mode B (default):** use an *existing* database — a full `DATABASE_URL`, or friendly interactive split fields (`Host [localhost]` / `Port [5432]` / name / user / password (echo off) / `SSL [auto]`) the installer assembles into a URL internally (the operator never composes one; `SSL auto` → `prefer` local / `require` remote; split-field password from the prompt or `PROTEUS_DB_PASSWORD`/`PGPASSWORD`, never a flag). The installer validates connectivity + privilege posture and classifies the schema (empty / recognized-Proteus / foreign). A **foreign, non-empty** database → **ABORT** (no override in v1). Generic PostgreSQL — no hosting-panel assumption. **Mode A (opt-in `--create-database`):** with a separate, memory-only admin connection, create the app role (`LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`) if absent and the app-owned database if absent, `REVOKE … FROM PUBLIC` + `GRANT CONNECT`. **NEVER** `DROP` / `ALTER`-password / recreate / `TRUNCATE`. `pg` is an installer-scoped optional dependency; `CREATE ROLE`/`CREATE DATABASE` never enter `@proteus/database` (ADR-006). No `psql`/`createdb` subprocess; every subprocess is `execFile` with an argv array.
- **Env files — canonical split KEPT** (`packages/database/.env` for Prisma, `apps/web/.env` for the app). Refuse an existing file unless `--update`; with `--update`, **merge missing keys only** (existing keys preserved; a differing value is a WARN, left as-is); atomic write, `0o600`, `.bak.<ts>` first; secret values never printed. `BETTER_AUTH_SECRET` is generated only if absent (`randomBytes(48).base64url`) and **never rotated**. `BETTER_AUTH_URL` is the one canonical origin (no `APP_PUBLIC_URL` in v1).
- **Migrations:** `prisma migrate status` → `up-to-date` skip / `pending` deploy (gated) / `drift-or-failed` **STOP** (raw redacted output; never `resolve`/`--force`/`db push`/`migrate dev`/`migrate reset`). A `deploy` failure STOPS — **no destructive rollback**; re-run to resume. `prisma generate` runs after migrations and is **fail-closed** — a failure STOPS the install unless the operator explicitly passed `--skip-generate`; `doctor` never generates.
- **Migrations & Prisma generate:** `prisma migrate deploy` (never `dev`), drift → STOP; `prisma generate` is **fail-closed** — a failure STOPS the install (`FAILED at step "generate"`, redacted, no rollback, re-run to resume) unless the operator passed `--skip-generate`.
- **Storage & the root/runtime-user issue:** `local` provider, absolute root outside the repo/web roots, optional gated `mkdir` (`0o750`). When the installer runs as `root` it **WARNs** that the application's runtime user must be able to write the storage root — it does **not** `chown` and has no Linux-user management; `doctor` downgrades an otherwise-PASS storage check to WARN when run as root. `--app-user` (precise writability check) is PLANNED / backlog.
- **Permission registry:** the installer ALWAYS composes `PROTEUS_ACCESS_PERMISSIONS` + `PROTEUS_AUDIT_PERMISSIONS` + `PROTEUS_INVITE_PERMISSIONS`, plus an optional project entrypoint (`proteus.registry.mjs` / `--registry`) exporting `productPermissions`, and syncs via `syncPermissionRegistry` (ADR-012 §13 — a deploy step, **never** on app boot). No product strings in installer source. `--dry-run` performs a **real read-only** catalog diff.
- **First Tenant / OWNER — optional, default OFF.** Canonical command `proteus workspace:create` (`tenant:bootstrap` alias). The installer **NEVER** creates a Better Auth user, **NEVER** issues an OWNER invite, **NEVER** weakens Invites OWNER safety. The operator's account signs up + verifies email through normal Auth; then `proteus workspace:create --owner-email …` resolves the existing `emailVerified` user and decides one of four idempotent cases (ADR-016 §26) via the real `findTenantBootstrapState(slug)` lookup — wired into both `install`'s optional bootstrap step and the standalone command, not test-only: absent → `provisionTenantWithOwnerAccess`; this user already has **valid OWNER access** (an ACTIVE `TenantMembership` AND an OWNER `RoleAssignment`, not a Role row alone) → clean no-op (zero mutation, zero extra audit event); ownerless → confirm, then `bootstrapTenantOwnerAccess` atomically restores a COMPLETE OWNER state (creating only whatever is missing); valid OWNER belongs to a different user → explicit conflict, zero mutation, never an automatic owner change. A repeated, documented retry never falls through to a raw database uniqueness error. **Installer ≠ customer onboarding** — the installer prepares one deployed instance; customer users/Tenants come from normal SaaS operation.
- **Idempotency** from real system state (not the provenance file); **no install-state journal**; no destructive "start over". **`--dry-run`** writes nothing anywhere. Central `redact()` over all output (incl. child-process errors); the final summary is allowlist-based (URL, DB name/host/role, storage, migration status, sync counts, tenant outcome — no secrets). **Runtime provenance:** `.proteus/instance.json` — advisory, secret-free, gitignored, `schemaVersion 2`. It keeps three concerns separate (ADR-016 §28, ADR-017 §11): **installer identity** (`installerVersion` = `proteus --version`; `installerBuild` = the Proteus release the installer *package* was cut at — `proteus-v0.1.0` / `3951a53`, renamed from the misleading `PROTEUS_RELEASE`/`PROTEUS_COMMIT`); a **`source` block** copied from the product's `proteus.source.json` (authoritative — ADR-017) via `resolveSourceProvenance()`, or, only in a raw Proteus source tree, live read-only Git, else `origin: "unknown"` (installer build constants are **never** substituted; a malformed `proteus.source.json` → `"unknown"` + WARN, never invented); and the **runtime fields** (installed-at, app URL, DB host:port, storage root, migration state, …).
- **Boundary:** `@proteus/database/installer` (allowlisted to `tooling/installer`) — narrow `SystemDataAccess` wrappers + read-only probes only, no admin DDL. **No Prisma schema change, no new migration, no install-state table.** Dependency direction: `@proteus/installer → { config, access, audit, invites (safe barrels), @proteus/database/installer (lazy), pg (optional, dynamic) }`; nothing imports `@proteus/installer`.
- **Not v1:** VPS provisioning, DNS/TLS/reverse-proxy/systemd/Docker automation, DB backup/restore, CI/CD, production hardening, an upgrade manager, customer onboarding, Organizations, Jobs/Queue, S3, a `mail:test` send, a destructive `reset`.

---

## 14b. Project Initialization — Project Init Foundation V1 (ADR-017)

`proteus create <destination>` — the lifecycle step **before** `install`. It turns a Proteus source tree into a **clean, independent product source tree**, ready for `pnpm install` and then `pnpm proteus install`. Same `proteus` CLI (`tooling/installer`); never a runtime dependency of `apps/web`. It touches the **filesystem and read-only `git` only** — no database, no network, no `pnpm install`, no installer run, **no Git writes**.

- **Lifecycle:** `Proteus source → proteus create → clean product source → (operator) pnpm install → proteus install → configured instance`. Creation and installation are separate steps.
- **Two entrypoints, one shared core.** `tooling/installer/create.mjs` (zero-dependency bootstrap — runs on a pristine checkout, `node:*` only, no install/build), `tooling/installer/src/create.ts` (the `proteus create` subcommand), and `pnpm create-project` all delegate to `tooling/installer/create-core.mjs`. No duplicated safety logic; those `.mjs` files import only `node:*` + each other.
- **Copy strategy — fail-closed allowlist.** Gates: excluded path segment / exact basename / reserved doc prefix → template-manifest allowlist (unknown ⇒ not copied) → symlink (never followed; Git-less abort, tracked-in-index abort) → tracked-at-HEAD (untracked ⇒ not copied) → deny/warn basenames (a deny hit that got here = exclusion-gate hole → abort; `.env.example` rescued). With Git, the bytes written are the **committed blob** (`git cat-file blob`), never the working tree — uncommitted edits are never silently included. Atomic: temp sibling dir → `rename`; any failure cleans up and leaves the destination untouched.
- **Template manifest:** code-owned `tooling/installer/template-manifest.mjs` is the source of truth; `proteus.template.json` at the repo root is a byte-identical committed mirror (test-enforced) and is itself inherited. `roots` = `apps/ packages/ tooling/ docs/ product/`; `files` = the workspace root config + `README.md`/`ROADMAP.md`/`THIRD_PARTY_NOTICES.md`/`LICENSE`/`NOTICE`/`ARCHITECTURE.md`/`AGENTS.md`/`CLAUDE.md`.
- **Copied:** the four roots (recursively, minus exclusions), the root files, every nested `AGENTS.md`/`CLAUDE.md`/`.gitignore`/`.env.example`, **all** `docs/**` (every ADR + guides + design), plus two generated files in the destination: `proteus.source.json` and a re-identified root `package.json`. **Never copied:** `.git/`, `.env*` (≠ `.env.example`), `node_modules/`, build output, `.turbo/`/`coverage/`, `.proteus/`, `.dev-outbox/`, storage roots, **`.claude/`** + **`skills-lock.json`**, editor state, keys/logs, symlinks, and `docs/internal/**` + `docs/commercial/**` (reserved for future maintainer/commercial docs).
- **Destination safety:** absolute, no `..`, not a system/broad/shallow path, not the home dir, no symlink components, parent exists; not the source / inside it / containing it; **non-empty → ABORT** (no merge/overwrite/clean/`--force`); missing → create after confirm; empty → after confirm.
- **Git:** `.git/` never copied; **no `git init`/commit/remote**, **no `--git-init`** in v1 — the derived project has no repository until the operator makes one. Read-only Git only (`rev-parse`, `describe`, `status`, `ls-files`, `cat-file`).
- **Root / ownership:** as root, WARN (injected `getuid` seam) that ownership must be verified for the app runtime user; **never `chown`**, never change effective user. `--app-user` PLANNED (shared with §14a).
- **Provenance:** `proteus.source.json` in the destination — from **live read-only Git**: full HEAD SHA always; the release tag **only** when `git describe --tags --exact-match` succeeds, else `null`; a descriptive ref; clean flag; manifest version; project identity. It is the **authoritative source-level** provenance record, committed with the product, distinct from the runtime `.proteus/instance.json` (§14a — which reads this file and copies its fields into a `source` block) and from `tooling/installer/src/version.ts` (installer identity: `INSTALLER_VERSION` = `proteus --version`; `INSTALLER_BUILD_RELEASE` / `INSTALLER_BUILD_COMMIT` = `proteus-v0.1.0` / `3951a53`, the installer package build — values preserved, renamed for clarity; `create` never reads them). A commit past the last release records `proteusRelease: null` — never relabelled as the tag.
- **Identity:** only the root `package.json` — `name` → slug (`--slug` / slugified `--name` / destination basename), `description` → `"<name> — built on the Proteus SaaS Foundation"` when `--name` given. All `@proteus/*` package names unchanged.
- **Not v1 / PLANNED:** GitHub / repo provisioning, licensing / entitlement / payment (a separate concern — `create` starts from an existing local source), `git init`, `pnpm install`, running the installer, `--git-init`, `--app-user`, a non-Git release-artifact pipeline + baked `proteus.build.json`, and any upstream-sync / `proteus upgrade` / `proteus diff`.

---

## 15. Deployment

**Status: target, not implemented.** There are no Dockerfiles or Compose
files yet. Today a Proteus application is deployed manually: `proteus install`
configures it, and `docs/deployment/README.md` describes running it under a
process manager behind a reverse proxy.

Docker / Docker Compose is **deferred and not mandatory** (FQ-4, Section 3). The earlier target below is kept for reference; it is reconsidered only when a concrete need justifies containers. A separate, cheaper question is building the application outside the server that runs it (`docs/BACKLOG_FOUNDATION.md`, ENG-07), which needs no containers.

Earlier target: the full Proteus environment runnable through Docker Compose on a conventional VPS.

Target development experience:

    docker compose up
            ↓
        Browser
            ↓
        Proteus
            ↓
         Login
            ↓
    Create account
            ↓
    Create workspace
            ↓
       Dashboard

---

## 16. Initial Milestone — Proteus v0.0.1

The first milestone is scoped exactly to the ADR-001 topology (Section 4), plus the following behavior:

- Monorepo: pnpm workspaces + Turborepo, TypeScript.
- `apps/web`: Next.js, Tailwind CSS, shadcn/ui.
- `packages/auth`: Better Auth behind the facade described in Section 6.
- `packages/tenancy` + `packages/database`: fail-closed `TenantContext` resolution (Section 7). Per ADR-011 this is `Tenant` + `TenantMembership` only; `Organization` and any `Organization`/`Tenant` relationship are a separate, optional, later capability.
- `packages/access`: Proteus Access V1 — tenant-scoped RBAC, default-deny `authorize`/`requirePermission`, one built-in OWNER role, code+catalog permission registry (Section 8).
- `packages/database`: Prisma schema, tenant-scoped repositories, `SystemDataAccess` boundary (Section 9), UUIDv7 for Proteus-owned entities (Section 10).
- Docker / Docker Compose for local self-hosted execution. (Deferred and no longer a milestone requirement — FQ-4, Section 3.)
- User registration, login/logout, tenant context resolution, and a protected dashboard. (Organization creation is no longer part of this milestone — ADR-011 makes `Organization` a separate optional capability.)

Everything listed in Section 5 (Deferred Capabilities) is explicitly out of scope for v0.0.1 and is introduced incrementally, each behind its own ADR/capability when it becomes real.

**Progress against this milestone:** the monorepo, `apps/web`, and `packages/database` (Prisma schema and migrations) exist and are in active use. `packages/auth`'s Better Auth facade is complete (Auth Foundation v1 — Section 6), and the application foundation additionally includes a complete Internationalization Foundation v1 and an implemented Design System (Theme Presets, color mode, application shell) not itemized above because Section 4's v0.0.1 topology predates that work. **Tenancy Foundation v1 (ADR-011) is implemented in `packages/database` + `packages/tenancy`:** the minimal `Tenant` / `TenantMembership` schema and its migration, the fail-closed `TenantContext` resolver with the `proteus_active_tenant` candidate cookie, single-membership auto-resolve, the layered database isolation (repository pattern, client-extension + `AsyncLocalStorage` backstop, structural schema invariant), `GLOBAL_MODELS`, the minimal `SystemDataAccess`, the single UUIDv7 generator, and a structured audit sink. It ships **no** consuming-product tenant-owned domain model, **no** `Organization`, **no** billing, and RLS is **PLANNED** (RLS-ready, not enabled). **Audit / Event Log Foundation v1 (ADR-013) is implemented in `packages/database` + `packages/audit`:** the tenant-owned `AuditEvent` and GLOBAL `SystemAuditEvent` schema and its migration; `@proteus/audit`'s `recordAuditEvent` (explicit `durability`), `withAuditTransaction` (atomic business-mutation + audit), `recordAuditEventTx`, `queryAuditEvents` (cursor-paginated, tenant-scoped, caller-gated by `proteus.audit.read`), and `recordSystemAuditEvent` / `querySystemAuditEvents`; the strict metadata sanitizer; the `@proteus/database/audit` allowlisted persistence boundary; and durable `SystemAuditEvent` writes inside `SystemDataAccess` provisioning / registry-sync / owner-bootstrap. It is append-only **by API contract only** (not tamper-proof / not DB-immutable), and ships **no** event bus / outbox / catalog / before-after snapshots / IP-UA capture / export / retention policy. **Access / RBAC Foundation v1 (ADR-012) is implemented in `packages/database` + `packages/access`:** the `Role` / `RolePermission` / `RoleAssignment` (tenant-owned) + `PermissionDefinition` (GLOBAL) schema and its migration, the fail-closed default-deny `authorize` / `requirePermission` engine, the one built-in OWNER role with an explicit `grantsAllInTenant` (default ADMIN and MEMBER roles were added later by ADR-029), the code+catalog permission registry with an explicit `syncPermissionRegistry` deploy step, the `@proteus/database/access` allowlisted persistence boundary, atomic `provisionTenantWithOwnerAccess`, and DENY/mutation-only structured logging. It ships **no** Organizations, **no** ABAC/policy engine, **no** direct user→permission grants, **no** client permission summary, and **no** entitlements. **Files / Storage Foundation v1 (ADR-014) is implemented in `packages/database` + `packages/files`:** the tenant-owned `StoredFile` schema and its migration; the S3-compatible-shaped `StorageProvider` contract + a **local filesystem** provider; server-generated storage keys; a two-step streamed upload (`beginUpload` → `finishUpload`) with a trusted server-side `UploadPolicy`, bounded content sniffing, a one-pass SHA-256, a 100 MiB configurable ceiling, and zero-byte rejection; `PENDING → READY` with compensation and a callable `reconcile`; `putGenerated` for server-generated files; app-streamed private download; hard delete; the `@proteus/database/files` allowlisted persistence boundary. It ships **no** S3 / R2 / MinIO provider, **no** public / signed / presigned URLs, **no** CDN / backup / malware scanning / image processing / OCR / resumable upload / deduplication / quotas / file-manager / generic attachments, and imports neither `@proteus/access` nor `@proteus/audit`. **Invites / Tenant Invitations Foundation v1 (ADR-015, refining ADR-004) is implemented in `packages/database` + `packages/invites`:** the tenant-owned `TenantInvite` schema and its migration (incl. a hand-written partial unique index for "one live PENDING invite per (tenant, email)"); `@proteus/invites/server`'s `createInviteService` (`createInvite` / `listInvites` / `getInvite` / `revokeInvite` / `resendInvite` / `resolveInvite` / `acceptInvite` / `declineInvite`); 256-bit random tokens stored only as a SHA-256 hash that is cleared on every terminal state; derived expiry (no persisted `EXPIRED`, no scheduler); a mandatory verified-email identity gate; OWNER-role protection at creation and acceptance; a fail-closed role re-check at acceptance; one atomic transaction that creates/reactivates the `TenantMembership`, applies the initial `RoleAssignment`, marks the invite `ACCEPTED`, and writes a tenant-owned `proteus.invite.accepted` audit event; revoke / resend (token rotation) / decline; a per-(tenant, email) resend cooldown; the allowlisted `@proteus/database/invites` boundary and the minimal pre-membership `resolveInviteByTokenHash` control-plane lookup; generic localized (en-US / pt-BR) invite email content. It imports **neither `@proteus/access` nor `@proteus/audit` nor `@proteus/mail`** — the application composes `requirePermission("proteus.invite.write" | ".read")`, resolves the actor, builds the acceptance URL, and sends the email. It ships **no** bulk / CSV invites, domain allowlists, approval workflows, Organizations, guest / time-limited memberships, owner transfer, seat billing, invitation analytics, async / queued delivery, SCIM / directory sync / SSO provisioning, or general rate limiting (the `/invite/[token]` acceptance page was added later by ADR-028). **Install / Bootstrap Foundation v1 (ADR-016) is implemented in `tooling/installer` + `packages/database`:** the `@proteus/installer` operator CLI (`proteus install` / `doctor` / `permissions:sync` / `tenant:bootstrap`; later ADRs added `workspace:create`, `tenant-roles:ensure`, `platform-admin:set`, and `test-db:init`) with one normalized `InstallConfig` for interactive and non-interactive modes; read-only preflight; Mode B (use an existing database — a full `DATABASE_URL` or friendly interactive split fields host/port/name/user/password/ssl the installer assembles internally; classify the schema, abort on a foreign non-empty DB) and opt-in non-destructive Mode A (`pg`-based `CREATE ROLE` / `CREATE DATABASE` for a least-privilege app role, never `DROP`/`ALTER`/recreate/`TRUNCATE`); canonical-split env writing (merge-missing-only, atomic, `0o600`, backup, secrets never printed); `prisma migrate deploy` (never `dev`) with drift → STOP; **fail-closed `prisma generate`** (a failure STOPS the install unless `--skip-generate`); permission-registry sync composing the three Proteus-core descriptor lists plus an optional `proteus.registry.mjs` project entrypoint, through `syncPermissionRegistry` (never on app boot); local storage config with an optional gated `mkdir` and a root/runtime-user ownership WARN (no `chown`); structural mail validation (no connection, no send); an optional, audited first Tenant/OWNER bootstrap for an existing `emailVerified` user, idempotent via the real `findTenantBootstrapState` lookup across four cases — provision / clean no-op / confirmed ownerless-recovery (`provisionTenantWithOwnerAccess` / `bootstrapTenantOwnerAccess`, no Better Auth backdoor, no OWNER invite) / explicit different-owner conflict; a secret-free `.proteus/instance.json` provenance file; a read-only `doctor` (PASS/WARN/FAIL, `--json`); `--dry-run` (writes nothing; real read-only permission diff); the new allowlisted `@proteus/database/installer` boundary (narrow `SystemDataAccess` wrappers + read-only probes, no admin DDL). It ships **no** VPS/DNS/TLS/reverse-proxy/systemd/Docker automation, **no** DB backup/restore, **no** CI/CD, **no** upgrade manager, **no** customer onboarding, **no** `mail:test` send, and **no** destructive `reset`; it makes **no** Prisma schema change and adds **no** migration. **Project Initialization Foundation v1 (ADR-017) is implemented in `tooling/installer`:** `proteus create <destination>` — the lifecycle step before `install` — turns a Proteus source tree into a clean, independent product source tree; a zero-dependency bootstrap (`tooling/installer/create.mjs`, runnable on a pristine checkout), the `proteus create` subcommand, and `pnpm create-project` share one core (`create-core.mjs`); a fail-closed allowlist copy driven by a code-owned template manifest mirrored byte-for-byte in the committed `proteus.template.json`; when the source is a Git repo, only files tracked at HEAD are copied and their **committed** bytes are written (never the working tree); `.git/`, all `.env*` except `.env.example`, `node_modules/`, build output, `.proteus/`, `.claude/`, `skills-lock.json`, keys/logs, symlinks, and reserved `docs/internal/**` + `docs/commercial/**` are never copied, while all `AGENTS.md`/`CLAUDE.md`/`ARCHITECTURE.md`/`docs/**` (every ADR) are inherited; an atomic temp-dir → rename with cleanup on any failure; destination protections (absolute/safe/non-containing, **non-empty → abort**, no merge/overwrite/`--force`); **no Git writes and no `--git-init`** (the derived project has no repository until the operator makes one); a root-ownership WARN with **no `chown`**; and a secret-free `proteus.source.json` written from live read-only Git (full HEAD SHA always, release tag only when HEAD is exactly that tag — a post-release commit records `proteusRelease: null`, never relabelled), distinct from the installer package release identity in `version.ts` and from the runtime `.proteus/instance.json`. It ships **no** GitHub/repo provisioning, licensing/entitlement/payment, `git init`, `pnpm install`, installer run, `--app-user`, non-Git release-artifact pipeline, or upstream-sync / `proteus upgrade` — those are a separate concern or PLANNED. **Product Persistence Foundation v1 (ADR-018) is implemented in `packages/database` + `tooling/installer`:** the transitional v1 contract for where a consuming product's tenant-owned models/migrations/repositories live — one datasource, one Prisma project, one foundation-owned client, one shared append-only migration history. `packages/database` now uses a Prisma **schema folder** (`prisma/schema/` = `datasource.prisma` + `foundation/**` + empty `product/**` + `migrations/`; the eight historical migrations + `migration_lock.toml` relocated byte-identical). Product `.prisma` model sources go under `prisma/schema/product/**`; a product tenant-owned model references tenancy structurally (`tenantId String @db.Uuid @map("tenant_id")` + tenant index + tenant-inclusive `@@unique`) with **no** Prisma `Tenant` relation, so product work never edits `prisma/schema/foundation/**` (§5A). Product entity primary keys follow ADR-007 (explicit `@id @db.Uuid`, no `@default`, minted by `newId`). Product migrations are `<timestamp>_product_<name>` in the shared history and hand-author the `tenant_id → tenant(id) ON DELETE CASCADE` FK. Product repositories build on the allowlisted `@proteus/database/product` seam — `withProductTenantDb(...)` + `newId`. `proteus create` from a derived product is fail-closed against inheriting `prisma/schema/product/**` + `_product_` migrations (`tooling/installer/template-manifest.mjs` `productPersistence` + `create-core.mjs` + `create.test.mjs`) while keeping the canonical empty scaffolding. Delivered with an origin-aware structural invariant (Foundation models keep the relation rule; product models don't), a `_product_`-migration tenant-FK check, and an end-to-end clean-room release gate (`packages/database/test/product-clean-room.test.mjs`). It is an explicitly transitional bridge (ADR-018 §9); the single shared migration history couples foundation/product migration ordering and is an unsolved input to §18.2. `Organization`, PostgreSQL RLS, a Domain Events / Outbox foundation, an S3 storage provider, Tenant Lifecycle (object cleanup + invite/audit retention on tenant delete), a Rate Limit foundation, Jobs, deployment automation, and Docker/Docker Compose have **not** started (a manual deployment recipe exists in `docs/deployment/README.md`). **ADR-019 through ADR-031 are also implemented:** Platform Admin and user access scope (ADR-019), the product-owned code root (ADR-020), product test support (ADR-021, ADR-022), the tenant member directory (ADR-023), the permission registry runtime contract (ADR-024), `@proteus/ui` ownership (ADR-025), test database safety (ADR-026), the bootstrap gate (ADR-027), the invite acceptance page and mail branding (ADR-028), default tenant roles (ADR-029), and the Members and Roles management pages (ADR-030, ADR-031). Continuous integration runs build, lint, typecheck, and every package's tests (`.github/workflows/ci.yml`). See `docs/PRODUCT_CAPABILITIES.md` for the full, customer-facing capability inventory this progress supports.

---

## 17. Architectural Invariants

1. Proteus must remain independent of any consuming product.
2. Core functionality must remain self-hostable.
3. Third-party SaaS providers must be optional adapters.
4. Product-specific domain logic must not enter Proteus packages.
5. No package or app is created empty to anticipate a future milestone (ADR-001).
6. No package imports code from `apps/*`; packages never depend on apps (ADR-001).
7. `Organization.id` and `Tenant.id` are never the same value by design, and never treated as equivalent even when they coincide (ADR-002). `Tenant` is mandatory; `Organization` is a separate, optional, PLANNED capability and is never assumed to exist (ADR-011).
8. No tenant-owned resource references `Organization` as its owner; no `User` has a fixed `tenantId` (ADR-002). `TenantMembership` carries no role / permission / entitlement / access decision (ADR-011).
9. `TenantContext` is never constructed by the client/browser, feature code, or a cast, and any ambiguity or error in its resolution always results in deny with a stable reason code — no partial context (ADR-003, ADR-011).
10. `SystemDataAccess` is never used as a fallback to work around typing or to accelerate an ordinary feature (ADR-003, ADR-006).
11. Authentication and authorization must remain separate concerns: Better Auth authenticates, Proteus Access authorizes (ADR-004).
12. Apps and feature packages never import `PrismaClient` or the generated client directly (ADR-006).
13. Default authorization decision is deny; the only ALLOW paths are the OWNER role and a matched role permission; environment never changes an ALLOW outcome; an entitlement never grants a permission that doesn't otherwise exist (ADR-005, ADR-012).
14. Proteus-owned entities use a single centralized UUIDv7 generator; no ID is ever treated as authorizing by itself (ADR-007).
15. A migration that has been merged/published is never rewritten or silently removed — corrections are new migrations (ADR-007).
16. Billing state must not exist only inside a payment provider, once billing is built (deferred).
17. AI provider dependencies must be abstracted, once the AI service is built (deferred).
18. Secrets must never be committed to Git.
19. An ACCEPTED ADR prevails over this document, examples, README, and old comments (ADR-008).
20. Architecture and conventions must remain understandable by both humans and coding agents (ADR-008).
21. No tenant-scoped repository method accepts a caller-supplied `tenantId` or scope override; a tenant-owned model operation with no ambient `TenantScope` fails loud (ADR-011).
22. Every Prisma model is either in `GLOBAL_MODELS` or a well-formed tenant-owned model (non-null `tenant_id uuid` FK, index, tenant-inclusive uniqueness), enforced by an automated structural test (ADR-011).
23. Proteus ships no tenant-owned domain model itself; the first ones come from consuming products, each with its own mandatory negative cross-tenant tests (ADR-011).
24. PostgreSQL RLS is PLANNED, not active; activation is gated on a dedicated future ADR, and the `TenantContext`-bound repository layer remains beneath it (ADR-003, ADR-011).
25. `TenantMembership` is never an authorization decision; authorization is `@proteus/access` (`authorize` / `requirePermission`), never `session.user.role` or an `if (role === …)` check (ADR-004, ADR-011, ADR-012).
26. Access persistence is reachable only through `@proteus/database/access` (allowlisted to `@proteus/access`); application code cannot write a `RoleAssignment` / `RolePermission` directly. A cross-tenant `Role` link is impossible at the DB constraint level (ADR-012).
27. `PermissionDefinition` id is the canonical dotted string (GLOBAL catalog only — a documented ADR-007 exception); tenant-owned Access entities use UUIDv7. The permission catalog is reconciled by an explicit idempotent deploy step, never on app boot (ADR-012).
28. Access v1 is RBAC only — no Organizations, no ABAC/policy engine, no direct user→permission grants, no client permission summary; each is a separate future decision (ADR-012).
29. Durable audit is written only through `@proteus/audit` (or, for system events, a `packages/database`-internal helper) — application code cannot write `AuditEvent` / `SystemAuditEvent` directly; the audit actor comes from `TenantContext` / `SystemOperationContext`, never from event input; `actorId` / `resourceId` are not foreign keys and history survives deletion (ADR-013).
30. `AuditEvent` is tenant-owned (RLS-ready, ADR-011 invariant unchanged); `SystemAuditEvent` is GLOBAL; no synthetic system tenant. Audit metadata is sanitised at write time and the sanitizer throws (never redacts). Audit is append-only **by API contract**, not tamper-proof / not DB-immutable in v1 (ADR-013).
31. Audit read (`queryAuditEvents`) derives `tenantId` from the context and is default-deny, CALLER-enforced via `proteus.audit.read`; `proteus.audit.export` does not exist in v1; `withAuditTransaction` rolls the business mutation back if the audit insert fails (ADR-013).
32. A Domain Events / Outbox foundation is separate and not implemented; Audit v1 is not an event bus, queue, outbox, SIEM, analytics, or legal archive (ADR-013).
33. Binary file content is never stored in PostgreSQL; `StoredFile` is tenant-owned metadata + a **server-generated** storage key (never derived from a filename / MIME / caller input, never accepted from a request, never exposed to a client); the bytes live behind a pluggable `StorageProvider` (ADR-014).
34. `@proteus/files` imports neither `@proteus/access` nor `@proteus/audit`; there is no `proteus.files.*` permission and no `files → audit` edge — the consuming product's own domain permission and domain audit event compose around a Files call. `@proteus/database/files` is imported only by `@proteus/files` (ADR-014).
35. Files v1 ships a local filesystem provider only (no S3 / R2 / MinIO), no public / signed / presigned URLs, no deduplication (no checksum index), no malware scanning, no backup, and no automatic reconciliation; `checksumSha256` is a content hash only. RLS is PLANNED, not enabled; tenant deletion is not object-safe until a future Tenant Lifecycle ADR (ADR-014).
36. A Proteus `Tenant` invitation is Proteus-owned (`TenantInvite`, tenant-owned) and creates Proteus-owned `TenantMembership` + `RoleAssignment` state — it is **not** a Better Auth Organization-plugin invitation (ADR-015 refines ADR-004); `Tenant` ≠ `Organization` and "Better Auth authenticates, Proteus authorizes" are unchanged, Organizations are not involved (ADR-015).
37. The raw invite token is never stored / logged / audited — only `sha256(rawToken)`, `@@unique` while non-null and cleared to NULL on every terminal state; there is no persisted `EXPIRED` (expiry is derived) and no scheduler; a normal invite can never grant OWNER (`key == "owner"` / `isSystem` / `grantsAllInTenant` rejected at creation and acceptance) (ADR-015).
38. Invite acceptance requires an authenticated actor with a verified email equal to the invited email (URL possession is never sufficient) and is one atomic transaction — membership create/reactivate + initial role assignment + `ACCEPTED` + tenant-owned `proteus.invite.accepted` audit, all or nothing, with a fail-closed role re-check; `@proteus/invites` imports neither `@proteus/access` nor `@proteus/audit` nor `@proteus/mail`, `proteus.invite.*` is not in `@proteus/access`'s list, and `@proteus/database/invites` is imported only by `@proteus/invites` (ADR-015).
39. `@proteus/installer` is operator/dev tooling and never a runtime dependency of `apps/web` or any feature package; PostgreSQL admin DDL (`CREATE ROLE` / `CREATE DATABASE`) and the `pg` driver are used only by `@proteus/installer` (lint-enforced) and never enter `@proteus/database`; `@proteus/database/installer` (narrow `SystemDataAccess` wrappers + read-only probes, no admin DDL) is imported only by `tooling/installer` (ADR-016).
40. The installer performs no destructive database or filesystem operation — it never `DROP`s / `ALTER`s an existing role's password / recreates a database / `TRUNCATE`s, never runs `prisma migrate dev` / `db push` / `migrate reset` / `migrate resolve --force`, never overwrites an existing `.env` key (merge-missing only, atomic, `0o600`), never rotates an existing `BETTER_AUTH_SECRET`, and on failure stops for idempotent forward recovery rather than rolling back; `--dry-run` writes nothing anywhere; secrets never reach stdout/stderr/log (ADR-016).
41. The installer never creates a Better Auth user, never issues an OWNER invite, and never weakens Invites' OWNER restrictions — the first OWNER is an existing `emailVerified` user attached via the audited `SystemDataAccess` control plane; permission-catalog sync is an explicit installer/deploy step, never on app boot; Install Foundation v1 makes no Prisma schema change and adds no migration or install-state table (ADR-016).
42. `proteus create` is operator/dev tooling in `tooling/installer`, never a runtime dependency of `apps/web` or any package; its core (`create-core.mjs`, `create.mjs`, `template-manifest.mjs`) imports only `node:*` + each other, opens no database/network connection, and performs no Git write (ADR-017).
43. `proteus create` copies a fail-closed allowlist: an entry not covered by the template manifest is not copied; when the source is a Git repo every copied file is tracked at HEAD and its **committed** bytes are written; symlinks are never followed; `.git/`, `.env*` (≠ `.env.example`), `node_modules/`, build output, `.proteus/`, `.claude/`, `skills-lock.json`, keys/logs, and `docs/internal/**` + `docs/commercial/**` are never copied; `AGENTS.md` / `CLAUDE.md` / `ARCHITECTURE.md` / `docs/adr/**` are inherited. The code-owned manifest and the committed `proteus.template.json` are kept byte-identical by a test (ADR-017).
44. `proteus create` writes atomically (temp dir → rename; cleanup on any failure), never into a non-empty destination (no merge / overwrite / clean / `--force`), never `chown`s or changes effective user, never runs `git init` / `pnpm install` / the installer, and — as root — WARNs that ownership must be verified for the app's runtime user (ADR-017).
45. Source provenance, installer identity, and runtime provenance are three distinct records and are never conflated (ADR-016 §28, ADR-017 §11): (a) `proteus.source.json` — authoritative source provenance, committed with the product, derived by `proteus create` live from read-only Git (full HEAD SHA always; release tag only when HEAD is exactly that tag, else `null`); (b) `tooling/installer/src/version.ts` — `INSTALLER_VERSION` (what `proteus --version` prints) and `INSTALLER_BUILD_RELEASE` / `INSTALLER_BUILD_COMMIT` (the installer package build: `proteus-v0.1.0` / `3951a53`); (c) `.proteus/instance.json` (`schemaVersion 2`) — runtime provenance, embedding a `source` block that `proteus install` copies from `proteus.source.json` (or, only in a raw Proteus source tree, from live Git; else `origin: "unknown"`). The installer build constants are never written as a product's `proteusCommit` / `proteusRelease`; a malformed `proteus.source.json` yields `"unknown"`, never invented provenance (ADR-017).
46. Product Persistence v1 (ADR-018) is a **logical** Product/Foundation boundary on **one** datasource / Prisma project / generated client / append-only migration history. A consuming product's tenant-owned models live only in `packages/database/prisma/schema/product/**`; its migrations are `<timestamp>_product_<name>` in the one shared history; its repositories use only the allowlisted `@proteus/database/product` seam (`withProductTenantDb`, and `newId` for ids). A product tenant-owned model carries a non-null `tenant_id uuid` (mapped, indexed, tenant-inclusive uniqueness) but **no** Prisma `Tenant` relation — product work never edits `prisma/schema/foundation/**`, its primary key is an explicit `@id @db.Uuid` with no `@default` (ADR-007), and the `tenant_id → tenant(id) ON DELETE CASCADE` FK is hand-authored in the `_product_` migration (§5A). `proteus create` from a derived product is fail-closed against inheriting product schema files or `_product_` migrations. This is transitional (ADR-018 §9); the shared migration timeline is a known pressure point and an input to §18.2.
47. Product-Owned Code Root v1 (ADR-020) is a **physical** Product/Foundation boundary: `product/*` is a reserved, first-class pnpm/Turborepo workspace root (alongside `apps/*`, `packages/*`, `tooling/*`) for a consuming product's own domain/application/repository/UI code, distinct from the `apps/web` composition shell and from `packages/*` (Foundation). The Proteus source ships `product/` empty (`README.md` + `.gitkeep` only). `proteus create` from a derived product is fail-closed against inheriting anything under `product/**` beyond that canonical scaffolding (`tooling/installer/template-manifest.mjs` `productOwnedRoot` + `create-core.mjs`). Foundation does **not** define `product/<product-name>/`'s internal structure — that is the product's decision. `product/**` is product-owned; a future `proteus update` / sync operation (§18.2, not yet designed) must never overwrite it implicitly.
48. Product Cross-Tenant Test Support v1 (ADR-021) gives a `product/**` test the disposable Foundation identity/tenancy state ADR-011 §14's mandatory negative cross-tenant test needs, via a new narrow, TEST-ONLY subpath `@proteus/database/product-test-support` (`createProductTestTenant()` / `cleanupProductTestTenant()`), built by reusing existing Foundation test-fixture internals (`createTestUser`, `SystemDataAccess.provisionTenant`) rather than exposing them. It deliberately does **not** expose `@proteus/database/test-support`'s full unrestricted contract (raw Prisma client, direct status mutation, RBAC/invite/audit/file fixtures), `SystemDataAccess` itself, or any RBAC/product-domain fixture. Enforced twice: the shared `no-restricted-imports` lint boundary blocks it everywhere by default (including `apps/web`), with a new `PRODUCT_TEST_RESTRICTED_IMPORT_PATTERNS` export (`tooling/eslint`) documenting the file-scoped (test-files-only, never package-wide) pattern a product's own `eslint.config.js` must use to opt in; and both functions throw unless `NODE_ENV === "test"` exactly (rejecting production, development, and undefined/other) as defense in depth.
49. Product Test Actor Context v1 (ADR-022) lets a product test exercise `@proteus/audit/server`'s `withAuditTransaction` end-to-end — which ADR-011 §14's negative cross-tenant test itself does not require — via split ownership: ADR-021's `@proteus/database/product-test-support` stays responsible ONLY for the disposable User/Tenant/`TenantScope` fixture (gaining one plain `tenantSlug` field, not a `TenantContext`-shaped one), and a NEW, separate subpath, `@proteus/audit/product-test-support` (`createProductTestAuditContext(fixture)`), owns converting that fixture into a real `TenantContext` — imported BY NAME from `@proteus/tenancy` and checked with `satisfies`, never a locally-duplicated shape, since `packages/audit` (unlike `packages/database`) legitimately depends on both `@proteus/database` and `@proteus/tenancy` (ADR-001, acyclic). The adapter validates the fixture's branded `scope` (`assertTenantScope`), derives `tenantId` from that validated scope (rejecting an inconsistent fixture via `InconsistentProductTestFixtureError` if the plain `tenantId` disagrees), and derives the actor solely from the fixture's own disposable `userId`. The new subpath gets its own `NODE_ENV === "test"` guard and its own lint-boundary entry, mirroring ADR-021's exactly.
50. Tenant Member Directory v1 (ADR-023) is a new small package, `@proteus/directory` (mirroring `@proteus/audit`/`@proteus/invites`'s exact shape), giving a product `listTenantMembers(tenantContext, page?)` / `getTenantMember(tenantContext, userId)` — safe display identity (`userId`/`name`/`email`) for Users with ACTIVE membership in the resolved tenant only, via a new restricted `@proteus/database/directory` seam (`User` filtered by `tenantMemberships: { some: { tenantId, status: "ACTIVE" } }`). `tenantId` is never a caller parameter, so cross-tenant/global enumeration is structurally impossible. Cursor pagination reuses `@proteus/audit`'s exact `DEFAULT_LIMIT`/`MAX_LIMIT`/clamp and its `${sortKey}|${id}` cursor technique, ordered by `(name, id)` — no search/filter in v1. Authorization is caller-enforced (`requirePermission("proteus.directory.read")`, composed into `tooling/installer`'s core permission lists); neither function self-gates and the package has no runtime dependency on `@proteus/access`. The Platform Admin cross-tenant override (ADR-019/021/022) is never fabricated into a directory entry — a Platform Admin appears only with a genuine ACTIVE `TenantMembership` row.
51. Product Permission Registry Runtime Contract v1 (ADR-024) replaces "activate the permission registry once at startup" with `ensureActivePermissionRegistry(...)` — idempotent, MODULE-GRAPH-LOCAL activation (`packages/access/src/registry.ts`): a repeat call with the SAME effective permission-id set is a no-op; a DIFFERENT set throws `AccessError("REGISTRY_CONFLICT")` rather than silently replacing authorization state; no `globalThis` or cross-graph state sharing. `authorize()`, `UNREGISTERED_PERMISSION`'s fail-closed behavior, and the Platform Admin override ordering (ADR-019) are all byte-for-byte unchanged. `setActivePermissionRegistry` remains the unconditional low-level primitive tests use. Correctness is threaded through ONE canonical, `proteus create`-scaffolded module, `apps/web/lib/permissions.ts` — it composes the Foundation permission lists (+ a marked slot for the product's own), calls `ensureActivePermissionRegistry(...)` at module init, and re-exports `requirePermission`/`authorize`; application code imports the authorization entrypoint FROM there, never straight from `@proteus/access/server`, so importing it (even transitively) guarantees the registry is ensured in that exact server module graph — a guarantee `instrumentation.ts` alone cannot make (Next.js does not run it in every server module graph, e.g. Edge middleware), so it stays optional defense-in-depth only.
52. Foundation UI Ownership and Product Form Composition v1 (ADR-025) activates the previously dormant `packages/ui` (`@proteus/ui`) as the single owner of every shadcn primitive (moved from `apps/web/components/ui/**`, styling/behavior unchanged) plus a generic form-composition layer (`FormContainer`/`FormSection`/`FormGrid`/`FormFieldGroup`/`FormActions`). `@proteus/ui` has zero runtime dependency on any other `@proteus/*` package, `apps/web`, or `product/**`, and no Next.js dependency; `apps/web` and every `product/<product-name>/` package (ADR-020) consume it as peers, never through each other, so a product package never needs to depend on `"web"` for Foundation UI. The field wrapper is named `FormFieldGroup`, never `FormField` (reserved for shadcn's own not-yet-generated, react-hook-form-bound component); react-hook-form, zod, shadcn's `form.tsx`, and a date picker are explicitly deferred, not part of v1.
53. Test Database Safety / Isolation v1 (ADR-026): a database-writing Foundation or Product test never runs unless Proteus proves `NODE_ENV === "test"`, an explicit `TEST_DATABASE_URL` distinct from `DATABASE_URL` (by parsed AND connected PostgreSQL identity — never string equality alone), and an explicit Proteus test-database marker (`_proteus_test_database`, stamped ONLY by `pnpm proteus test-db:init`, never self-created) — no fallback to `DATABASE_URL`, ever. Enforced centrally by `packages/database/src/client.ts`'s `getBasePrismaClient()` (a Prisma Client Extension's `$allOperations` hook gates every query, including raw SQL and interactive transactions, on a memoized async proof), not by per-file or per-model checks; the two duplicated ADR-021/ADR-022 `assertTestOnlyEnv` checks fold into this one shared contract. `proteus doctor` WARNs only when `TEST_DATABASE_URL` is unconfigured and hard-FAILs on an actual overlap or invalid marker. No PlatformAdmin-specific (or other model-specific) safety logic exists — database isolation, not fixture-level patching, is the fix for the singleton-row overwrite risk that motivated this ADR.
54. Platform Admin Bootstrap Gate v1 (ADR-027): a fresh installation (no `PlatformAdmin` row assigned) allows exactly the first `User` and blocks every one beyond it — via public signup, OAuth registration, or a tenant invitation — until that first bootstrap User verifies their email, enables 2FA, and is assigned as the unique Platform Admin (ADR-019). `getInstallationReadiness()` (`READY` iff a `PlatformAdmin` row exists, never re-evaluated once `READY` — this is bootstrap-completion, a one-time milestone, NOT the same as the Platform Admin's ongoing 2FA/eligibility, which stays ADR-019 §7's separate, continuously live-checked concern) and the pure `canProvisionUser(readiness, userCount)` live in `packages/database/src/user-access-control-plane.ts`, exposed only through the new `@proteus/database/installation-readiness` subpath (lint-allowlisted to `packages/auth` and `packages/invites` only). At most one `User` may ever be created while not `READY`, even under true concurrency: `claimBootstrapUserSlot()` closes the TOCTOU gap a plain count read cannot (Better Auth's `User` INSERT never shares a transaction with this module's reads) via a fixed-PK singleton table (`BootstrapUserClaim`), the same technique `PlatformAdmin` itself uses for its own "exactly one" guarantee. Enforcement is server/domain-boundary, never UI-only: `@proteus/auth` wires Better Auth's `databaseHooks.user.create.before` — the one path-agnostic chokepoint for every current and future User-creation method — to `assertUserProvisioningAllowed()`; `@proteus/invites`' `createInvite` calls the same predicate first, before any tenant-scoped read/write. Every other bootstrap-User flow (sign-in, email verification, 2FA setup, sign-out, `platform-admin:set` assignment) is untouched, since none of them create a `User` row. Creation order / "lowest User ID" is never a standing authorization rule — the gate is keyed on live readiness, not identity.

55. Tenant Invite Acceptance Web Flow + Product Mail Branding v1 (ADR-028, refining ADR-015): the canonical public acceptance route is `apps/web`'s `/invite/[token]` — it only COMPOSES existing capabilities (`resolveInvite`, the existing Auth pages, and an explicit `acceptTenantInviteAction` that delegates to the existing `acceptInvite`); viewing the URL never accepts (a deliberate POST does), invalid/expired/revoked/declined/used all render ONE neutral state, and a mismatched or unverified identity is never offered acceptance. Continuation through login/signup/email verification/2FA/OAuth is a validated same-origin `?returnTo=` query parameter (`apps/web/lib/return-to.ts`) — no cookie, no storage, no Product-owned temporary state. Product mail branding is a generic env seam (`@proteus/config`'s `parseMailBrandConfig` → `@proteus/mail/server`'s `getMailBrand()`: app name, public base URL, optional logo, optional footer/support) slotted into the unchanged generic template by `renderTransactionalEmail(content, brand?)`; invite copy takes the tenant DISPLAY name from `CreatedInvite.tenantName` (`Tenant.name`, read by the invites repository — `TenantContext` is unchanged and still carries only the slug).

56. Tenant Roles v1 (ADR-029, refining ADR-012): every tenant provisioned via `insertTenantWithOwnerAndAccess` also gets two DEFAULT, ordinary (`isSystem: false`, `grantsAllInTenant: false`) roles — `admin` (`ADMIN_ROLE_KEY`), granted exactly `DEFAULT_ADMIN_PERMISSION_IDS` (`proteus.directory.read`, `proteus.invite.read`, `proteus.invite.write`, `proteus.access.assignment.write` — never `proteus.access.role.write`, never a Product permission), and `member` (`MEMBER_ROLE_KEY`), granted nothing by default. Neither is assigned to anyone at provisioning; both are immediately assignable through the existing invitation mechanism (ADR-028's `roleIsAssignable`) or `assignRole` directly. Unlike OWNER, ADMIN/MEMBER are ordinary, editable/removable roles — only their existence and starting grant are a Foundation default. Existing tenants are backfilled idempotently by `ensureDefaultTenantRoles`/`insertDefaultTenantRolesTx` (`packages/database`) — additive-only (restores a manually-revoked default permission, never revokes an operator-added extra, never renames/re-creates a role, skips rather than throws on a not-yet-active catalog id) — via the explicit deploy-step CLI command `proteus tenant-roles:ensure`, never a hand-written SQL script (mirroring ADR-012 §13's `permissions:sync` posture). As part of this ADR, `packages/access`'s `assignRole` was hardened to unconditionally refuse assigning OWNER or any other `isSystem`/`grantsAllInTenant` role (`RoleNotAssignableError`, the same `roleIsAssignable` rule Invites already enforced) regardless of the caller's own authority — closing a privilege-escalation path that granting ADMIN `proteus.access.assignment.write` would otherwise have opened. Platform Admin (ADR-027) remains a separate global authority; provisioning and backfill never create a `TenantMembership` for it. Product-specific roles remain explicitly deferred to a future canonical Product-owned configuration/bootstrap mechanism — not implemented here.

57. Manage Member Access v1 (ADR-030, refining ADR-012/ADR-023/ADR-028/ADR-029): `/workspace/members` gains a per-member "Manage access" action, gated by its own, independent `authorize()` check for `proteus.access.assignment.write` (never coupled to `proteus.invite.write`, unlike the invite-time role selector). It shows the member's current roles (`listMemberRoles`, new — a `protected` role, i.e. OWNER/system/grants-all, renders as a plain, non-removable badge, never a toggle) and the tenant's assignable roles (the existing `listAssignableRoles`), and assigns/removes one via two new server actions (`assignMemberRoleAction`/`unassignMemberRoleAction`) that independently re-check the permission before calling the existing `assignRole`/`unassignRole`. As part of this ADR, `unassignRole` was hardened symmetrically with ADR-029's `assignRole` guard — it now also unconditionally refuses OWNER/system/grants-all (`RoleNotAssignableError`), regardless of caller authority, closing the mirror-image escalation risk (an ADMIN stripping a co-owner's OWNER assignment when a tenant has more than one OWNER) that granting ADMIN `assignment.write` would otherwise have left open on the removal side. A role-less member (accepted an invitation without a role) is fully supported — `listMemberRoles` returns `[]`, not an error. No role/permission definition is created, edited, or deleted anywhere in this slice.

58. Manage Tenant Role Permissions v1 (ADR-031, refining ADR-012/ADR-024/ADR-029/ADR-030): a new `/workspace/roles` page lists every role in the tenant, gated entirely (list AND edit) by one `proteus.access.role.write` check. A `protected` role (OWNER, any `isSystem` role, or any `grantsAllInTenant` role) renders as a plain badge — "grants all permissions" for OWNER, since it grants via the flag with an always-empty explicit `RolePermission` list, never a misleadingly-empty checklist. An ordinary role opens an "Edit permissions" sheet listing every permission in the active registry (`permissionRegistry.list()`, ADR-024), grouped only by namespace string — Foundation and Product permissions render identically, with no namespace or id hardcoded anywhere in this slice. Two new server actions (`grantRolePermissionAction`/`revokeRolePermissionAction`) independently re-check the permission before calling the existing `grantPermissionToRole`/`revokePermissionFromRole` (ADR-012). As part of this ADR, both of those were hardened to unconditionally refuse OWNER/system/grants-all (`RolePermissionsNotEditableError`, the same `roleIsAssignable` predicate `assignRole`/`unassignRole` already use) — closing the same class of gap ADR-030 closed for `unassignRole`, this time on the permission-editing side (`revokePermission` previously had no such check at all; `grantPermission`'s only checked `isSystem`, not `grantsAllInTenant`). The new read `listTenantRoles` (unlike `listAssignableRoles`, unfiltered — returns OWNER and system roles too) and the database-layer `AccessRepository.listRolePermissions(roleId)` are the only new read seams; no role editor beyond permission editing, no new roles slice, no tenant-provisioning hook, and no Product-specific migration exist in this slice. ADR-029's deferred Product-owned initial-role-policy extension gained one recorded constraint as a result: that future mechanism must not silently restore a permission an administrator has explicitly revoked through this editor.

59. Platform Admin Tenant-Data Boundary v1 (ADR-033, superseding ADR-019 §6/§8/§9 — implemented, Unreleased): the Platform Admin has no implicit tenant membership, role, or permission; it reaches a tenant's data only through a normal membership with assigned roles, like any account. `resolve.ts` and `authorize()` have no Platform Admin branch; `TenantContext.membership` is non-null and `accessBasis` is always `"TENANT_MEMBERSHIP"`; `PLATFORM_ADMIN_OVERRIDE` is no longer an allow reason. Platform authority (access scope, installation accountability, operator CLI through `SystemDataAccess`, mandatory 2FA) is unchanged.

60. Member Removal v1 (ADR-035, extending ADR-030 — implemented, Unreleased): `removeMember` (`@proteus/access/server`, gated by `proteus.access.assignment.write`) sets the member's `TenantMembership` to `REVOKED`, deletes the member's role assignments and writes the tenant `AuditEvent` `proteus.access.member.removed` in one transaction. It unconditionally refuses a member holding OWNER/system/grants-all (so the last OWNER can never be removed), self-removal, and a user with no ACTIVE membership in the tenant. Tenant resolution then refuses the removed member from the next request on. `/workspace/members` exposes it as a "Remove" action next to "Manage access".

---

## 18. Open Architectural Questions

Foundation questions recorded here so architects and coding agents can find them
and **not** improvise a solution. They are **separate** concerns — do not merge
them, and do not resolve one as a side effect of unrelated work. §18.0,
§18.1, and §18.1a are **resolved by ADR-020, ADR-018, and ADR-021
respectively, and IMPLEMENTED**; §18.2's strategy is **decided by ADR-032 but
not implemented or validated**; §18.3 remains **open**.

### 18.0 Product-Owned Code Root — RESOLVED by ADR-020, IMPLEMENTED

**Question:** where does a consuming product's own domain/application/
repository/UI code (as distinct from the tenant-owned Prisma **persistence**
question §18.1 already answers) physically live, given that `apps/web` is the
Proteus-shipped composition/routing shell and `packages/*` is Foundation-owned?

**Status: RESOLVED by [ADR-020](docs/adr/ADR-020-product-owned-code-root-v1.md)
— Product-Owned Code Root v1 (ACCEPTED; IMPLEMENTED 2026-09-13).** `product/*`
is a reserved top-level pnpm/Turborepo workspace root, alongside `apps/*` /
`packages/*` / `tooling/*` (`pnpm-workspace.yaml`). The Proteus source ships
`product/` empty — only `README.md` + `.gitkeep`. A product created from
Proteus places its own code under `product/<product-name>/`; Foundation does
**not** define that internal structure (one package or several, how
domain/application/UI subdivide) — that is the product's decision, not
Proteus's. `proteus create` run FROM a derived product is fail-closed against
inheriting anything under `product/**` beyond the canonical empty scaffolding
(`tooling/installer/template-manifest.mjs`'s `productOwnedRoot` +
`create-core.mjs`, mirroring ADR-018's `productPersistence` gate). **`product/**`
is product-owned**: a future `proteus update` / sync operation (§18.2, not yet
designed or implemented) must never overwrite it implicitly — this is a
constraint recorded now for that future design, not an update mechanism built
today. During normal product work, **follow ADR-020** rather than reopening
this decision; do not fold product-domain code into `apps/web` or a
`packages/*` capability merely because `product/*` feels new.

### 18.1 Consuming-Product Domain Persistence — RESOLVED by ADR-018, IMPLEMENTED

**Question:** where does a consuming product's own **tenant-owned domain model**
(its Prisma declarations, migrations, and `TenantContext`-bound repositories)
live, given that `packages/database` is the sole owner of the Prisma project,
migrations, and the `TenantScope` mint, while ADR-011 §14 says such a model
"belongs to the consuming product"?

**Status: RESOLVED by [ADR-018](docs/adr/ADR-018-product-persistence-foundation-v1.md)
— Product Persistence Foundation v1 (ACCEPTED; IMPLEMENTED 2026-09-10).**
ADR-018's v1 answer, as delivered: one PostgreSQL datasource, one Prisma
project, one foundation-owned generated client, one append-only migration
history. `packages/database` now uses a Prisma **schema folder**
(`prisma/schema/` = `datasource.prisma` + `foundation/**` + empty `product/**` +
`migrations/`). Product `.prisma` model sources go under
`packages/database/prisma/schema/product/**` (empty in the Proteus source —
`README.md` + `.gitkeep`); a product tenant-owned model references tenancy
**structurally** (`tenantId String @db.Uuid @map("tenant_id")` + tenant index +
tenant-inclusive `@@unique`) and declares **no** Prisma `Tenant` relation, so
product work never edits `prisma/schema/foundation/**` (ADR-018 §5A). Product
migrations are named `<timestamp>_product_<name>` in the shared history and
**hand-author** the `tenant_id → tenant(id) ON DELETE CASCADE` foreign key
(`prisma migrate diff` does not emit it). Product entity primary keys follow ADR-007 (explicit `id String @id @db.Uuid`,
no `@default`, minted by `newId()`). Product repositories/domain logic live
**outside** foundation packages on the allowlisted `@proteus/database/product`
seam — `withProductTenantDb(tenantContext, ({ prisma, tenantId }) => …)` and
`newId`.
`proteus create` from a derived product is fail-closed against inheriting
`prisma/schema/product/**` and `_product_` migrations while keeping the
canonical empty scaffolding. Gated end-to-end by
`packages/database/test/product-clean-room.test.mjs`. This is an **explicitly
transitional bridge** with objective v2 exit criteria (ADR-018 §9); it is
**not** the final physical ownership boundary. During normal product work,
**follow ADR-018** rather than reopening this decision. Note: ADR-018's single
shared migration history is a known pressure point and an explicit **input to
§18.2**, which it does **not** solve.

### 18.1a Product Cross-Tenant Test Support — RESOLVED by ADR-021, IMPLEMENTED

**Question:** ADR-011 §14 mandates that every consuming-product tenant-owned
model ship its own negative cross-tenant test. A test under `product/**`
(ADR-020) needs disposable Foundation identity/tenancy state — a `User`, a
`Tenant`, and the ACTIVE membership between them — to write that test. Where
does that state come from, without handing product test code Foundation's own
unrestricted internal test-fixture contract (`@proteus/database/test-support`)
or a production control-plane/admin API (`SystemDataAccess`)?

**Status: RESOLVED by [ADR-021](docs/adr/ADR-021-product-cross-tenant-test-support-v1.md)
— Product Cross-Tenant Test Support v1 (ACCEPTED; IMPLEMENTED 2026-09-13).** A
new subpath, `@proteus/database/product-test-support`
(`packages/database/src/product-test-support.ts`), exposes exactly
`createProductTestTenant()` (atomically creates a disposable `User` + `Tenant`
+ ACTIVE membership, reusing `createTestUser` and `SystemDataAccess.
provisionTenant` internally, and returns a genuine `TenantScope` ready for
`@proteus/database/product`'s `withProductTenantDb`) and
`cleanupProductTestTenant()` (deterministic teardown). It exposes neither
`SystemDataAccess` itself nor any RBAC/product-domain fixture. The lint
boundary blocks the subpath everywhere by default, including `apps/web`; a
product-owned package opts in only for its test files via the new
`PRODUCT_TEST_RESTRICTED_IMPORT_PATTERNS` export (`tooling/eslint`), never
package-wide — its production files keep `@proteus/database/product` allowed
and this seam blocked. Both functions additionally throw unless
`NODE_ENV === "test"` exactly — rejecting production, development, and
undefined/other — as defense in depth on top of the lint boundary.
During normal product work, **follow ADR-021** rather than reopening this
decision or importing `@proteus/database/test-support` from product code.

**Extended by [ADR-022](docs/adr/ADR-022-product-test-actor-context-v1.md) —
Product Test Actor Context v1 (ACCEPTED; IMPLEMENTED 2026-09-13).** ADR-011
§14's negative cross-tenant test does NOT require exercising
`@proteus/audit/server`'s `withAuditTransaction` — direct fixture seeding via
`withProductTenantDb` remains valid on its own. Separately, a product test
that wants to exercise a real audit-wrapped mutation path end-to-end uses a
NEW, separate subpath, `@proteus/audit/product-test-support`
(`createProductTestAuditContext(fixture)`) — NOT a field on `ProductTestTenant`
itself. `@proteus/database/product-test-support` stays responsible only for
the disposable fixture (gaining one plain `tenantSlug` field); the adapter
that produces a genuine `@proteus/tenancy` `TenantContext` lives in
`packages/audit` instead, because that package (unlike `packages/database`)
legitimately depends on `@proteus/tenancy` too (ADR-001) and can import and
type-check against the real `TenantContext`, rather than duplicating its
shape. The adapter validates the fixture's branded `scope`, derives the
tenant id from it (rejecting a `tenantId`/`scope.tenantId` mismatch), and
derives the actor from the fixture's own disposable `userId`. It has its own
`NODE_ENV === "test"` guard and its own lint-boundary entry, both mirroring
ADR-021's exactly.

### 18.2 Derived Product Foundation Updates

**The lifecycle gap.** Proteus defines the operations **CREATE** (`proteus
create` — a new independent product from Proteus source, ADR-017), **INSTALL**
(`proteus install` — configure the product instance, ADR-016), and **DOCTOR**
(`proteus doctor` — validate the installation, ADR-016). It does **not** yet
define an **UPDATE / SYNCHRONIZE** operation.

**Question:** *how should a product created from Proteus safely consume later
Proteus foundation changes without overwriting or corrupting product-specific
work?*

`proteus upgrade` / `proteus sync` / `proteus diff` are **candidate UX names
only** — the eventual name is not decided (see also ADR-017 "Risks / backlog A —
Upstream sync / upgrade (PLANNED)").

**Why this is a reusable foundation concern, not a pilot-product concern.** Any
real product derived from Proteus may later need foundation bug fixes, security
fixes, new reusable capabilities, documentation/instruction updates, `packages/*`
changes, database migrations, or architectural-guidance updates. The lifecycle
relationship between Proteus and every derived product is therefore a reusable
foundation matter. The first real pilot product merely exposed the need
through real use during install validation — no pilot-specific behavior
belongs in Proteus.

**Strategy decided — ADR-032 (ACCEPTED 2026-12-24; not implemented, not
validated).** [ADR-032](docs/adr/ADR-032-foundation-evolution-and-derived-product-updates.md)
keeps products in independent repositories, publishes one consolidated
Proteus version per release (ADR-034), and has each product adopt a **whole**
foundation release at a time, never individual components. Product
customizations are preserved; origin stays in `proteus.source.json` and the
update history goes to `product/FOUNDATION_UPDATES.md`. The procedure is
manual and agent-assisted, with migration compatibility checks, validation,
traceability, and recovery, and it must work for builds done outside the
server. Updates apply to the application installation, never per tenant.
It works only with well-defined code boundaries, composition without editing
foundation files, compatible migrations, and validation of the resulting
product — so it is **not proven until a rehearsal on a disposable product**
(`docs/BACKLOG_FOUNDATION.md`, EVO-01). A future Update Center for each derived
application's Platform Admin (installed version, available releases,
changelog, mandatory / recommended / optional classification, update request,
progress, and history) and GitHub Releases as a channel are a direction only,
not to be built now. The design dimensions A–L below remain the checklist for
any later automation, and the rules below remain in force. A compiled build
artifact does not synchronize source code between products.

**Automation: NOT being implemented yet.** The first synchronization
happened before the product had any meaningful product-domain customization,
making the case too simple to safely design the general solution. The pilot product
continues as the real pilot; the next time Proteus evolves *after* the pilot product
contains real product-specific changes will be a far more representative case
for designing the mechanism. Until then, synchronization follows ADR-032's
manual procedure.

**Provenance must remain truthful.** Do not modify `proteus.source.json`
behavior or reinterpret an existing field because files were manually
synchronized. `proteusCommit` describes the source the product was *created*
from. Later updates are recorded in `product/FOUNDATION_UPDATES.md`
(ADR-032), never by overloading an existing provenance field.

**Design dimensions any later automation must answer (ADR-032 answers A, C, D, and J for the manual procedure and ADR-034 answers L; the rest stay open):**

- **A. Provenance.** How is later synchronization history represented? A future
  design may need concepts such as *created from* / *last successfully
  synchronized with* / *synchronization history* / *target release or version* —
  distinct from today's single "created from" record. (Do not change the current
  schema now.)
- **B. Change discovery.** How does Proteus determine what changed between the
  product's known foundation state and a target Proteus version/release?
- **C. Product modifications.** A derived product may legitimately modify files
  originally copied from Proteus. How are *unchanged inherited content*,
  *product-specific modifications*, and *new upstream foundation changes*
  distinguished? `product/**` (ADR-020, §18.0) is the one exception that does
  **not** need this distinction solved: it is wholly product-owned from
  inception (Proteus ships it empty), so any future update mechanism can skip
  `product/**` entirely rather than diff it — it must never be overwritten
  implicitly.
- **D. Conflicts.** What happens when both Proteus and the product changed the
  same inherited content? The mechanism must not blindly overwrite product work.
- **E. Safe automation.** Which changes (if any) may be applied automatically,
  and which require explicit review or an architect/user decision?
- **F. Dry run.** An expectation-safe preview before writing anything is a
  **requirement candidate** (`--dry-run`), not an already-approved API.
- **G. Database migrations.** How are new foundation-owned migrations discovered
  and applied to an existing consuming product, and how are product-domain
  migrations kept distinct from foundation evolution? ADR-018 (§18.1) makes this
  concrete and sharper: v1 has **one shared, append-only migration history**
  with product migrations named `<timestamp>_product_<name>`, so a foundation
  update must safely coexist with — and be ordered against — migrations a
  consuming product already authored. ADR-018 explicitly does **not** solve this;
  it is an input here.
- **H. Package / source evolution.** How are reusable `packages/*`, application
  foundation code, documentation, `AGENTS.md` guidance, tests, and configuration
  templates updated safely?
- **I. Agent / product guidance.** `AGENTS.md` files may originate in Proteus
  but later gain legitimate product-specific guidance. The mechanism must
  account for this rather than assume every inherited file can be replaced.
- **J. Failure / recovery.** What happens on a partial update? What is the
  forward-recovery / retry contract? (Do not assume destructive rollback —
  consistent with the installer's ADR-016 posture.)
- **K. Validation.** What should `proteus doctor` validate after a successful
  foundation update?
- **L. Versioning.** How does this interact with Proteus releases, installer /
  tooling versions, source commits, and derived-product provenance? (The
  versioning model is not defined here.)

**Landing:** this is an unresolved architectural lifecycle question, not a
shipped capability — Proteus must not be described as supporting automatic
derived-product updates.

### 18.3 First-Run Setup — Unified Install + First Tenant + Platform Admin Bootstrap

**Status: Backlog (open) — deferred. This is a proposal to evaluate later, not
an approved change.** No code, installer, Auth, Tenancy, or RBAC behavior is
altered by recording this item.

**The proposal.** Evaluate, in a future ADR, unifying today's separate
first-run steps into one guided flow:

1. Configure the Proteus installation (today: `proteus install`, ADR-016).
2. Create the first user and the first tenant.
3. Automatically assign that user OWNER of that tenant (today: a separate,
   explicit step — `proteus workspace:create` / `tenant:bootstrap`, ADR-016
   §26 — never automatic).
4. Require email verification and 2FA activation for that same user before
   establishing them as Platform Admin (today: ADR-019's Platform Admin
   eligibility rule, enforced independently of tenant/OWNER bootstrap).
5. Only after that administrative bootstrap completes, release ordinary
   sign-up and invitations (today: ADR-027's Platform Admin Bootstrap Gate
   already blocks a second `User` — via sign-up, OAuth, or invite — until a
   Platform Admin exists, but does **not** itself sequence steps 2–4 into one
   flow; it gates around whatever order an operator/script actually performs
   them in).

**Why this is a real architectural question, not a small tweak.** Steps 1–5
today span four independently-designed capabilities — Install (ADR-016),
Tenancy/OWNER bootstrap (ADR-012 §4, ADR-016 §26), Platform Admin eligibility
(ADR-019), and the Bootstrap Gate (ADR-027) — each with its own idempotency,
audit, and failure-handling contract, deliberately kept separate so far.
Unifying them raises questions a future ADR would need to answer, not this
entry:

- Whether first-tenant/OWNER creation should ever become part of `proteus
  install` itself, or remain the deliberately separate, optional
  `workspace:create` step ADR-016 §26 already chose (default OFF, "installer
  bootstrap for the first workspace only, not ongoing customer onboarding").
- How "require email verification and 2FA before Platform Admin" (already
  ADR-019's live-checked eligibility rule) composes with an OWNER assignment
  that today has no such precondition.
- Whether "release ordinary sign-up/invites only after bootstrap completes"
  changes anything, given ADR-027's `getInstallationReadiness()` already gates
  every subsequent `User` on a `PlatformAdmin` row existing — the open
  question is sequencing/UX of steps 2–4 into one flow, not the gate itself.
- Interaction with the still-open §18.2 (no update/sync mechanism exists yet)
  and with backlog item 5 in `docs/BACKLOG_PILOT_DEPLOYMENT.md` ("Web /
  first-run installer") — a related but distinct question (web UI vs. CLI for
  first contact) that this item does not resolve or subsume.

**Landing:** recorded for future evaluation only. Do not implement, partially
implement, or reorder any existing Install/Auth/Tenancy/RBAC step as a result
of this entry.
