// apps/web database import boundary (ADR-006 / ADR-018).
//
// `apps/web` is not governed by `@proteus/eslint-config`, so it does not
// inherit the shared Foundation `no-restricted-imports` bans. This list is the
// apps/web-appropriate equivalent: every `@proteus/database/*` INTERNAL subpath
// (+ `@prisma/client`, `pg`, `better-auth`) is blocked, but the PUBLIC
// consuming-product persistence seam `@proteus/database/product` (ADR-018) and
// the public `@proteus/database` entrypoint are NOT — application composition
// legitimately owns those.
//
// Keep in sync with `tooling/eslint/index.js`'s `RESTRICTED_IMPORT_PATTERNS`
// (minus `@proteus/database/product`). `apps/web/test/database-import-boundary.test.mjs`
// exercises this list.

export const APP_RESTRICTED_IMPORT_PATTERNS = [
  {
    group: ["better-auth", "better-auth/*", "@better-auth/*"],
    message:
      "Import from @proteus/auth (or @proteus/auth/server, @proteus/auth/client) instead of better-auth directly — see ADR-004.",
  },
  {
    group: ["@prisma/client", "@prisma/client/*", ".prisma/client", ".prisma/client/*"],
    message:
      "Never import the Prisma client directly (ADR-006). For product persistence use @proteus/database/product's withProductTenantDb; otherwise go through the owning @proteus/* package.",
  },
  {
    group: ["pg", "pg/*"],
    message:
      "The `pg` driver is operator/installer tooling only (ADR-016) and must never be an apps/web dependency.",
  },
  {
    group: ["@proteus/database/auth-adapter"],
    message: "@proteus/database/auth-adapter is a private entrypoint for packages/auth only (ADR-004).",
  },
  {
    group: ["@proteus/database/tenancy"],
    message:
      "@proteus/database/tenancy is a private entrypoint for packages/tenancy only (ADR-006, ADR-011). Use @proteus/tenancy's resolver.",
  },
  {
    group: ["@proteus/database/system"],
    message:
      "@proteus/database/system (SystemDataAccess) is a private system/bootstrap entrypoint (ADR-006, ADR-011, ADR-012, ADR-013). apps/web never performs a cross-tenant/system operation directly.",
  },
  {
    group: ["@proteus/database/access"],
    message:
      "@proteus/database/access is a private entrypoint for packages/access only (ADR-006, ADR-012). Go through @proteus/access's authorize()/requirePermission()/admin API.",
  },
  {
    group: ["@proteus/database/audit"],
    message:
      "@proteus/database/audit is a private entrypoint for packages/audit only (ADR-006, ADR-013). Go through @proteus/audit/server (recordAuditEvent / withAuditTransaction / queryAuditEvents).",
  },
  {
    group: ["@proteus/database/files"],
    message:
      "@proteus/database/files is a private entrypoint for packages/files only (ADR-006, ADR-014). Go through @proteus/files/server's createFilesService().",
  },
  {
    group: ["@proteus/database/invites"],
    message:
      "@proteus/database/invites is a private entrypoint for packages/invites only (ADR-006, ADR-015). Go through @proteus/invites/server's createInviteService().",
  },
  {
    group: ["@proteus/database/directory"],
    message:
      "@proteus/database/directory is a private entrypoint for packages/directory only (ADR-006, ADR-023). Go through @proteus/directory/server's listTenantMembers()/getTenantMember().",
  },
  {
    group: ["@proteus/database/installation-readiness"],
    message:
      "@proteus/database/installation-readiness is a private entrypoint for packages/auth and packages/invites only (ADR-006, ADR-027). apps/web never checks installation readiness directly.",
  },
  {
    group: ["@proteus/database/installer"],
    message:
      "@proteus/database/installer is a private operator-CLI entrypoint (ADR-006, ADR-016). It has no place in apps/web.",
  },
  {
    group: ["@proteus/database/test-support"],
    message:
      "@proteus/database/test-support is a test-only entrypoint — never import it from shipping code.",
  },
  {
    group: ["@proteus/database/product-test-support"],
    message:
      "@proteus/database/product-test-support is a test-only entrypoint (ADR-021) — never import it from shipping code.",
  },
  {
    group: ["@proteus/audit/product-test-support"],
    message:
      "@proteus/audit/product-test-support is a test-only entrypoint (ADR-022) — never import it from shipping code.",
  },
];
