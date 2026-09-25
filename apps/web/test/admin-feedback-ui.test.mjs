// Admin UI Polish v1 — stage 5: destructive confirmation + success feedback.
// Source-level checks (apps/web's convention). Actions, authorization and
// revocation rules are unchanged — asserted below too.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, relative } from "node:path";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = (rel) => readFileSync(root + rel, "utf8");

const REVOKE = "components/workspace/revoke-invite-button.tsx";
const MANAGE = "components/workspace/manage-access-sheet.tsx";
const PERMS = "components/workspace/role-permissions-sheet.tsx";

function sourceFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return name === "node_modules" || name.startsWith(".next") ? [] : sourceFiles(p);
    return /\.(tsx|ts)$/.test(name) ? [relative(root, p)] : [];
  });
}

/** Slice of `src` from the start of the transition to the end of handler. */
function transitionBody(src, handler) {
  const start = src.indexOf(`function ${handler}`);
  return src.slice(start, src.indexOf("\n  }\n", src.indexOf("startTransition(async () => {", start)));
}

// ---------------------------------------------------------------------------
// Revoke invitation — canonical AlertDialog
// ---------------------------------------------------------------------------

test("no native confirm/alert remains in the app's admin UI", () => {
  for (const rel of [...sourceFiles(root + "app"), ...sourceFiles(root + "components")]) {
    assert.doesNotMatch(read(rel), /window\.(confirm|alert)\(/, rel);
  }
});

test("revoke uses the @proteus/ui AlertDialog; Cancel carries no handler, so cancelling never revokes", () => {
  const src = read(REVOKE);
  assert.match(src, /import \{\s*AlertDialog,[\s\S]*?AlertDialogCancel,[\s\S]*?toast,\s*\} from "@proteus\/ui";/);
  assert.match(src, /<AlertDialogCancel disabled=\{isPending\}>\{t\("invites\.cancel"\)\}<\/AlertDialogCancel>/);
  assert.equal([...src.matchAll(/revokeTenantInviteAction\(/g)].length, 1, "the action is called in exactly one place");
  const confirm = src.slice(src.indexOf("function handleConfirm"), src.indexOf("return (\n    <AlertDialog"));
  assert.match(confirm, /revokeTenantInviteAction\(inviteId\)/, "only the confirm handler revokes");
  assert.match(src, /<AlertDialogAction\s*variant="destructive"\s*onClick=\{handleConfirm\}/);
});

test("confirm keeps the dialog open until the server answers, and it cannot be dismissed mid-request", () => {
  const src = read(REVOKE);
  assert.match(src, /event\.preventDefault\(\); \/\/ keep the dialog open until the server confirms/);
  assert.match(src, /if \(isPending\) return; \/\/ no dismissing mid-request/);
  assert.match(src, /<AlertDialog open=\{open\} onOpenChange=\{handleOpenChange\}>/);
});

test("revoke: failure stays in the dialog as an inline error; success closes, refreshes, then toasts", () => {
  const body = transitionBody(read(REVOKE), "handleConfirm");
  const fail = body.indexOf("if (!result.ok) {");
  const failReturn = body.indexOf("return;", fail);
  const close = body.indexOf("setOpen(false);");
  const refresh = body.indexOf("router.refresh();");
  const toastAt = body.indexOf("toast({");
  assert.ok(fail > 0 && failReturn < close && close < refresh && refresh < toastAt);
  assert.match(body.slice(fail, failReturn), /setError\(/);
  assert.match(read(REVOKE), /\{error \? \(\s*<div\s*role="alert"/);
});

test("the page passes the invitee's address for the dialog and the toast (display only)", () => {
  assert.match(read("app/workspace/members/page.tsx"), /<RevokeInviteButton inviteId=\{invite\.id\} email=\{invite\.emailOriginal\} \/>/);
});

// ---------------------------------------------------------------------------
// Success toasts only after a confirmed operation
// ---------------------------------------------------------------------------

for (const [rel, handler] of [[MANAGE, "handleToggle"], [PERMS, "handleToggle"]]) {
  test(`${rel}: exactly one success toast, reached only after !result.ok has returned`, () => {
    const src = read(rel);
    assert.equal([...src.matchAll(/\btoast\(\{/g)].length, 1);
    const body = transitionBody(src, handler);
    const fail = body.indexOf("if (!result.ok) {");
    const failReturn = body.indexOf("return;", fail);
    const refresh = body.indexOf("router.refresh();", failReturn);
    const toastAt = body.indexOf("toast({");
    assert.ok(fail > 0 && failReturn < refresh && refresh < toastAt, "error path returns before the toast");
    assert.match(body, /variant: "success"/);
  });
}

test("toasts name what changed: assigned vs removed role, granted vs removed permission", () => {
  const manage = read(MANAGE);
  assert.match(manage, /title: role\.assigned \? t\("removedTitle"\) : t\("assignedTitle"\)/);
  assert.match(manage, /function handleToggle\(role: \{ id: string; name: string; assigned: boolean \}\)/);
  const perms = read(PERMS);
  assert.match(perms, /title: isGranted \? t\("permissionsSheet\.revokedTitle"\) : t\("permissionsSheet\.grantedTitle"\)/);
});

test("all new strings exist in both locales, with their placeholders; the old native-confirm string is gone", () => {
  for (const locale of ["en-US", "pt-BR"]) {
    const m = JSON.parse(read(`messages/${locale}.json`));
    const inv = m.workspace.members.invites;
    assert.equal(inv.confirmRevoke, undefined, locale);
    assert.match(inv.confirmRevokeDescription, /\{email\}/, locale);
    assert.match(inv.revokedDescription, /\{email\}/, locale);
    for (const k of ["confirmRevokeTitle", "confirmRevokeAction", "cancel", "revokedTitle"]) assert.equal(typeof inv[k], "string", `${locale} ${k}`);
    const ma = m.workspace.members.manageAccess;
    for (const k of ["assignedDescription", "removedDescription"]) assert.match(ma[k], /\{name\}[\s\S]*\{role\}|\{role\}[\s\S]*\{name\}/, `${locale} ${k}`);
    const ps = m.workspace.roles.permissionsSheet;
    for (const k of ["grantedDescription", "revokedDescription"]) assert.match(ps[k], /\{role\}[\s\S]*\{permission\}/, `${locale} ${k}`);
  }
});

test("revocation rules unchanged: same action, same authorization, same error mapping", () => {
  const actions = read("app/actions/tenant-invites.ts");
  assert.match(actions, /export async function revokeTenantInviteAction\(inviteId: string\)/);
  const body = actions.slice(actions.indexOf("export async function revokeTenantInviteAction"));
  assert.match(body, /permission: "proteus\.invite\.write"/);
  assert.match(body, /await invites\.revokeInvite\(tenant, inviteId\);/);
  assert.match(read(REVOKE), /t\.has\(`invites\.errors\.\$\{result\.reason\}`\)/);
});
