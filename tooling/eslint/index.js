import js from "@eslint/js";
import tseslint from "typescript-eslint";

/**
 * Cross-package import guardrails, restrictive by default. Each owning package
 * turns `no-restricted-imports` back off in its own `eslint.config.js`:
 *
 *  - `better-auth` / `@better-auth/*`  — only `packages/auth` (ADR-004).
 *  - `@prisma/client`                  — only `packages/database` (ADR-006).
 *  - `@proteus/database/auth-adapter`  — only `packages/auth` (bare PrismaClient
 *                                        for the Better Auth adapter).
 *  - `@proteus/database/tenancy`       — only `packages/tenancy` (the tenancy
 *                                        runtime: TenantScope minting,
 *                                        control-plane reads, audit) (ADR-011).
 *  - `@proteus/database/system`        — only `packages/tenancy` + `packages/access`
 *                                        + `packages/audit` (SystemDataAccess /
 *                                        SystemOperationContext) (ADR-006, ADR-011,
 *                                        ADR-012, ADR-013).
 *  - `@proteus/database/access`        — only `packages/access` (the Access/RBAC
 *                                        persistence: TenantContext-bound repos,
 *                                        permission catalog) (ADR-006, ADR-012).
 *  - `@proteus/database/audit`         — only `packages/audit` (the durable
 *                                        PostgreSQL audit store: TenantContext-bound
 *                                        writer/reader, SystemAuditEvent) (ADR-006,
 *                                        ADR-013). NOT `src/audit.ts` (the stdout sink).
 *  - `@proteus/database/files`         — only `packages/files` (the StoredFile
 *                                        TenantContext-bound repository) (ADR-006,
 *                                        ADR-014).
 *  - `@proteus/database/invites`       — only `packages/invites` (the TenantInvite
 *                                        TenantContext-bound repository + the
 *                                        pre-membership control-plane token
 *                                        resolution / acceptance) (ADR-006,
 *                                        ADR-015).
 *  - `@proteus/database/installer`     — only `tooling/installer` (narrow
 *                                        system/bootstrap wrappers +
 *                                        read-only probes for the operator CLI;
 *                                        NO PG admin DDL here) (ADR-006, ADR-016).
 *  - `@proteus/database/product`       — the INVERSE of the above: the PUBLIC
 *                                        consuming-product persistence seam
 *                                        (ADR-018). Blocked in every Foundation
 *                                        package + tooling by this shared
 *                                        config; ALLOWED in `apps/web` (not
 *                                        governed by this config) and in
 *                                        product-owned packages (each opts in
 *                                        via its own `eslint.config.js`, same
 *                                        as an owning package un-bans its one
 *                                        internal subpath). Foundation code
 *                                        must use its own
 *                                        `@proteus/database/<subpath>` or
 *                                        `SystemDataAccess`, never this seam.
 *  - `pg`                              — only `tooling/installer` (PostgreSQL
 *                                        admin role/db creation + connectivity
 *                                        probes; operator tooling, never a
 *                                        runtime app dependency) (ADR-016).
 *
 * Apps and every other package consume tenant-owned data only through a
 * `TenantContext`-scoped repository from `@proteus/database`, and resolve a
 * `TenantContext` only through `@proteus/tenancy` — never these internals.
 */
/**
 * The `no-restricted-imports` `patterns` list, exported so the boundary can be
 * exercised directly (`tooling/eslint/test/import-boundary.test.mjs`).
 */
