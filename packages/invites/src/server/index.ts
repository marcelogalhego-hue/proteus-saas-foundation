import "server-only";

/**
 * Proteus Invites — SERVER entrypoint (`@proteus/invites/server`). ADR-015.
 *
 * Everything here creates, resolves, or acts on invites and must run only on
 * the server. The `import "server-only"` above fails a client-bundle import;
 * the individual `src/server/*` modules deliberately avoid a transitive
 * `server-only` import so `node:test` can load them directly (same split as
 * `@proteus/tenancy` / `@proteus/access` / `@proteus/audit` / `@proteus/files`).
 *
 * Dependency direction (ADR-015 §12, §13, §23): `invites -> { database (runtime,
 * via @proteus/database/invites), config (runtime, dynamically imported —
 * server-only getInviteEnv()), auth (TYPE-ONLY — AuthenticatedActor), tenancy
 * (TYPE-ONLY — TenantContext), server-only }`. `invites` imports NEITHER
 * `@proteus/access` NOR `@proteus/audit` NOR `@proteus/mail`. Nothing imports
 * `invites`.
 */

export {
  createInviteService,
  type InviteService,
  type InviteServiceDeps,
} from "./service.js";

export {
  generateInviteToken,
  hashInviteToken,
  inviteHashesEqual,
  INVITE_TOKEN_BYTES,
} from "./token.js";
