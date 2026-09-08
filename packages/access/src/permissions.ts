import { AccessError } from "./errors.js";

/**
 * Permission representation (ADR-012 §4).
 *
 * The canonical identity of a permission is a single namespaced dotted string:
 *
 *     <namespace>.<resource...>.<action>
 *     proteus.access.role.write
 *     pilotapp.mission.close
 *
 * lowercase; each segment `[a-z0-9_]+`; at least 3 segments (namespace +
 * resource + action). The first segment is the namespace. `proteus` is reserved
 * for Proteus; every consuming product owns its own namespace.
 *
 * `@proteus/access` ships ONLY `PROTEUS_ACCESS_PERMISSIONS`. Consuming products
 * declare their own descriptor lists and compose them with
 * `buildPermissionRegistry([...])` — Proteus core never contains a product
 * permission (no `pilotapp.*` here).
 */

export interface PermissionDescriptor {
  /** The canonical dotted string. Also the `permission_definition` row id. */
  readonly id: string;
  /** First segment of `id`. Must match. */
  readonly namespace: string;
  /** Human description for the catalog / audit. */
  readonly description: string;
}

const SEGMENT = "[a-z0-9_]+";
const PERMISSION_PATTERN = new RegExp(`^${SEGMENT}(?:\\.${SEGMENT}){2,}$`);

/** True iff `value` is a syntactically valid canonical permission string. */
export function isValidPermissionId(value: string): boolean {
  return typeof value === "string" && PERMISSION_PATTERN.test(value);
}

export function permissionNamespace(id: string): string {
  return id.slice(0, id.indexOf("."));
}

/**
 * Normalize a permission input to its canonical string. Accepts the string
 * directly, or `{ namespace, resource, action }` (resource may itself be
 * dotted). Throws `AccessError("MALFORMED_PERMISSION")` on anything invalid.
 */
export function normalizePermission(
  input: string | { namespace: string; resource: string; action: string },
): string {
  const id =
    typeof input === "string"
      ? input
      : `${input.namespace}.${input.resource}.${input.action}`;
  if (!isValidPermissionId(id)) {
    throw new AccessError(
      "MALFORMED_PERMISSION",
      `"${id}" is not a valid permission id (expected <namespace>.<resource>.<action>, ` +
        `lowercase [a-z0-9_] segments, at least 3).`,
    );
  }
  return id;
}

/**
 * Proteus's own permission vocabulary — the Access management surface only
 * (ADR-012 §12). Minimal and stable:
 *
 *  - `proteus.access.role.write`       create roles; grant/revoke permissions to roles
 *  - `proteus.access.assignment.write` assign/unassign roles to users
 *
 * OWNER holds both via `grantsAllInTenant`. A consuming product may grant them
 * explicitly to a non-owner role (e.g. an `admin` role) when it chooses.
 */
export const PROTEUS_ACCESS_PERMISSIONS: readonly PermissionDescriptor[] = Object.freeze([
  {
    id: "proteus.access.role.write",
    namespace: "proteus",
    description: "Create tenant roles and change which permissions a role grants.",
  },
  {
    id: "proteus.access.assignment.write",
    namespace: "proteus",
    description: "Assign and unassign tenant roles to and from users.",
  },
]);

export const PROTEUS_ACCESS_PERMISSION_IDS = Object.freeze(
  PROTEUS_ACCESS_PERMISSIONS.map((d) => d.id),
) as readonly string[];

export interface PermissionRegistry {
  has(id: string): boolean;
  list(): readonly PermissionDescriptor[];
  ids(): readonly string[];
}

/**
 * Compose one or more descriptor lists (Proteus's + each consuming product's)
 * into an immutable registry. Rejects a malformed id, a duplicate id across
 * lists, and a descriptor whose `namespace` does not match its id's first
 * segment. This is the object `authorize()` consults and the input to the
 * persisted-catalog sync.
 */
export function buildPermissionRegistry(
  sources: ReadonlyArray<ReadonlyArray<PermissionDescriptor>>,
): PermissionRegistry {
  const byId = new Map<string, PermissionDescriptor>();
  for (const list of sources) {
    for (const d of list) {
      if (!isValidPermissionId(d.id)) {
        throw new AccessError("REGISTRY_MALFORMED_ID", `Permission id "${d.id}" is malformed.`);
      }
      if (permissionNamespace(d.id) !== d.namespace) {
        throw new AccessError(
          "REGISTRY_NAMESPACE_MISMATCH",
          `Permission "${d.id}" declares namespace "${d.namespace}" but its id starts with ` +
            `"${permissionNamespace(d.id)}".`,
        );
      }
      if (byId.has(d.id)) {
        throw new AccessError(
          "REGISTRY_DUPLICATE_ID",
          `Permission id "${d.id}" is registered more than once.`,
        );
      }
      byId.set(d.id, { id: d.id, namespace: d.namespace, description: d.description });
    }
  }
  const frozen = Object.freeze([...byId.values()]);
  return Object.freeze({
    has: (id: string) => byId.has(id),
    list: () => frozen,
    ids: () => Object.freeze(frozen.map((d) => d.id)),
  });
}
