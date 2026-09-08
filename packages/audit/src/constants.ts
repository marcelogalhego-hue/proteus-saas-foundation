/**
 * Audit vocabulary constants (ADR-013 §8, §22).
 */

export const AUDIT_OUTCOMES = Object.freeze(["SUCCESS", "FAILURE", "DENIED"] as const);
export type AuditOutcome = (typeof AUDIT_OUTCOMES)[number];

export const AUDIT_ACTOR_TYPES = Object.freeze(["USER", "SERVICE"] as const);
export type AuditActorType = (typeof AUDIT_ACTOR_TYPES)[number];

export const AUDIT_DURABILITY = Object.freeze(["required", "best_effort"] as const);
export type AuditDurability = (typeof AUDIT_DURABILITY)[number];

/** Serialized-JSON limits enforced by the metadata sanitizer (ADR-013 §6). */
export const AUDIT_METADATA_LIMITS = Object.freeze({
  maxSerializedBytes: 4096,
  maxDepth: 2,
  maxStringLength: 1024,
});
