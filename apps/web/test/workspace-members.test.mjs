// Tenant / Workspace Administration — Members & Invitations (first slice).
// Source-level regex assertions only — apps/web has no Prisma-backed test
// runner (see other apps/web/test/*.mjs files for the established
// convention). The actual authorization/tenant-isolation/bootstrap-gate
// BEHAVIOR is proven by the real-DB test suites in packages/access,
// packages/tenancy, packages/directory, and packages/invites; this file
// verifies apps/web wires those Foundation capabilities correctly — the
// right function, from the right entrypoint, in the right order — never
// re-implements or bypasses them.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = (rel) => readFileSync(root + rel, "utf8");

const PAGE = "app/workspace/members/page.tsx";
const ACTIONS = "app/actions/tenant-invites.ts";

test("the Members page redirects an unauthenticated actor to /login before touching tenancy", () => {
  const src = read(PAGE);
  const authIndex = src.indexOf("getAuthenticatedActor(headerList)");
  const redirectIndex = src.indexOf('redirect("/login")');
  const resolveIndex = src.indexOf("resolveTenantContext(headerList)");
  assert.ok(authIndex > 0 && redirectIndex > authIndex, "must check the actor before redirecting");
  assert.ok(redirectIndex < resolveIndex, "must redirect before resolving tenancy");
});

