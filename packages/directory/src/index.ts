/**
 * Proteus Directory — SAFE entrypoint (`@proteus/directory`). ADR-023 (Tenant
 * Member Directory v1).
 *
 * A generic, Foundation-owned read seam: given an already-resolved
 * `TenantContext`, list the Users with ACTIVE membership in that tenant, or
 * resolve one such member by userId — returning only safe display identity
 * (`userId`, `name`, `email`). Never enumerates global Users or Users from
 * another tenant; never exposes Better Auth internals, RBAC/role details,
 * `TenantMembership` metadata, or any control-plane data.
 *
 * This barrel is plain data contracts + permission descriptors only — no
 * `server-only`, no database, no Better Auth. The read functions are
 * `@proteus/directory/server`.
 *
 * Directory v1 is NOT: a general user-search / people-picker across the whole
 * installation, a presence/online-status feature, or a profile-editing
 * surface. It has no write path.
 */

export {
  PROTEUS_DIRECTORY_PERMISSIONS,
  PROTEUS_DIRECTORY_PERMISSION_IDS,
  type DirectoryPermissionDescriptor,
} from "./permissions.js";

export type { TenantMemberSummary, TenantMemberPage, TenantMemberPageResult } from "./types.js";
