/**
 * Proteus Invites — SAFE entrypoint (`@proteus/invites`). ADR-015.
 *
 * Plain data contracts, constants, pure helpers, and one error class only — no
 * `server-only`, no database, no `node:crypto`, no Better Auth. Safe to import
 * from anywhere (including a client bundle for typing). Every invite OPERATION
 * runs server-side via `@proteus/invites/server`.
 *
 * Invites v1 is a Proteus-owned, tenant-scoped capability. It is NOT a Better
 * Auth Organization-plugin invitation (ADR-015 refines ADR-004): a tenant
 * invitation creates Proteus-owned `TenantMembership` + `RoleAssignment` state.
 * Organizations are NOT involved. Better Auth authenticates; Proteus authorizes.
 *
 * NOT included: bulk / CSV invites, email-domain allowlists, approval
 * workflows, Organizations, guest / time-limited memberships, OWNER invitation
 * or owner transfer, seat billing, invitation analytics, async / queued
 * delivery or retries, SCIM / directory sync / SSO provisioning, a general
 * rate-limit platform, a reference acceptance UI — see ADR-015.
 */

export { INVITE_REASONS, InviteError, isInviteReason, type InviteReason } from "./reasons.js";

export {
  normalizeInviteEmail,
  inviteEmailOriginal,
  emailsMatch,
  looksLikeEmail,
} from "./email.js";

export {
  PROTEUS_INVITE_PERMISSIONS,
  PROTEUS_INVITE_PERMISSION_IDS,
  PROTEUS_INVITE_WRITE,
  PROTEUS_INVITE_READ,
  type InvitePermissionDescriptor,
} from "./permissions.js";

export {
  INVITE_MAIL_MESSAGES,
  buildInviteEmailContent,
  type BuildInviteEmailContentInput,
} from "./mail-content.js";

export type {
  TenantInviteStatus,
  TenantInviteView,
  CreateInviteInput,
  InviteListFilter,
  InviteListPage,
  InviteListResult,
  CreatedInvite,
  ResolvedInvite,
  InviteAcceptance,
  InviteEmailContent,
} from "./types.js";
