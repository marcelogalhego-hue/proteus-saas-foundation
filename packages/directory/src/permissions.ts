/**
 * Directory permission vocabulary (ADR-023). Proteus defines EXACTLY ONE
 * directory permission in v1: `proteus.directory.read`. Listing / resolving
 * tenant member directory entries is permission-gated and default-deny; the
 * check is CALLER-ENFORCED (`requirePermission("proteus.directory.read")` in
 * application code, then `listTenantMembers(...)` / `getTenantMember(...)`) —
 * `@proteus/directory` never depends on `@proteus/access`.
 *
 * There is no write permission: this package exposes reads only.
 */

export interface DirectoryPermissionDescriptor {
  readonly id: string;
  readonly namespace: string;
  readonly description: string;
}

export const PROTEUS_DIRECTORY_PERMISSIONS: readonly DirectoryPermissionDescriptor[] = Object.freeze([
  {
    id: "proteus.directory.read",
    namespace: "proteus",
    description: "List and view tenant member directory entries (safe display identity only).",
  },
]);

export const PROTEUS_DIRECTORY_PERMISSION_IDS = Object.freeze(
  PROTEUS_DIRECTORY_PERMISSIONS.map((d) => d.id),
) as readonly string[];
