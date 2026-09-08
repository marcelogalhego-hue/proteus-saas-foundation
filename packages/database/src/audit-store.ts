/**
 * INTERNAL subpath `@proteus/database/audit` — the DURABLE PostgreSQL audit
 * store (ADR-013 §25, §26).
 *
 * NOT to be confused with `src/audit.ts` (`emitAuditEvent`), which is the
 * operational structured stdout sink for security / operational logging and is
 * unchanged. This barrel is durable, queryable, PostgreSQL-backed audit
 * history.
 *
 * Lint (`no-restricted-imports`) restricts this subpath to `@proteus/audit`
 * ONLY — normal product / application code must not write `AuditEvent` /
 * `SystemAuditEvent` directly and bypass `@proteus/audit`'s validation,
 * sanitizer, actor-from-context rule, and durability semantics.
 *
 * `@proteus/database` never imports `@proteus/audit` — the dependency direction
 * is strictly `audit -> database` (acyclic, ADR-001).
 *
 * No `import "server-only"`: consumed only by `@proteus/audit` (itself
 * server-only) and this package's tests.
 */

export {
  createAuditWriter,
  createAuditReader,
  withAuditTransaction,
  assertMetadataWithinDbLimits,
  encodeAuditCursor,
  type AuditWriter,
  type AuditReader,
  type AuditTxRecorder,
  type AuditWriteInput,
  type AuditEventView,
  type AuditQueryFilter,
  type AuditPage,
  type AuditQueryResult,
  type AuditOutcomeValue,
  type AuditActorTypeValue,
} from "./audit-repositories.js";

export {
  recordSystemAuditEvent,
  recordSystemAuditEventTx,
  listSystemAuditEvents,
  type SystemAuditWriteInput,
  type SystemAuditEventView,
  type SystemAuditQueryFilter,
  type SystemAuditPage,
  type SystemAuditQueryResult,
} from "./audit-control-plane.js";

// Operational structured sink — for `@proteus/audit`'s `best_effort`
// `audit.persist.failed` line (NOT the durable store).
export { emitAuditEvent, type AuditEvent as StructuredAuditLogEvent } from "./audit.js";

export {
  type TenantScope,
  assertTenantScope,
  isTenantScope,
  ForgedTenantScopeError,
} from "./tenant-scope.js";
