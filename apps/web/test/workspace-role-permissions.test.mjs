// Manage Tenant Role Permissions v1 (ADR-031) — adds a /workspace/roles page.
// Source-level regex assertions only, mirroring workspace-manage-access.test.mjs's
// convention: the real authorization/tenant-isolation/OWNER-protection
// BEHAVIOR is proven by the real-DB suite in packages/access
// (test/manage-role-permissions.test.mjs); this file verifies apps/web wires
// those capabilities correctly.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = (rel) => readFileSync(root + rel, "utf8");

const PAGE = "app/workspace/roles/page.tsx";
const ACTIONS = "app/actions/tenant-role-permissions.ts";
const SHEET = "components/workspace/role-permissions-sheet.tsx";

test("the Roles page reads listTenantRoles, permissionRegistry and foundationPermissionIds from the canonical lib/permissions.ts seam — never @proteus/access/server directly", () => {
  const src = read(PAGE);
  assert.match(src, /import \{ foundationPermissionIds, listTenantRoles, permissionRegistry, requirePermission \} from "@\/lib\/permissions"/);
  assert.doesNotMatch(src, /@proteus\/access\/server/);
});

test("the whole page (list AND edit) is gated by ONE permission check: proteus.access.role.write, before any role data is read", () => {
  const src = read(PAGE);
  const tryIndex = src.indexOf("try {\n    await requirePermission");
  const listRolesIndex = src.indexOf("listTenantRoles(");
  assert.match(src, /await requirePermission\(\{ actor, tenant, permission: "proteus\.access\.role\.write" \}\);/);
  assert.ok(tryIndex > 0 && tryIndex < listRolesIndex, "the permission check must run before any role data read");
  assert.match(src, /err instanceof AccessDeniedError/);
});