export const RESTRICTED_IMPORT_PATTERNS = [
          {
            group: ["better-auth", "better-auth/*", "@better-auth/*"],
            message:
              "Import from @proteus/auth instead of better-auth directly (ADR-004: Better Auth authenticates, packages/auth is the only boundary).",
          },
          {
            group: ["@prisma/client", "@prisma/client/*", ".prisma/client", ".prisma/client/*"],
            message:
              "Never import the Prisma client directly (ADR-006). Use a TenantContext-scoped repository from @proteus/database, or SystemDataAccess for a sanctioned cross-tenant operation.",
          },
          {
            group: ["@proteus/database/auth-adapter"],
            message:
              "@proteus/database/auth-adapter is a private entrypoint for packages/auth only (ADR-004).",
          },
          {
            group: ["@proteus/database/tenancy"],
            message:
              "@proteus/database/tenancy is a private entrypoint for packages/tenancy only (ADR-006, ADR-011). Feature code uses @proteus/tenancy's resolver and @proteus/database's scoped repositories.",
          },
          {
            group: ["@proteus/database/system"],
            message:
              "@proteus/database/system is a private entrypoint for packages/tenancy, packages/access and packages/audit only (ADR-006, ADR-011, ADR-012, ADR-013). It is the sanctioned system/bootstrap path; feature code never touches it.",
          },
          {
            group: ["@proteus/database/access"],
            message:
              "@proteus/database/access is a private entrypoint for packages/access only (ADR-006, ADR-012). Application code must go through @proteus/access's authorize()/admin API so it cannot bypass permission checks by writing RoleAssignments directly.",
          },
          {
            group: ["@proteus/database/audit"],
            message:
              "@proteus/database/audit is a private entrypoint for packages/audit only (ADR-006, ADR-013). Application code must go through @proteus/audit's recordAuditEvent()/withAuditTransaction()/queryAuditEvents() so it cannot bypass the metadata sanitizer, actor-from-context rule, or durability semantics by writing AuditEvent rows directly. (Not to be confused with @proteus/database's src/audit.ts stdout sink.)",
          },
          {
            group: ["@proteus/database/files"],
            message:
              "@proteus/database/files is a private entrypoint for packages/files only (ADR-006, ADR-014). Application code must go through @proteus/files's createFilesService() so it cannot bypass the server-generated storage keys, upload policy, streamed hashing, or PENDING -> READY lifecycle by writing StoredFile rows directly.",
          },
          {
            group: ["@proteus/database/invites"],
            message:
              "@proteus/database/invites is a private entrypoint for packages/invites only (ADR-006, ADR-015). Application code must go through @proteus/invites/server's createInviteService() so it cannot bypass token hashing, the verified-email identity gate, OWNER-role protection, the derived-expiry / single-use lifecycle, or the atomic acceptance transaction by writing TenantInvite / TenantMembership / RoleAssignment rows directly.",
          },
          {
            group: ["@proteus/database/installer"],
            message:
              "@proteus/database/installer is a private entrypoint for tooling/installer only (ADR-006, ADR-016). It exposes narrow system/bootstrap wrappers and read-only probes for the operator CLI; application code has no reason to use it.",
          },
          {
            group: ["@proteus/database/product"],
            message:
              "@proteus/database/product is the PUBLIC consuming-product persistence seam (ADR-018) — for apps/web and product-owned packages only. A Foundation package or tooling must use its own @proteus/database/<subpath> boundary, or SystemDataAccess for a sanctioned cross-tenant operation, not this seam.",
          },
          {
            group: ["pg", "pg/*"],
            message:
              "The `pg` PostgreSQL driver is only for tooling/installer (ADR-016) — operator-time database admin (CREATE ROLE / CREATE DATABASE) and connectivity probes. Application data access goes through @proteus/database. `pg` must never become a runtime dependency of apps/web or any feature package.",
          },
          {
            group: ["@proteus/database/test-support"],
            message:
              "@proteus/database/test-support is a test-only entrypoint. It must never be imported by shipping code — only by *.test.* files inside packages/database and packages/tenancy.",
          },
];

const noRestrictedInternalImports = {
  rules: {
    "no-restricted-imports": ["error", { patterns: RESTRICTED_IMPORT_PATTERNS }],
  },
};

export default tseslint.config(
  js.configs.recommended,
  ...tseslint.configs.recommended,
  noRestrictedInternalImports,
  {
    ignores: ["dist/**", "node_modules/**"],
  },
);
