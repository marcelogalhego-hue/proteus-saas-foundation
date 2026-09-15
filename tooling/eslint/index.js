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
 *  - `@proteus/database/directory`     — only `packages/directory` (the Tenant
 *                                        Member Directory read seam: `User`
 *                                        rows filtered by an ACTIVE
 *                                        `TenantMembership`, safe display
 *                                        fields only) (ADR-006, ADR-023).
 *  - `@proteus/database/invites`       — only `packages/invites` (the TenantInvite
 *                                        TenantContext-bound repository + the
 *                                        pre-membership control-plane token
 *                                        resolution / acceptance) (ADR-006,
 *                                        ADR-015).
 *  - `@proteus/database/installation-readiness` — only `packages/auth` and
 *                                        `packages/invites` (the Platform
 *                                        Admin Bootstrap Gate's readiness
 *                                        predicate: `getInstallationReadiness`
 *                                        / `assertUserProvisioningAllowed`)
 *                                        (ADR-006, ADR-027).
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
 *  - `@proteus/database/product-test-support` — TEST-ONLY (ADR-021). Blocked
 *                                        everywhere by this shared config,
 *                                        including `apps/web` (its own
 *                                        `eslint.restricted-imports.mjs` bans
 *                                        it too, same as `/test-support`). A
 *                                        product-owned package must allow it
 *                                        ONLY for its own test files — use
 *                                        `PRODUCT_TEST_RESTRICTED_IMPORT_PATTERNS`
 *                                        (below) for a `files: ["**\/*.test.*"]`
 *                                        override, never a package-wide "off".
 *                                        Its production files keep the same
 *                                        patterns `apps/web` uses (allow only
 *                                        `/product`).
 *  - `@proteus/audit/product-test-support` — TEST-ONLY (ADR-022, extending
 *                                        ADR-021). Same treatment as
 *                                        `@proteus/database/product-test-support`
 *                                        above: blocked everywhere by this
 *                                        shared config and in `apps/web`;
 *                                        a product-owned package allows it
 *                                        only for its test files via
 *                                        `PRODUCT_TEST_RESTRICTED_IMPORT_PATTERNS`.
 *                                        Converts an ADR-021 fixture into a
 *                                        real `@proteus/tenancy` `TenantContext`
 *                                        for exercising `withAuditTransaction`.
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
            group: ["@proteus/database/directory"],
            message:
              "@proteus/database/directory is a private entrypoint for packages/directory only (ADR-006, ADR-023). Application code must go through @proteus/directory/server's listTenantMembers()/getTenantMember() so it cannot bypass the safe-display-field boundary by querying User/TenantMembership directly.",
          },
          {
            group: ["@proteus/database/invites"],
            message:
              "@proteus/database/invites is a private entrypoint for packages/invites only (ADR-006, ADR-015). Application code must go through @proteus/invites/server's createInviteService() so it cannot bypass token hashing, the verified-email identity gate, OWNER-role protection, the derived-expiry / single-use lifecycle, or the atomic acceptance transaction by writing TenantInvite / TenantMembership / RoleAssignment rows directly.",
          },
          {
            group: ["@proteus/database/installation-readiness"],
            message:
              "@proteus/database/installation-readiness is a private entrypoint for packages/auth and packages/invites only (ADR-006, ADR-027). It is the Platform Admin Bootstrap Gate's readiness predicate; other Foundation code has no reason to check it directly.",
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
            group: ["@proteus/database/product-test-support"],
            message:
              "@proteus/database/product-test-support is a TEST-ONLY entrypoint (ADR-021) — never import it from shipping/production code, including production code in a product-owned package. A product's own eslint config must allow it only for its test files (see PRODUCT_TEST_RESTRICTED_IMPORT_PATTERNS).",
          },
          {
            group: ["@proteus/audit/product-test-support"],
            message:
              "@proteus/audit/product-test-support is a TEST-ONLY entrypoint (ADR-022) — never import it from shipping/production code, including production code in a product-owned package. A product's own eslint config must allow it only for its test files (see PRODUCT_TEST_RESTRICTED_IMPORT_PATTERNS).",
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

/**
 * The pattern list for a product-owned package's TEST files ONLY (ADR-021,
 * extended by ADR-022) — e.g. `product/<name>/eslint.config.js`'s
 * `files: ["**\/*.test.*"]` override. Identical to `RESTRICTED_IMPORT_PATTERNS`
 * minus the three consuming-product seams a product test legitimately uses:
 * the ADR-018 persistence seam (`@proteus/database/product`), the ADR-021
 * cross-tenant test-support seam (`@proteus/database/product-test-support`),
 * and the ADR-022 test-only audit-context adapter
 * (`@proteus/audit/product-test-support`).
 *
 * A product's PRODUCTION files must NOT use this list — they get
 * `RESTRICTED_IMPORT_PATTERNS` minus only `@proteus/database/product`
 * (mirroring `apps/web`'s `APP_RESTRICTED_IMPORT_PATTERNS`), so both
 * test-support seams stay blocked outside test files even though
 * `@proteus/database/product` lives alongside one of them in the same
 * package.
 */
export const PRODUCT_TEST_RESTRICTED_IMPORT_PATTERNS = RESTRICTED_IMPORT_PATTERNS.filter(
  (p) =>
    !p.group.includes("@proteus/database/product") &&
    !p.group.includes("@proteus/database/product-test-support") &&
    !p.group.includes("@proteus/audit/product-test-support"),
);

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