test("the Members page resolves TenantContext via @proteus/tenancy — never constructs or trusts a client-supplied tenant id", () => {
  const src = read(PAGE);
  assert.match(src, /import \{ resolveTenantContext, type TenantDenyReason \} from "@proteus\/tenancy"/);
  assert.match(src, /const resolution = await resolveTenantContext\(headerList\)/);
  assert.match(src, /if \(!resolution\.ok\)/);
  assert.doesNotMatch(src, /tenantId:\s*["'`]/, "must never hardcode or accept a raw tenantId");
});

test("the Members page gates reads through requirePermission(\"proteus.directory.read\") and (\"proteus.invite.read\") from the canonical lib/permissions.ts seam — never @proteus/access/server directly", () => {
  const src = read(PAGE);
  assert.match(src, /import \{ authorize, listAssignableRoles, requirePermission \} from "@\/lib\/permissions"/);
  assert.doesNotMatch(src, /@proteus\/access\/server/);
  assert.match(src, /requirePermission\(\{ actor, tenant, permission: "proteus\.directory\.read" \}\)/);
  assert.match(src, /requirePermission\(\{ actor, tenant, permission: "proteus\.invite\.read" \}\)/);
});

test("the Members page catches AccessDeniedError and renders a denial — it never lets an authorization failure crash or fall through to the data", () => {
  const src = read(PAGE);
  assert.match(src, /import \{ AccessDeniedError \} from "@proteus\/access"/);
  assert.match(src, /err instanceof AccessDeniedError/);
  const tryIndex = src.indexOf("try {\n    await requirePermission");
  const listMembersIndex = src.indexOf("listTenantMembers(tenant)");
  assert.ok(tryIndex > 0 && tryIndex < listMembersIndex, "the permission checks must run before any data read");
});

test("the invite-management UI (create button, revoke buttons) is gated by a non-throwing authorize() check — UI visibility only, never the enforcement", () => {
  const src = read(PAGE);
  assert.match(src, /const inviteDecision = await authorize\(\{ actor, tenant, permission: "proteus\.invite\.write" \}\)/);
  assert.match(src, /const canManageInvites = inviteDecision\.allowed/);
  assert.match(src, /canManageInvites \? \(\s*<InviteMemberSheet roles=/);
});

test("no route/component in this slice hardcodes a role check — authorization always goes through authorize()/requirePermission()", () => {
  for (const rel of [PAGE, ACTIONS, "components/workspace/invite-member-sheet.tsx", "components/workspace/revoke-invite-button.tsx"]) {
    const src = read(rel);
    assert.doesNotMatch(src, /role\s*===\s*["'`]OWNER["'`]/i, `${rel} must not hardcode a role check`);
    assert.doesNotMatch(src, /accessBasis\s*===\s*["'`]PLATFORM_ADMIN_OVERRIDE["'`]/, `${rel} must not special-case the Platform Admin override — authorize() already does`);
  }
});

test("members are read via @proteus/directory/server's listTenantMembers(tenant) — tenant-derived, no manual tenantId, no product-specific directory logic", () => {
  const src = read(PAGE);
  assert.match(src, /import \{ listTenantMembers \} from "@proteus\/directory\/server"/);
  assert.match(src, /listTenantMembers\(tenant\)/);
});

test("pending invites are read via @proteus/invites/server's createInviteService().listInvites(tenant, { status: \"PENDING\" }) — the existing Invites capability, not a new invitation domain", () => {
  const src = read(PAGE);
  assert.match(src, /import \{ createInviteService \} from "@proteus\/invites\/server"/);
  assert.match(src, /invites\.listInvites\(tenant, \{ status: "PENDING" \}\)/);
});

test("/workspace redirects to /workspace/members (a section landing point, not a duplicate page)", () => {
  const src = read("app/workspace/page.tsx");
  assert.match(src, /redirect\("\/workspace\/members"\)/);
});

test("createTenantInviteAction and revokeTenantInviteAction both re-check proteus.invite.write themselves, before touching invite data — never trust a hidden/disabled UI control", () => {
  const src = read(ACTIONS);
  const createBody = src.slice(src.indexOf("export async function createTenantInviteAction"), src.indexOf("export async function revokeTenantInviteAction"));
  const revokeBody = src.slice(src.indexOf("export async function revokeTenantInviteAction"));

  for (const [name, body] of [["createTenantInviteAction", createBody], ["revokeTenantInviteAction", revokeBody]]) {
    const permIndex = body.indexOf('permission: "proteus.invite.write"');
    const createInviteIndex = body.indexOf("invites.createInvite(");
    const revokeInviteIndex = body.indexOf("invites.revokeInvite(");
    const dataOpIndex = createInviteIndex >= 0 ? createInviteIndex : revokeInviteIndex;
    assert.ok(permIndex > 0, `${name} must call requirePermission("proteus.invite.write")`);
    assert.ok(dataOpIndex > permIndex, `${name} must check the permission BEFORE touching invite data`);
  }
});

test("the invite action re-establishes the actor and TenantContext itself — it never trusts a caller-supplied tenant/actor", () => {
  const src = read(ACTIONS);
  assert.match(src, /import \{ getAuthenticatedActor \} from "@proteus\/auth\/server"/);
  assert.match(src, /import \{ resolveTenantContext \} from "@proteus\/tenancy"/);
  const occurrences = [...src.matchAll(/const actor = await getAuthenticatedActor\(headerList\)/g)];
  assert.equal(occurrences.length, 2, "both actions must independently re-resolve the actor");
});

test("invite failures (including the Platform Admin Bootstrap Gate) surface as the existing InviteError reason code — no new error taxonomy invented", () => {
  const src = read(ACTIONS);
  assert.match(src, /import \{ buildInviteEmailContent, InviteError, type InviteReason \} from "@proteus\/invites"/);
  assert.match(src, /err instanceof InviteError/);
  assert.match(src, /return \{ ok: false, reason: err\.reason \}/);
});

// --- invite creation succeeds but email delivery fails (createInvite is not
// atomic with sendMail — see packages/invites/AGENTS.md) ------------------

test("a mail-send failure is caught SEPARATELY from an InviteError, and never crashes the action — createInvite's own errors (dedupe/cooldown/bootstrap-gate) still propagate as InviteError, unrelated to mail", () => {
  const src = read(ACTIONS);
  const fnBody = src.slice(
    src.indexOf("export async function createTenantInviteAction"),
    src.indexOf("export async function revokeTenantInviteAction"),
  );
  const createIndex = fnBody.indexOf("invites.createInvite(tenant, {");
  const sendMailIndex = fnBody.indexOf("await sendMail(");
  const innerCatchIndex = fnBody.indexOf("} catch {");
  const outerCatchIndex = fnBody.lastIndexOf("} catch (err) {");
  assert.ok(createIndex > 0 && createIndex < sendMailIndex, "createInvite must run before sendMail");
  assert.ok(
    sendMailIndex < innerCatchIndex && innerCatchIndex < outerCatchIndex,
    "the mail-send call must be wrapped by its OWN catch block, nested inside and separate from createInvite's InviteError catch",
  );
});

test("on mail-send failure, the already-committed invite's acceptUrl is returned to the caller — never discarded, never silently swallowed, never re-thrown as a crash", () => {
  const src = read(ACTIONS);
  assert.match(src, /return \{ ok: true, emailDelivered: false, acceptUrl \}/);
  // the accept URL is captured right after createInvite succeeds — before
  // the mail attempt — so it survives regardless of what sendMail does
  const acceptUrlAssignIndex = src.indexOf("acceptUrl = `${brand.baseUrl}/invite/${rawToken}`");
  const sendMailIndex = src.indexOf("await sendMail(");
  assert.ok(acceptUrlAssignIndex > 0 && acceptUrlAssignIndex < sendMailIndex);
});

test("createTenantInviteAction's success result distinguishes emailDelivered true/false — the UI is never told a silent lie about whether the email actually went out", () => {
  const src = read(ACTIONS);
  assert.match(src, /\| \{ ok: true; emailDelivered: true \}/);
  assert.match(src, /\| \{ ok: true; emailDelivered: false; acceptUrl: string \}/);
  assert.match(src, /return \{ ok: true, emailDelivered: true \}/);
});

test("the invite sheet shows the accept link and keeps the panel open when email delivery fails, instead of closing as if nothing happened", () => {
  const src = read("components/workspace/invite-member-sheet.tsx");
  assert.match(src, /if \(!result\.emailDelivered\) \{/);
  assert.match(src, /setUndeliveredAcceptUrl\(result\.acceptUrl\)/);
  // the delivery-failed branch must NOT close the sheet the way the
  // success branch does
  const failureBranch = src.slice(src.indexOf("if (!result.emailDelivered)"), src.indexOf("handleOpenChange(false)"));
  assert.doesNotMatch(failureBranch, /handleOpenChange\(false\)/);
});

test("no Product-specific code or naming (e.g. a pilot product) appears anywhere in this slice", () => {
  for (const rel of [
    PAGE,
    "app/workspace/page.tsx",
    ACTIONS,
    "components/workspace/invite-member-sheet.tsx",
    "components/workspace/revoke-invite-button.tsx",
  ]) {
    assert.doesNotMatch(read(rel), /pilotapp/i, `${rel} must not reference a product`);
  }
});

test("this slice never imports @prisma/client, better-auth, or an @proteus/database internal subpath directly", () => {
  for (const rel of [
    PAGE,
    "app/workspace/page.tsx",
    ACTIONS,
    "components/workspace/invite-member-sheet.tsx",
    "components/workspace/revoke-invite-button.tsx",
  ]) {
    const src = read(rel);
    assert.doesNotMatch(src, /@prisma\/client/, rel);
    assert.doesNotMatch(src, /better-auth/, rel);
    assert.doesNotMatch(src, /@proteus\/database\//, rel);
  }
});

// --- optional role at invite time (proteus.invite.write + proteus.access.assignment.write) ---

const SHEET = "components/workspace/invite-member-sheet.tsx";

test("a role-less invitation needs only proteus.invite.write — the assignment permission is checked ONLY when a roleId is supplied", () => {
  const src = read(ACTIONS);
  const body = src.slice(
    src.indexOf("export async function createTenantInviteAction"),
    src.indexOf("export async function revokeTenantInviteAction"),
  );
  // invite.write is unconditional
  assert.match(body, /permission: "proteus\.invite\.write"/);
  // assignment.write sits inside an `if (requestedRoleId)` guard
  assert.match(
    body,
    /if \(requestedRoleId\) \{\s*try \{\s*await requirePermission\(\{ actor, tenant, permission: "proteus\.access\.assignment\.write" \}\);/,
  );
  assert.match(body, /const requestedRoleId = typeof roleId === "string" && roleId\.length > 0 \? roleId : null;/);
});

test("with a roleId, assignment.write is enforced server-side BEFORE createInvite, and a denial returns its reason without creating anything", () => {
  const src = read(ACTIONS);
  const body = src.slice(
    src.indexOf("export async function createTenantInviteAction"),
    src.indexOf("export async function revokeTenantInviteAction"),
  );
  const inviteWrite = body.indexOf('permission: "proteus.invite.write"');
  const assignWrite = body.indexOf('permission: "proteus.access.assignment.write"');
  const createInvite = body.indexOf("invites.createInvite(");
  assert.ok(inviteWrite > 0 && inviteWrite < assignWrite && assignWrite < createInvite, "invite.write, then assignment.write, then createInvite");
  const guard = body.slice(assignWrite, createInvite);
  assert.match(guard, /err instanceof AccessDeniedError\) return \{ ok: false, reason: err\.reason \}/);
});

test("the selected role is revalidated by the existing Invites contract — the action passes roleId straight to createInvite and adds no role logic of its own", () => {
  const src = read(ACTIONS);
  assert.match(src, /invites\.createInvite\(tenant, \{\s*email,\s*roleId: requestedRoleId,\s*\}\)/);
  assert.doesNotMatch(src, /roleIsAssignable|grantsAllInTenant|isSystem|"owner"/);
});

test("the page offers roles only to an actor who may manage invites AND holds assignment.write, from the self-gated listAssignableRoles (no role editor, no hardcoded roles)", () => {
  const src = read(PAGE);
  assert.match(src, /import \{[^}]*\blistAssignableRoles\b[^}]*\} from "@\/lib\/permissions"/);
  assert.doesNotMatch(src, /@proteus\/access\/server/);
  assert.match(
    src,
    /const assignDecision = canManageInvites\s*\? await authorize\(\{ actor, tenant, permission: "proteus\.access\.assignment\.write" \}\)\s*: null;/,
  );
  assert.match(src, /assignDecision\?\.allowed\s*\? await listAssignableRoles\(\{ actor, tenant \}\)\s*: \[\]/);
  assert.match(src, /<InviteMemberSheet roles=\{assignableRoles\.map\(\(r\) => \(\{ id: r\.id, name: r\.name \}\)\)\} \/>/);
  for (const rel of [PAGE, SHEET, ACTIONS]) {
    assert.doesNotMatch(read(rel), /createRole|grantPermissionToRole|assignRole|unassignRole/, `${rel}: no role editor in this slice`);
  }
});

test("the invite sheet's role selector is optional: rendered only when roles exist, defaults to 'No role' (sent as null), and shows nothing role-related otherwise", () => {
  const src = read(SHEET);
  assert.match(src, /roles = \[\],/);
  assert.match(src, /\{roles\.length > 0 \? \(/);
  assert.match(src, /const NO_ROLE = "__none__";/);
  assert.match(src, /createTenantInviteAction\(email, roleId === NO_ROLE \? null : roleId\)/);
  assert.match(src, /<SelectItem value=\{NO_ROLE\}>\{t\("inviteForm\.noRole"\)\}<\/SelectItem>/);
  assert.match(src, /setRoleId\(NO_ROLE\)/, "the choice resets when the sheet closes");
});
