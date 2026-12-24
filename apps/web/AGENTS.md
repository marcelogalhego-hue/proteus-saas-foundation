<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

---

# apps/web — Product development (the Proteus application layer)

Read the root `AGENTS.md` → **"For Coding Agents: Start Here"** first. This file is the how-to for building a **product feature** here.

`apps/web` is a Next.js 16 App Router application and the layer where product / domain features live: routes under `app/`, server actions under `app/actions/`, UI under `components/`, and the wiring that composes the Proteus foundations. It depends on `@proteus/*` packages; those never depend on it.

A product MAY instead place its own domain/application/repository/UI code under the reserved `product/<product-name>/` workspace root — a first-class pnpm/Turborepo package, separate from this composition shell (**[ADR-020](../../docs/adr/ADR-020-product-owned-code-root-v1.md) — Product-Owned Code Root v1**). Either way, `apps/web` keeps composing the Proteus foundations (and any `product/<product-name>/` package) via their public entrypoints — never the other way around. Foundation does not define `product/<product-name>/`'s internal structure; this file's cookbook applies unchanged wherever the actual product code lives.

## Foundation cookbook

All server-side (`app/**/page.tsx`, `route.ts`, `"use server"` actions). Import from a package's public entrypoint only — never a deep path.

### Authenticated actor — `@proteus/auth/server` (ADR-004)
```ts
import { headers } from "next/headers";
import { getAuthenticatedActor } from "@proteus/auth/server";

const actor = await getAuthenticatedActor(await headers()); // AuthenticatedActor | null
if (!actor) { /* redirect to /login */ }
```
Never parse a cookie/session yourself. `actor` is identity only — no tenant, role, or permission.

### Tenant context — `@proteus/tenancy` (ADR-003, ADR-011)
```ts
import { resolveTenantContext } from "@proteus/tenancy";

const t = await resolveTenantContext(await headers());
if (!t.ok) { /* fail closed — t.reason is a stable code */ }
const tenantContext = t.context; // opaque; only @proteus/tenancy can mint one
```
Reference for the tenant-selection write: `app/actions/select-tenant.ts`. Never construct a `TenantContext` or trust a client-supplied tenant id.

### Permission check — `lib/permissions.ts` (ADR-012, ADR-024)
```ts
import { requirePermission } from "@/lib/permissions"; // NOT "@proteus/access/server" directly

await requirePermission({
  actor,                 // { userId } | AuthenticatedActor
  tenant: tenantContext, // the resolved TenantContext (field name is `tenant`)
  permission: "<yourproduct>.<resource>.<action>", // dotted; your namespace, never "proteus"
}); // throws AccessDeniedError on deny
```
Import `requirePermission` (and `authorize`) from `lib/permissions.ts` — the canonical Foundation + Product registry composition point `proteus create` scaffolds — never straight from `@proteus/access/server`. Importing it (even transitively) guarantees `ensureActivePermissionRegistry` has already run in that same server module graph; a single `instrumentation.ts` hook cannot guarantee that under Next.js's multi-module-graph execution (ADR-024). Declare the permission in `proteus.registry.mjs` (`productPermissions`) at the repo root, add it to the composed list in `lib/permissions.ts`, then `pnpm proteus permissions:sync`. Default is deny; hiding a control in the UI is **not** a substitute for this call.

**Protected pages — use `requirePagePermission`, not a bare `requirePermission`.** An uncaught `AccessDeniedError` in a Server Component reaches the user as an HTTP 500. In a page, after the login redirect and tenant resolution:
```tsx
import { requirePagePermission } from "@/lib/permissions";
import { AccessDenied } from "@/components/access/access-denied";

const access = await requirePagePermission({ actor, tenant: tenantContext, permission: "<yourproduct>.<resource>.<action>" });
if (!access.allowed) return <AppShell pageTitle={...} user={...}><AccessDenied /></AppShell>;
```
It catches **only** `AccessDeniedError`; deployment faults (`AccessError`), `redirect()`/`notFound()` and unexpected errors still propagate. Keep the order: no actor → `redirect("/login")`; tenant not resolved → your tenant-unavailable state; then this check. **Known limitation (first slice):** the access-denied page is served with **HTTP 200, not 403** — this is a rendering fix, not a complete HTTP authorization-response solution; proper 403 semantics are a follow-up. Server Actions keep returning `{ ok: false, reason }` (see `app/actions/tenant-members.ts`); there is no Route Handler helper yet.

### Audit event — `@proteus/audit/server` (ADR-013)
```ts
import { withAuditTransaction } from "@proteus/audit/server";

await withAuditTransaction(tenantContext, async (tx, audit) => {
  /* ...business mutation on tx (cast tx to your transaction-client type)... */
  await audit.record({
    event: "<yourproduct>.<domain>.<action>", // validated dotted name
    outcome: "SUCCESS",                        // "SUCCESS" | "FAILURE" | "DENIED"
    metadata: { /* scalars only */ },
  });
}); // business change + audit commit or roll back together
```
Actor / tenant come from `tenantContext` — never pass an actor id. Metadata is sanitized and the sanitizer **throws** (≤ 4 KB, scalar leaves, no secrets/tokens). Append-only *by API contract*, not tamper-proof — don't claim otherwise. Use `recordAuditEvent(input, ctx)` for the non-transactional case.

