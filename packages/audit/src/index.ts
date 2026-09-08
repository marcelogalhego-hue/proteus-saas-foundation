/**
 * Proteus Audit — SAFE entrypoint (`@proteus/audit`). ADR-013.
 *
 * Durable, append-only accountability history: WHO did WHAT to WHICH RESOURCE
 * inside WHICH TENANT, WHEN, with WHAT OUTCOME (+ optional correlation).
 *
 * This barrel is plain data contracts, constants, pure validators, and error
 * classes only — no `server-only`, no database, no Better Auth, no Prisma type.
 * The recording / querying functions are `@proteus/audit/server`.
 *
 * Audit v1 is NOT: an event bus / outbox / queue / event sourcing / CQRS /
 * SIEM / analytics / distributed tracing / legal archive, and NOT
 * cryptographically tamper-proof (append-only BY API CONTRACT only). A
 * Domain-Events / Outbox foundation is a separate future capability.
 */

export {
  AUDIT_OUTCOMES,
  AUDIT_ACTOR_TYPES,
  AUDIT_DURABILITY,
  AUDIT_METADATA_LIMITS,
  type AuditOutcome,
  type AuditActorType,
  type AuditDurability,
} from "./constants.js";

export { AuditError, AuditMetadataError } from "./errors.js";

export {
  EVENT_NAME_PATTERN,
  PROTEUS_EVENT_NAMESPACE,
  PROTEUS_EVENTS,
  isValidEventName,
  assertValidEventName,
  eventNamespace,
} from "./event-names.js";

export { assertSafeAuditMetadata, isProhibitedMetadataKey } from "./metadata.js";

export {
  PROTEUS_AUDIT_PERMISSIONS,
  PROTEUS_AUDIT_PERMISSION_IDS,
  type AuditPermissionDescriptor,
} from "./permissions.js";

export type {
  AuditMetadata,
  AuditEventFields,
  RecordAuditEventInput,
  TransactionAuditEventInput,
  TxAuditEventInput,
  RecordSystemAuditEventInput,
  AuditEventView,
  SystemAuditEventView,
  AuditQueryFilter,
  AuditPage,
  AuditQueryResult,
  SystemAuditQueryFilter,
  SystemAuditQueryResult,
  RecordAuditEventResult,
} from "./types.js";
