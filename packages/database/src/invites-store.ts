/**
 * INTERNAL subpath `@proteus/database/invites` (ADR-015 §14).
 *
 * The `TenantInvite` persistence contract for `@proteus/invites` ONLY — lint
 * (`no-restricted-imports`) forbids any other package or app from importing it,
 * exactly like `@proteus/database/access` / `@proteus/database/audit` /
 * `@proteus/database/files`.
 *
 * Rationale: normal product / application code must not create or mutate a
 * `TenantInvite` row directly and thereby bypass `@proteus/invites`'s token
 * generation + hashing, the verified-email identity gate, OWNER-role protection,
 * the derived-expiry / single-use lifecycle, and the atomic acceptance
 * transaction.
 *
 * `@proteus/database` never imports `@proteus/invites` — the dependency
 * direction is strictly `invites -> database` (acyclic, ADR-001).
 *
 * No `import "server-only"`: consumed only by `@proteus/invites` (itself
 * server-only) and this package's tests.
 */

export {
  createTenantInviteRepository,
  resolveInviteByTokenHash,
  acceptTenantInviteTx,
  declineTenantInviteTx,
  expireStaleInviteTokensTx,
  encodeTenantInviteCursor,
  InviteRoleNotAssignableError,
  InviteNotAcceptableError,
  InviteNotDeclinableError,
  type TenantInviteRepository,
  type TenantInviteRow,
  type TenantInviteStatusValue,
  type InviteCandidate,
  type CreateTenantInviteInput,
  type TenantInviteListFilter,
  type TenantInviteListPage,
  type TenantInviteListResult,
  type InviteAcceptanceResult,
  type AcceptTenantInviteInput,
  type DeclineTenantInviteInput,
} from "./invites-repositories.js";

export { newId } from "./id.js";

export { SingleTenantScopeViolationError } from "./user-access-control-plane.js";

export {
  type TenantScope,
  assertTenantScope,
  isTenantScope,
  ForgedTenantScopeError,
} from "./tenant-scope.js";
