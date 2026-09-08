import { v7 as generateUuidV7, validate as isUuid, version as uuidVersion } from "uuid";

/**
 * The single centralized identifier generator for Proteus-owned entities
 * (ADR-007). Every Proteus-owned UUID is minted here — never `autoincrement()`,
 * never ad-hoc `cuid()`/`uuid()` v4, never `PostgreSQL uuidv7()` as the normal
 * path (a column DEFAULT would create a second, divergent generation site).
 *
 * UUIDv7 (RFC 9562): opaque and non-enumerable like v4, but time-ordered, so
 * it also gives good B-tree index locality, and it can be generated in the
 * application before persistence (outbox / event patterns).
 *
 * Stored in a native PostgreSQL `uuid` column (`@db.Uuid`), represented as a
 * lowercase canonical string in TypeScript contracts.
 *
 * Better-Auth-owned tables keep their own adapter-supported `String` id format
 * and are never routed through this generator (ADR-007).
 *
 * No `import "server-only"` here: this module has no client, no secret, and no
 * side effect, and the isolation-layer test suite imports it directly under
 * `node --test`. The client-bundle guarantee is enforced on `@proteus/database`'s
 * public entrypoints and by lint on the internal subpaths.
 */

/** Mint a new Proteus-owned identifier (UUIDv7, canonical lowercase string). */
export function newId(): string {
  return generateUuidV7();
}

/** True iff `value` is a syntactically valid UUID (any version). */
export function isValidUuid(value: string): boolean {
  return isUuid(value);
}

/** True iff `value` is a syntactically valid UUIDv7 specifically. */
export function isValidUuidV7(value: string): boolean {
  return isUuid(value) && uuidVersion(value) === 7;
}