### Private file — `@proteus/files/server` (ADR-014)
```ts
import { createFilesService } from "@proteus/files/server";

const files = createFilesService();
// upload:   files.beginUpload(tenantContext, { policy }) → stream bytes → files.finishUpload(...)
// download: in a route, AFTER requirePermission(...):
const f = await files.getReadableFile(tenantContext, fileId); // { stream, downloadName, mediaType, sizeBytes }
```
Keys are server-generated; pass `tenantContext` as the scope; no public/signed URLs and no `proteus.files.*` permission — gate the route with **your** product permission.

### User-facing text — `next-intl`
Add keys to **both** `messages/en-US.json` and `messages/pt-BR.json`; never hardcode a user-visible string. `docs/I18N.md` is authoritative. (The brand signature "Powered by Proteus" is intentionally left untranslated.)

### UI
Compose `@proteus/ui` (shadcn primitives + `FormContainer`/`FormSection`/`FormGrid`/`FormFieldGroup`/`FormActions` form composition — ADR-025) and the existing shell / theme components. Never add a shadcn primitive under `components/ui/` here — that directory does not exist anymore; a new primitive is added to `@proteus/ui` (`packages/ui/AGENTS.md`) so `apps/web` and `product/<product-name>/` (ADR-020) keep exactly one owner. The single product theme preset and the "Powered by" footer are configured via `@proteus/config` env (`PROTEUS_THEME_PRESET`, `PROTEUS_POWERED_BY…`) — `docs/design/PROTEUS_DESIGN_SYSTEM.md`. Do not add a second component / CSS framework.

## Product persistence (tenant-owned data)

Where a consuming product's tenant-owned models / migrations / repositories live is **decided and IMPLEMENTED by [ADR-018](../../docs/adr/ADR-018-product-persistence-foundation-v1.md) — Product Persistence Foundation v1** (Status: **ACCEPTED; implementation IMPLEMENTED**). Follow ADR-018; do not reopen the location/ownership question.

**v1 contract:** one PostgreSQL datasource, one Prisma project, one foundation-owned generated client, one shared append-only migration history.

- **Model source:** `packages/database/prisma/schema/product/**` (empty in the Proteus source; you add files here after `proteus create`). A tenant-owned product model uses non-null `tenantId String @db.Uuid @map("tenant_id")` + `@@index([tenantId, …])` + tenant-inclusive `@@unique([tenantId, …])`, and declares **no** `tenant Tenant @relation(...)` field. **Never edit `packages/database/prisma/schema/foundation/**`** for product work.
- **Primary key (ADR-007):** `id String @id @db.Uuid` with **no** `@default(...)`. Mint it in the app with `newId()` from `@proteus/database/product` (`data: { id: newId(), … }`). No `@default(uuid())`, no PostgreSQL UUID default, no second generator, no private `@proteus/database` ID import.
- **Migration:** `<timestamp>_product_<name>` in `packages/database/prisma/schema/migrations/` (the shared history). Hand-author the FK `ALTER TABLE "<t>" ADD CONSTRAINT "<t>_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE;` — `prisma migrate diff` does not emit it for a relation-less model.
- **Repository:** lives here in `apps/web/` (or a product package), built on **`@proteus/database/product`** — `import { newId, withProductTenantDb } from "@proteus/database/product"`. Never the base client, `tenantScopeExtension`, or other `@proteus/database` internals (lint-enforced via `eslint.restricted-imports.mjs`). Inject `tenantId` into every `where` / `data`; no method takes a `tenantId`; mutations via `updateMany` / `deleteMany` with `{ id, tenantId }`.
- **Tests:** every product tenant-owned model ships its own negative cross-tenant test (ADR-011 §14).

ADR-018 is an **explicitly transitional bridge** with v2 exit criteria (§9); its single shared migration history is a known pressure point and an input to `ARCHITECTURE.md` §18.2 (Derived Product Foundation Updates — strategy accepted in ADR-032, not implemented or validated; there is no update/sync tooling for an already-derived product).

## Tests for a product feature

- Every protected product action: an enforcement test (unauthenticated actor; invalid membership; a resource in another tenant) — root `AGENTS.md` `## Testing`.
- Every tenant-owned product model / repository: a negative cross-tenant isolation test.
- Keep checks scoped (root `AGENTS.md` `## Resource-Constrained Environment`): `tsc --noEmit` / `eslint` / `node --test` on the touched package or file — not repo-wide.

## Product identity

`proteus.source.json` (repo root, committed) records `projectName` / `projectSlug` and the `proteusCommit` / `proteusRelease` this product was created from. `package.json` `name` is the product. After `proteus install`, `.proteus/instance.json` (gitignored) adds runtime provenance; `pnpm proteus doctor` cross-checks them.