test("permissionsByNamespace is built generically from permissionRegistry.list() — no hardcoded namespace, permission id, or Product domain", () => {
  const src = read(PAGE);
  assert.match(src, /permissionRegistry\s*\n?\s*\.list\(\)/);
  assert.doesNotMatch(src, /pilotapp/i, PAGE);
  // no namespace literal baked into the grouping logic itself
  assert.doesNotMatch(src, /namespace\s*===\s*["'`]proteus["'`]/);
});

test("a protected role (OWNER or a system/grants-all role) shows a not-editable state, never the edit-permissions sheet", () => {
  const src = read(PAGE);
  assert.match(src, /\{role\.protected \? \(\s*<span className="inline-flex items-center gap-1\.5 text-sm text-muted-foreground">\s*<Lock aria-hidden="true"/);
  assert.match(src, /\{t\("notEditable"\)\}/);
  assert.match(src, /\) : \(\s*<RolePermissionsSheet/);
  // the summary still says why: grants-all vs protected vs a permission count
  assert.match(src, /role\.grantsAllInTenant\s*\?\s*t\("grantsAllBadge"\)\s*:\s*role\.protected\s*\?\s*t\("protectedBadge"\)\s*:\s*t\("permissionCount", \{ count: role\.permissionIds\.length \}\)/);
});

test("tenant-role-permissions.ts: both actions re-establish the actor and TenantContext, and re-check proteus.access.role.write before mutating", () => {
  const src = read(ACTIONS);
  const occurrences = [...src.matchAll(/const actor = await getAuthenticatedActor\(headerList\)/g)];
  assert.equal(occurrences.length, 2, "both actions must independently re-resolve the actor");
  const permOccurrences = [...src.matchAll(/permission: "proteus\.access\.role\.write"/g)];
  assert.equal(permOccurrences.length, 2);

  const grantBody = src.slice(src.indexOf("export async function grantRolePermissionAction"), src.indexOf("export async function revokeRolePermissionAction"));
  const revokeBody = src.slice(src.indexOf("export async function revokeRolePermissionAction"));
  for (const [name, body] of [["grantRolePermissionAction", grantBody], ["revokeRolePermissionAction", revokeBody]]) {
    const permIndex = body.indexOf('permission: "proteus.access.role.write"');
    const mutateIndex = name === "grantRolePermissionAction" ? body.indexOf("await grantPermissionToRole(") : body.indexOf("await revokePermissionFromRole(");
    assert.ok(permIndex > 0 && permIndex < mutateIndex, `${name} must check the permission before mutating`);
  }
});

test("tenant-role-permissions.ts maps RolePermissionsNotEditableError and AccessError to stable reasons — no new bespoke error taxonomy, no silent crash", () => {
  const src = read(ACTIONS);
  assert.match(
    src,
    /import \{ AccessDeniedError, AccessError, RolePermissionsNotEditableError, type AccessDenyReason \} from "@proteus\/access"/,
  );
  const notEditable = [...src.matchAll(/err instanceof RolePermissionsNotEditableError\) return \{ ok: false, reason: "ROLE_PERMISSIONS_NOT_EDITABLE" \}/g)];
  assert.equal(notEditable.length, 2, "both actions must catch RolePermissionsNotEditableError this way");
  const unregistered = [...src.matchAll(/err instanceof AccessError\) return \{ ok: false, reason: "UNREGISTERED_PERMISSION" \}/g)];
  assert.equal(unregistered.length, 2, "both actions must catch AccessError (e.g. UNREGISTERED_PERMISSION) this way");
});

test("tenant-role-permissions.ts revalidates /workspace/roles on every successful mutation", () => {
  const src = read(ACTIONS);
  const occurrences = [...src.matchAll(/revalidatePath\("\/workspace\/roles"\)/g)];
  assert.equal(occurrences.length, 2);
});

test("no route/component in this slice hardcodes a role check — authorization always goes through authorize()/requirePermission()", () => {
  for (const rel of [PAGE, ACTIONS, SHEET]) {
    const src = read(rel);
    assert.doesNotMatch(src, /role\s*===\s*["'`]OWNER["'`]/i, `${rel} must not hardcode a role check`);
    assert.doesNotMatch(src, /accessBasis\s*===\s*["'`]PLATFORM_ADMIN_OVERRIDE["'`]/, `${rel} must not special-case the Platform Admin override`);
  }
});

test("this slice never imports @prisma/client, better-auth, or an @proteus/database internal subpath directly, and no Product-specific naming appears", () => {
  for (const rel of [PAGE, ACTIONS, SHEET]) {
    const src = read(rel);
    assert.doesNotMatch(src, /@prisma\/client/, rel);
    assert.doesNotMatch(src, /better-auth/, rel);
    assert.doesNotMatch(src, /@proteus\/database\//, rel);
    assert.doesNotMatch(src, /pilotapp/i, rel);
  }
});

test("this slice creates no roles and provisions no tenants — no createRole, no assignRole/unassignRole, no tenant provisioning call anywhere", () => {
  for (const rel of [PAGE, ACTIONS, SHEET]) {
    assert.doesNotMatch(read(rel), /createRole|assignRole|unassignRole|provisionTenant/, `${rel}: no role creation/assignment/provisioning in this slice`);
  }
});

// --- the sheet itself: only grant/revoke, never a role/permission editor ---

test("the sheet only toggles grant/revoke via the two server actions, never a role or permission definition editor", () => {
  const src = read(SHEET);
  assert.match(src, /import \{ grantRolePermissionAction, revokeRolePermissionAction \} from "@\/app\/actions\/tenant-role-permissions"/);
  assert.match(src, /isGranted\s*\n?\s*\? await revokeRolePermissionAction\(role\.id, permissionId\)\s*\n?\s*: await grantRolePermissionAction\(role\.id, permissionId\)/);
});

test("the sheet groups permissions by namespace generically — no namespace or permission id is hardcoded in this file", () => {
  const src = read(SHEET);
  assert.match(src, /permissionsByNamespace:/);
  assert.doesNotMatch(src, /["']proteus\.[a-z0-9_.]+["']/, "no literal Foundation permission id baked into the sheet (a doc-comment mention in backticks is fine)");
  assert.doesNotMatch(src, /pilotapp/i);
});

test("the sheet shows an explicit empty state when no permissions are registered", () => {
  const src = read(SHEET);
  assert.match(src, /permissionsByNamespace\.length === 0/);
  assert.match(src, /\{t\("permissionsSheet\.empty"\)\}/);
});

// --- sheet layout: header/close/footer fixed, only the permission list scrolls ---

test("the permission sheet scrolls only its list: fixed header + footer, a min-h-0 flex-1 overflow-y-auto region between them", () => {
  const src = read(SHEET);
  assert.match(src, /<SheetContent className="gap-0">/);
  assert.match(src, /<SheetHeader className="shrink-0 gap-4 border-b border-border pr-12">/, "header must not shrink, and must leave room for the close control");
  assert.match(src, /data-slot="role-permissions-scroll" className="min-h-0 flex-1 overflow-y-auto overscroll-contain"/);
  assert.match(src, /<SheetFooter className="mt-0 shrink-0 border-t border-border">/);

  const scrollStart = src.indexOf('data-slot="role-permissions-scroll"');
  const listIndex = src.indexOf("permissionsByNamespace.map(", scrollStart);
  const footerIndex = src.indexOf("<SheetFooter");
  const headerIndex = src.indexOf("<SheetHeader");
  assert.ok(headerIndex < scrollStart, "header sits above (outside) the scroll region");
  assert.ok(scrollStart < listIndex && listIndex < footerIndex, "the permission list is inside the scroll region");
  // the footer (Done) is a sibling AFTER the scroll region closes — never inside it
  const scrollClose = src.lastIndexOf("</div>", footerIndex);
  assert.ok(scrollClose > listIndex, "scroll region closes before the footer");
});

test("the permission rows never push the toggle out on narrow screens (min-w-0 text, break-all id, shrink-0 button)", () => {
  const src = read(SHEET);
  assert.match(src, /<div className="flex min-w-0 items-start gap-2">/);
  assert.match(src, /<div className="flex min-w-0 flex-col gap-0\.5">/);
  assert.match(src, /className="font-mono text-xs text-muted-foreground break-all">\{permission\.id\}/);
  assert.match(src, /className="shrink-0"\s*\n\s*variant=\{isGranted \? "outline" : "default"\}/);
});
