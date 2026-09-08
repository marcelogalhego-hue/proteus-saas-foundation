/**
 * Audit fault types (ADR-013). These are programming / input faults — NOT a
 * business outcome. They surface so the caller fixes the call site; they are
 * never silently swallowed (except a `best_effort` persistence failure, which
 * is caught and logged as `audit.persist.failed`).
 */

export class AuditError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AuditError";
  }
}

/**
 * Thrown when `metadata` violates the sanitizer: too large, too deep, a string
 * value too long, not JSON-serializable, a prohibited key, or a malformed
 * `changes` block. The metadata itself is NEVER included in the message.
 */
export class AuditMetadataError extends AuditError {
  constructor(
    message: string,
    readonly key?: string,
  ) {
    super(message);
    this.name = "AuditMetadataError";
  }
}
