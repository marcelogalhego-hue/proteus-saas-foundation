// Member Removal v1 (ADR-035, SEC-ID-02) — the Members page's "Remove"
// action. Source-level assertions only, same convention as
// workspace-manage-access.test.mjs: the real revocation / OWNER-protection /
// audit BEHAVIOR is proven by the real-DB suite in packages/access
// (test/member-removal.test.mjs); this file verifies apps/web wires it.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = (rel) => readFileSync(root + rel, "utf8");

const PAGE = "app/workspace/members/page.tsx";
const ACTIONS = "app/actions/tenant-members.ts";
const BUTTON = "components/workspace/remove-member-button.tsx";
const PERMISSIONS = "lib/permissions.ts";

test("removeMember is re-exported from the canonical lib/permissions.ts seam", () => {
  const src = read(PERMISSIONS);
  assert.match(src, /removeMember as baseRemoveMember,/);
  assert.match(src, /export const removeMember = baseRemoveMember;/);
});

test("removeMemberAction re-resolves the actor and tenant, and re-checks the permission before removing", () => {
  const src = read(ACTIONS);
  const body = src.slice(src.indexOf("export async function removeMemberAction"));
  assert.ok(body.length > 0);
  const actorIndex = body.indexOf("const actor = await getAuthenticatedActor(headerList)");
  const tenantIndex = body.indexOf("const resolution = await resolveTenantContext(headerList)");
  const permIndex = body.indexOf('permission: "proteus.access.assignment.write"');
  const mutateIndex = body.indexOf("await removeMember({ actor, tenant, targetUserId })");
  assert.ok(actorIndex > 0 && tenantIndex > actorIndex && permIndex > tenantIndex && mutateIndex > permIndex);
  assert.match(body, /err instanceof MemberNotRemovableError\) return \{ ok: false, reason: err\.reason \}/);
  assert.match(body, /revalidatePath\("\/workspace\/members"\)/);
  assert.match(src, /import \{ assignRole, removeMember, requirePermission, unassignRole \} from "@\/lib\/permissions";/);
});

test("the Remove button renders only inside the canManageAccess column, never for the actor's own row or a protected-role holder", () => {
  const src = read(PAGE);
  assert.match(src, /import \{ RemoveMemberButton \} from "@\/components\/workspace\/remove-member-button";/);
  assert.match(
    src,
    /\{member\.userId !== actor\.user\.id && !roles\.some\(\(r\) => r\.protected\) \? \(\s*<RemoveMemberButton userId=\{member\.userId\} name=\{member\.name\} \/>\s*\) : null\}/,
  );
  const cellStart = src.indexOf('<TableCell className="w-0 py-3 pr-4 text-right">');
  const buttonIndex = src.indexOf("<RemoveMemberButton");
  assert.ok(cellStart > 0 && buttonIndex > cellStart, "the button lives in the canManageAccess actions cell");
});

test("the button confirms through an AlertDialog and calls only removeMemberAction", () => {
  const src = read(BUTTON);
  assert.match(src, /^"use client";/);
  assert.match(src, /import \{ removeMemberAction \} from "@\/app\/actions\/tenant-members";/);
  assert.match(src, /<AlertDialog open=\{open\} onOpenChange=\{handleOpenChange\}>/);
  assert.match(src, /event\.preventDefault\(\);/);
  assert.match(src, /const result = await removeMemberAction\(userId\);/);
  assert.match(src, /useTranslations\("workspace\.members\.removeMember"\)/);
});

test("this slice never imports Prisma, Better Auth or a database subpath, and hardcodes no role check", () => {
  for (const rel of [PAGE, ACTIONS, BUTTON]) {
    const src = read(rel);
    assert.doesNotMatch(src, /@prisma\/client/, rel);
    assert.doesNotMatch(src, /better-auth/, rel);
    assert.doesNotMatch(src, /@proteus\/database\//, rel);
    assert.doesNotMatch(src, /role\s*===\s*["'`]OWNER["'`]/i, rel);
  }
});

test("every removal reason the action can return has a message in en-US and pt-BR", () => {
  const reasons = ["generic", "PERMISSION_NOT_GRANTED", "NO_ROLE_ASSIGNMENT", "NOT_A_MEMBER", "PROTECTED_ROLE", "SELF_REMOVAL", "AUTH_REQUIRED"];
  for (const locale of ["en-US", "pt-BR"]) {
    const messages = JSON.parse(read(`messages/${locale}.json`));
    const block = messages.workspace.members.removeMember;
    for (const key of ["trigger", "triggerLabel", "confirmTitle", "confirmDescription", "confirmAction", "cancel", "removing", "removedTitle", "removedDescription"]) {
      assert.equal(typeof block[key], "string", `${locale}: removeMember.${key}`);
    }
    for (const reason of reasons) {
      assert.equal(typeof block.errors[reason], "string", `${locale}: removeMember.errors.${reason}`);
    }
  }
});
