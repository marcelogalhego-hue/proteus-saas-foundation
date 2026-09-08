import "server-only";

/**
 * Proteus Files — SERVER entrypoint (`@proteus/files/server`). ADR-014.
 *
 * Upload / download / delete / reconcile — all server-side, all through a
 * `TenantScope`. The `import "server-only"` above fails a client-bundle import;
 * the individual `src/server/*` modules deliberately avoid a transitive
 * `server-only` import so `node:test` can load them directly (same split as
 * `@proteus/tenancy` / `@proteus/access` / `@proteus/audit`).
 *
 * Dependency direction (ADR-014 §37): `files -> { config (runtime),
 * database (runtime, via @proteus/database/files), tenancy (type-only),
 * server-only }`. `database`, `config`, `tenancy`, `access`, `audit` never
 * import `files`. There is no `@proteus/access` / `@proteus/audit` import here —
 * the application composes `requirePermission(<product permission>)` and any
 * durable domain audit event around a Files call.
 */

export {
  createFilesService,
  type FilesService,
  type FilesServiceDeps,
  type BeginUploadInput,
  type FinishUploadInput,
  type PutGeneratedInput,
} from "./service.js";

export { createLocalStorageProvider } from "./local-provider.js";

export {
  getStorageProvider,
  resetStorageProviderForTest,
} from "./provider-registry.js";
