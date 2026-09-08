import "server-only";

/**
 * Proteus Audit — SERVER entrypoint (`@proteus/audit/server`). ADR-013.
 *
 * Everything here records or reads durable audit history and must run only on
 * the server. The `import "server-only"` above fails a client-bundle import;
 * the individual `src/server/*` modules deliberately avoid a transitive
 * `server-only` import so `node:test` can load them directly (same split as
 * `@proteus/tenancy` / `@proteus/access`).
 *
 * Dependency direction (ADR-013 §25): `audit -> { database (runtime, via
 * @proteus/database/audit and /system), auth (type-only), tenancy (type-only),
 * server-only }`. `database`, `auth`, `tenancy`, `access` never import `audit`.
 * Audit reads are NOT self-gated — application code calls
 * `requirePermission("proteus.audit.read")` first (ADR-013 §15).
 */

export { recordAuditEvent, recordAuditEventTx } from "./record.js";
export { withAuditTransaction, type TransactionAuditRecorder } from "./transaction.js";
export { queryAuditEvents } from "./query.js";
export { recordSystemAuditEvent, querySystemAuditEvents } from "./system.js";
