import "server-only";

/**
 * Proteus Directory — SERVER entrypoint (`@proteus/directory/server`). ADR-023.
 *
 * Everything here reads Tenant membership + User identity and must run only
 * on the server. The `import "server-only"` above fails a client-bundle
 * import; `./query.js` deliberately avoids a transitive `server-only` import
 * so `node:test` can load it directly (same split as `@proteus/tenancy` /
 * `@proteus/access` / `@proteus/audit`).
 *
 * Dependency direction (ADR-023, ADR-001): `directory -> { database (runtime,
 * via @proteus/database/directory), tenancy (type-only), server-only }`.
 * `database` and `tenancy` never import `directory`. Directory reads are NOT
 * self-gated — application code calls `requirePermission("proteus.directory.read")`
 * first.
 */

export { listTenantMembers, getTenantMember } from "./query.js";
