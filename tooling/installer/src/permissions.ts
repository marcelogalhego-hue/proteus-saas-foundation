import { pathToFileURL } from "node:url";

import {
  buildPermissionRegistry,
  isValidPermissionId,
  PROTEUS_ACCESS_PERMISSIONS,
  type PermissionDescriptor,
} from "@proteus/access";
import { PROTEUS_AUDIT_PERMISSIONS } from "@proteus/audit";
import { PROTEUS_INVITE_PERMISSIONS } from "@proteus/invites";
import { PROTEUS_DIRECTORY_PERMISSIONS } from "@proteus/directory";

/**
 * Permission-registry composition + sync (ADR-016 §23, §24). The installer ALWAYS
 * composes the four Proteus-core descriptor lists. A consuming product MAY
 * provide `proteus.registry.mjs` (or `--registry <path>`) exporting
 * `productPermissions: PermissionDescriptor[]`. No product strings live here.
 * Sync goes through `syncPermissionRegistry` (ADR-012 §13) — never on app boot.
 */

export const PROTEUS_CORE_PERMISSION_LISTS: ReadonlyArray<ReadonlyArray<PermissionDescriptor>> = [
  PROTEUS_ACCESS_PERMISSIONS,
  PROTEUS_AUDIT_PERMISSIONS,
  PROTEUS_INVITE_PERMISSIONS,
  PROTEUS_DIRECTORY_PERMISSIONS,
];

export interface RegistryEntry {
  id: string;
  namespace: string;
  description: string;
}

/** Load a project registry entrypoint. Returns `[]` if the path is absent. */
export async function loadProjectRegistry(path: string | undefined): Promise<PermissionDescriptor[]> {
  if (!path) return [];
  let mod: Record<string, unknown>;
  try {
    mod = (await import(pathToFileURL(path).href)) as Record<string, unknown>;
  } catch (e) {
    throw new Error(`could not load project registry "${path}": ${(e as Error).message}`);
  }
  const raw = mod.productPermissions ?? mod.default;
  if (!Array.isArray(raw)) {
    throw new Error(`project registry "${path}" must export \`productPermissions\` as an array.`);
  }
  const out: PermissionDescriptor[] = [];
  for (const d of raw as unknown[]) {
    const rec = d as Record<string, unknown>;
    if (typeof rec.id !== "string" || typeof rec.namespace !== "string" || typeof rec.description !== "string") {
      throw new Error(`project registry entry is malformed (need { id, namespace, description }): ${JSON.stringify(d)}`);
    }
    if (rec.namespace === "proteus") {
      throw new Error(`project registry may not use the reserved "proteus" namespace ("${rec.id}").`);
    }
    if (!isValidPermissionId(rec.id)) {
      throw new Error(`project registry permission id "${rec.id}" is malformed.`);
    }
    out.push({ id: rec.id, namespace: rec.namespace, description: rec.description });
  }
  return out;
}

/**
 * Compose core + product lists into the flat, de-duplicated, validated entry
 * list that will be synced. Throws (via `buildPermissionRegistry`) on a
 * malformed id / duplicate id / namespace mismatch.
 */
export function composeRegistryEntries(productLists: ReadonlyArray<ReadonlyArray<PermissionDescriptor>>): RegistryEntry[] {
  const registry = buildPermissionRegistry([...PROTEUS_CORE_PERMISSION_LISTS, ...productLists]);
  return registry.list().map((d) => ({ id: d.id, namespace: d.namespace, description: d.description }));
}

export interface CatalogDiff {
  add: string[]; // in desired, no row
  reactivate: string[]; // row exists but inactive
  deactivate: string[]; // row active, not in desired
  unchanged: string[]; // row active, in desired
}

/** Read-only diff of the desired entries against the current catalog rows. */
export function diffCatalog(
  desired: ReadonlyArray<{ id: string }>,
  existing: ReadonlyArray<{ id: string; active: boolean }>,
): CatalogDiff {
  const want = new Set(desired.map((d) => d.id));
  const have = new Map(existing.map((r) => [r.id, r.active]));
  const add: string[] = [];
  const reactivate: string[] = [];
  const unchanged: string[] = [];
  for (const id of want) {
    if (!have.has(id)) add.push(id);
    else if (have.get(id) === false) reactivate.push(id);
    else unchanged.push(id);
  }
  const deactivate = existing.filter((r) => r.active && !want.has(r.id)).map((r) => r.id);
  return {
    add: add.sort(),
    reactivate: reactivate.sort(),
    deactivate: deactivate.sort(),
    unchanged: unchanged.sort(),
  };
}

export const PROTEUS_CORE_PERMISSION_IDS: readonly string[] = Object.freeze(
  PROTEUS_CORE_PERMISSION_LISTS.flat().map((d) => d.id),
);
