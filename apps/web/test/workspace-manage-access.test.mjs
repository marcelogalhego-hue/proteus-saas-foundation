// Manage Member Access v1 (ADR-030) — extends the Members page with a
// "Manage access" action. Source-level regex assertions only, mirroring
// workspace-members.test.mjs's convention: the real authorization/
// tenant-isolation/OWNER-protection BEHAVIOR is proven by the real-DB
// suites in packages/access (test/manage-member-access.test.mjs); this file
// verifies apps/web wires those capabilities correctly.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = (rel) => readFileSync(root + rel, "utf8");

const PAGE = "app/workspace/members/page.tsx";
const ACTIONS = "app/actions/tenant-members.ts";
const SHEET = "components/workspace/manage-access-sheet.tsx";

test("the Members page reads listMemberRoles from the canonical lib/permissions.ts seam — never @proteus/access/server directly", () => {
  const src = read(PAGE);
  assert.match(src, /import \{ listMemberRoles \} from "@\/lib\/permissions"/);
  assert.doesNotMatch(src, /@proteus\/access\/server/);
});

test("Manage Access is gated by its OWN authorize() check for proteus.access.assignment.write — independent of canManageInvites", () => {
  const src = read(PAGE);
  assert.match(
    src,
    /const manageAccessDecision = await authorize\(\{ actor, tenant, permission: "proteus\.access\.assignment\.write" \}\);/,
  );
  assert.match(src, /const canManageAccess = manageAccessDecision\.allowed;/);
  // NOT gated behind canManageInvites (unlike the invite-time assignDecision above it)
  assert.doesNotMatch(src, /const manageAccessDecision = canManageInvites/);
});

