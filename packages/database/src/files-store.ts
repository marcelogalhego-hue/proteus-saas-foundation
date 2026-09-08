/**
 * INTERNAL subpath `@proteus/database/files` (ADR-014 §36).
 *
 * The `StoredFile` persistence contract for `@proteus/files` ONLY — lint
 * (`no-restricted-imports`) forbids any other package or app from importing it,
 * exactly like `@proteus/database/access` / `@proteus/database/audit`.
 *
 * Rationale: normal product / application code must not create or mutate a
 * `StoredFile` row directly and thereby bypass `@proteus/files`'s server-side
 * upload policy, server-generated storage keys, streamed hashing, and
 * PENDING -> READY lifecycle / compensation.
 *
 * `@proteus/database` never imports `@proteus/files` — the dependency direction
 * is strictly `files -> database` (acyclic, ADR-001).
 *
 * No `import "server-only"`: consumed only by `@proteus/files` (itself
 * server-only) and this package's tests.
 */

export {
  createStoredFileRepository,
  encodeStoredFileCursor,
  type StoredFileRepository,
  type StoredFileRow,
  type StoredFileStatusValue,
  type StoredFileOriginValue,
  type InsertPendingInput,
  type MarkReadyInput,
  type StoredFileListFilter,
  type StoredFileListPage,
  type StoredFileListResult,
} from "./files-repositories.js";

export { newId } from "./id.js";

export {
  type TenantScope,
  assertTenantScope,
  isTenantScope,
  ForgedTenantScopeError,
} from "./tenant-scope.js";
