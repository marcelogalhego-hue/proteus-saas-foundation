<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

---

# apps/web — Product development (the Proteus application layer)

Read the root `AGENTS.md` → **"For Coding Agents: Start Here"** first. This file is the how-to for building a **product feature** here.

`apps/web` is a Next.js 16 App Router application and the layer where product / domain features live: routes under `app/`, server actions under `app/actions/`, UI under `components/`, and the wiring that composes the Proteus foundations. It depends on `@proteus/*` packages; those never depend on it.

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

### Permission check — `@proteus/access/server` (ADR-012)
```ts
import { requirePermission } from "@proteus/access/server";

await requirePermission({
  actor,                 // { userId } | AuthenticatedActor
  tenant: tenantContext, // the resolved TenantContext (field name is `tenant`)
  permission: "<yourproduct>.<resource>.<action>", // dotted; your namespace, never "proteus"
}); // throws AccessDeniedError on deny
```
Declare the permission in `proteus.registry.mjs` (`productPermissions`) at the repo root, then `pnpm proteus permissions:sync`. Default is deny; hiding a control in the UI is **not** a substitute for this call.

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
Compose `components/ui/*` (shadcn) and the existing shell / theme components. The single product theme preset and the "Powered by" footer are configured via `@proteus/config` env (`PROTEUS_THEME_PRESET`, `PROTEUS_POWERED_BY…`) — `docs/design/PROTEUS_DESIGN_SYSTEM.md`. Do not add a second component / CSS framework.

## Product persistence (tenant-owned data)

Proteus ships **no** consuming-product tenant-owned model yet, and the exact home for one — schema + migration + `TenantContext`-bound repository — is **not yet fixed by an ADR**. `packages/database` is the sole owner of `prisma/schema.prisma`, migrations, the `TenantScope` mint, and the UUIDv7 generator; ADR-011 §14 says the model belongs to the consuming product and MUST ship its own negative cross-tenant tests (two tenants; cross-tenant read/update/delete all fail).

When you introduce the first product model, treat the location as an architectural decision — raise it explicitly (an ADR or an ADR-011 amendment) rather than silently editing `packages/database`. Follow the canonical repository pattern in `packages/database/AGENTS.md`: a `TenantContext`-bound factory that injects `tenantId` into every `where` / `data`, no method taking a `tenantId`, mutations via `updateMany` / `deleteMany` with `{ id, tenantId }`.

## Tests for a product feature

- Every protected product action: an enforcement test (unauthenticated actor; invalid membership; a resource in another tenant) — root `AGENTS.md` `## Testing`.
- Every tenant-owned product model / repository: a negative cross-tenant isolation test.
- Keep checks scoped (root `AGENTS.md` `## Resource-Constrained Environment`): `tsc --noEmit` / `eslint` / `node --test` on the touched package or file — not repo-wide.

## Product identity

`proteus.source.json` (repo root, committed) records `projectName` / `projectSlug` and the `proteusCommit` / `proteusRelease` this product was created from. `package.json` `name` is the product. After `proteus install`, `.proteus/instance.json` (gitignored) adds runtime provenance; `pnpm proteus doctor` cross-checks them.