test("the member table's \"Manage access\" column and sheet render only when canManageAccess is true", () => {
  const src = read(PAGE);
  assert.match(src, /\{canManageAccess \? \(\s*<TableHead className="w-0 pr-4 text-right">\s*<span className="sr-only">\{tMembers\("columnActions"\)\}<\/span>/);
  assert.match(
    src,
    /\{canManageAccess \? \(\s*<TableCell className="w-0 py-3 pr-4 text-right">\s*<div className="flex items-center justify-end gap-2">\s*<ManageAccessSheet/,
  );
});

test("each member row passes its own userId/name/email, current roles keyed by userId, and the shared assignable-roles list", () => {
  const src = read(PAGE);
  assert.match(src, /const roles = memberRolesById\.get\(member\.userId\) \?\? \[\];/);
  assert.match(src, /member=\{\{ userId: member\.userId, name: member\.name, email: member\.email \}\}/);
  assert.match(src, /currentRoles=\{roles\}/);
  assert.match(src, /assignableRoles=\{manageAccessAssignableRoles\.map/);
});

test("the member table shows each member's roles via the shared RoleBadgeList — in a Roles column (sm+) and under the member on phones — only when canManageAccess", () => {
  const src = read(PAGE);
  assert.match(src, /\{canManageAccess \? <TableHead className="hidden sm:table-cell">\{tMembers\("columnRoles"\)\}<\/TableHead> : null\}/);
  const lists = [...src.matchAll(/<RoleBadgeList roles=\{roles\} emptyLabel=\{tMembers\("noRolesBadge"\)\} \/>/g)];
  assert.equal(lists.length, 2, "one list in the sm+ Roles column, one under the member on phones");
  assert.match(src, /\{canManageAccess \? \(\s*<div className="mt-2 pl-11 sm:hidden">/);
  assert.match(src, /\{canManageAccess \? \(\s*<TableCell className="hidden py-3 whitespace-normal sm:table-cell">/);
  assert.match(src, /<MemberIdentity name=\{member\.name\} email=\{member\.email\} \/>/);
});

test("memberRolesById is computed via listMemberRoles, one read per member, only when canManageAccess", () => {
  const src = read(PAGE);
  const idx = src.indexOf("const memberRolesById");
  assert.ok(idx > 0);
  const decl = src.slice(idx, src.indexOf(";", src.indexOf("new Map()", idx)) + 1);
  assert.match(decl, /canManageAccess/);
  assert.match(decl, /listMemberRoles\(\{ actor, tenant, targetUserId: m\.userId \}\)/);
});

test("tenant-members.ts: every action re-establishes the actor and TenantContext, and re-checks proteus.access.assignment.write before mutating", () => {
  const src = read(ACTIONS);
  const occurrences = [...src.matchAll(/const actor = await getAuthenticatedActor\(headerList\)/g)];
  assert.equal(occurrences.length, 3, "assign, unassign and remove must each independently re-resolve the actor");
  const permOccurrences = [...src.matchAll(/permission: "proteus\.access\.assignment\.write"/g)];
  assert.equal(permOccurrences.length, 3);

  const assignStart = src.indexOf("export async function assignMemberRoleAction");
  const unassignStart = src.indexOf("export async function unassignMemberRoleAction");
  const removeStart = src.indexOf("export async function removeMemberAction");
  assert.ok(assignStart > 0 && unassignStart > assignStart && removeStart > unassignStart);
  for (const [name, body, mutation] of [
    ["assignMemberRoleAction", src.slice(assignStart, unassignStart), "await assignRole("],
    ["unassignMemberRoleAction", src.slice(unassignStart, removeStart), "await unassignRole("],
    ["removeMemberAction", src.slice(removeStart), "await removeMember("],
  ]) {
    const permIndex = body.indexOf('permission: "proteus.access.assignment.write"');
    const mutateIndex = body.indexOf(mutation);
    assert.ok(permIndex > 0 && mutateIndex > 0 && permIndex < mutateIndex, `${name} must check the permission before mutating`);
  }
});

test("tenant-members.ts maps RoleNotAssignableError to the stable ROLE_NOT_ASSIGNABLE reason — no new bespoke error taxonomy, no silent crash", () => {
  const src = read(ACTIONS);
  const accessImport = src.match(/import \{([^}]*)\} from "@proteus\/access";/);
  assert.ok(accessImport, "tenant-members.ts must import its error types from @proteus/access");
  for (const name of ["AccessDeniedError", "RoleNotAssignableError", "type AccessDenyReason"]) {
    assert.ok(accessImport[1].includes(name), `@proteus/access import must include ${name}`);
  }
  const occurrences = [...src.matchAll(/err instanceof RoleNotAssignableError\) return \{ ok: false, reason: "ROLE_NOT_ASSIGNABLE" \}/g)];
  assert.equal(occurrences.length, 2, "both actions must catch RoleNotAssignableError this way");
});

test("tenant-members.ts revalidates /workspace/members on every successful mutation", () => {
  const src = read(ACTIONS);
  const occurrences = [...src.matchAll(/revalidatePath\("\/workspace\/members"\)/g)];
  assert.equal(occurrences.length, 3);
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

test("this slice creates and edits no role/permission definitions — no createRole/grantPermissionToRole/revokePermissionFromRole anywhere", () => {
  for (const rel of [PAGE, ACTIONS, SHEET]) {
    assert.doesNotMatch(read(rel), /createRole|grantPermissionToRole|revokePermissionFromRole/, `${rel}: no role editor in this slice`);
  }
});

// --- the sheet itself: ALL current roles are shown; protected ones are
// never offered for removal, and redundant assignment is never offered to a
// member who already holds a protected role ------------------------------

test("the sheet's \"Current roles\" section renders EVERY held role (protected AND ordinary) as read-only badges, never a toggle/remove control", () => {
  const src = read(SHEET);
  assert.match(src, /<RoleBadgeList roles=\{currentRoles\} emptyLabel=\{t\("noRoles"\)\} \/>/);
  const section = src.slice(src.indexOf('id="manage-access-current"'), src.indexOf('aria-labelledby="manage-access-available"'));
  assert.match(section, /RoleBadgeList/);
  assert.doesNotMatch(section, /onClick|<Button/, "current-role badges carry no controls");
  // the shared badge component renders no interactive control either
  const badge = read("components/workspace/role-badge.tsx");
  assert.doesNotMatch(badge, /onClick|<Button|<button/);
});

test("the sheet computes assignedIds only from NON-protected current roles — a protected role can never be toggled off through this UI", () => {
  const src = read(SHEET);
  assert.match(src, /const assignedIds = new Set\(currentRoles\.filter\(\(r\) => !r\.protected\)\.map\(\(r\) => r\.id\)\);/);
});

test("a member holding ANY protected role (e.g. OWNER) is never offered the assignable-roles toggle list — a note explains why instead", () => {
  const src = read(SHEET);
  assert.match(src, /const hasProtectedRole = currentRoles\.some\(\(r\) => r\.protected\);/);
  assert.match(src, /\{hasProtectedRole \? \(\s*<p className="[^"]*">\s*<Info aria-hidden="true"[^>]*\/>\s*<span>\{t\("protectedMemberNote"\)\}<\/span>/);
  // the toggle list only renders in the non-protected, non-empty branch
  const assignSectionStart = src.indexOf('t("assignableSectionTitle")');
  const toggleListIndex = src.indexOf("toggleableRoles.map((role)", assignSectionStart);
  const hasProtectedIndex = src.indexOf("hasProtectedRole ?", assignSectionStart);
  assert.ok(hasProtectedIndex > 0 && hasProtectedIndex < toggleListIndex, "hasProtectedRole must gate the toggle list");
});

test("the sheet toggles assign/unassign via the two server actions only, never a role editor", () => {
  const src = read(SHEET);
  assert.match(src, /import \{ assignMemberRoleAction, unassignMemberRoleAction \} from "@\/app\/actions\/tenant-members"/);
  assert.match(src, /role\.assigned\s*\n?\s*\? await unassignMemberRoleAction\(member\.userId, role\.id\)\s*\n?\s*: await assignMemberRoleAction\(member\.userId, role\.id\)/);
});

test("the sheet shows an empty state for a role-less member (accepted an invite without a role) instead of erroring", () => {
  const src = read(SHEET);
  assert.match(src, /currentRoles\.length === 0/);
  assert.match(src, /\{t\("noRoles"\)\}/);
});

// --- sheet layout: header/close/footer fixed, only the role sections scroll ---

test("the Manage Access sheet scrolls only its role sections: fixed header + footer, a min-h-0 flex-1 overflow-y-auto region between them", () => {
  const src = read(SHEET);
  assert.match(src, /<SheetContent className="gap-0">/);
  assert.match(src, /<SheetHeader className="shrink-0 gap-4 border-b border-border pr-12">/, "header must not shrink, and must leave room for the close control");
  assert.match(src, /data-slot="manage-access-scroll" className="min-h-0 flex-1 overflow-y-auto overscroll-contain"/);
  assert.match(src, /<SheetFooter className="mt-0 shrink-0 border-t border-border">/);

  const headerIndex = src.indexOf("<SheetHeader");
  const identityIndex = src.indexOf("<MemberIdentity");
  const scrollStart = src.indexOf('data-slot="manage-access-scroll"');
  const currentIndex = src.indexOf('t("currentSectionTitle")', scrollStart);
  const assignIndex = src.indexOf('t("assignableSectionTitle")', scrollStart);
  const footerIndex = src.indexOf("<SheetFooter");
  assert.ok(headerIndex < identityIndex && identityIndex < scrollStart, "member identity sits in the fixed header, above the scroll region");
  assert.ok(scrollStart < currentIndex && currentIndex < assignIndex && assignIndex < footerIndex, "both role sections are inside the scroll region, before the footer");
});

test("the Manage Access error stays visible outside the scroll region, and rows never push the toggle out on narrow screens", () => {
  const src = read(SHEET);
  const errorIndex = src.indexOf('role="alert"');
  assert.ok(errorIndex > 0 && errorIndex < src.indexOf('data-slot="manage-access-scroll"'));
  assert.match(src, /<div className="flex min-w-0 items-center gap-2">/);
  assert.match(src, /<span className="min-w-0 text-sm font-medium break-words">\{role\.name\}<\/span>/);
  assert.match(src, /className="shrink-0"\s*\n\s*variant=\{role\.assigned \? "outline" : "default"\}/);
});
