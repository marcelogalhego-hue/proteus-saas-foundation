// Admin UI Polish v1 — stage 4: forms and states. Presentation only.
// Source-level checks (apps/web's convention). Validation rules, actions,
// authorization and email delivery are unchanged — asserted below too.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = (rel) => readFileSync(root + rel, "utf8");

const DENIED = "components/access/access-denied.tsx";
const MEMBERS = "app/workspace/members/page.tsx";
const ROLES = "app/workspace/roles/page.tsx";
const INVITE = "components/workspace/invite-member-sheet.tsx";
const MANAGE = "components/workspace/manage-access-sheet.tsx";
const PERMS = "components/workspace/role-permissions-sheet.tsx";
const REVOKE = "components/workspace/revoke-invite-button.tsx";
const BANNER = "components/shell/email-verification-banner.tsx";
const FILES = [DENIED, MEMBERS, ROLES, INVITE, MANAGE, PERMS, REVOKE, BANNER];

const ERROR_CALLOUT = 'className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-sm text-foreground"';

// ---------------------------------------------------------------------------
// Page-level states
// ---------------------------------------------------------------------------

test("AccessDenied is a clear page-level state (icon, title, description) and still generic + role=alert", () => {
  const src = read(DENIED);
  assert.match(src, /<div role="alert" className="mx-auto flex max-w-md flex-col items-center gap-3 px-4 py-16 text-center">/);
  assert.match(src, /<ShieldX className="size-6" \/>/);
  assert.match(src, /getTranslations\("accessDenied"\)/);
  assert.doesNotMatch(src, /permission\s*[}:]/, "never shows which permission was missing");
});

test("Members and Roles render the shared <AccessDenied /> instead of their own hand-written copies — authorization unchanged", () => {
  for (const rel of [MEMBERS, ROLES]) {
    const src = read(rel);
    assert.match(src, /import \{ AccessDenied \} from "@\/components\/access\/access-denied";/, rel);
    assert.match(src, /if \(err instanceof AccessDeniedError\) \{\s*return \(\s*<AppShell[^>]*>\s*<AccessDenied \/>/, rel);
    assert.doesNotMatch(src, /accessDenied\.(title|description)/, `${rel}: no duplicate denial copy`);
  }
  assert.match(read(MEMBERS), /await requirePermission\(\{ actor, tenant, permission: "proteus\.directory\.read" \}\);/);
  assert.match(read(ROLES), /await requirePermission\(\{ actor, tenant, permission: "proteus\.access\.role\.write" \}\);/);
  for (const locale of ["en-US", "pt-BR"]) {
    const m = JSON.parse(read(`messages/${locale}.json`));
    assert.equal(m.workspace.accessDenied, undefined, `${locale}: unused workspace.accessDenied removed`);
    assert.equal(typeof m.accessDenied.title, "string", locale);
  }
});

test("the tenant-unavailable notice uses the same page-state treatment on both pages", () => {
  for (const rel of [MEMBERS, ROLES]) {
    const src = read(rel);
    assert.match(src, /<div role="status" className="mx-auto flex max-w-md flex-col items-center gap-3 px-4 py-16 text-center">/, rel);
    assert.match(src, /<Building2 className="size-6" \/>/, rel);
  }
});

test("empty states show an icon with the message (members, invitations, roles)", () => {
  assert.match(read(MEMBERS), /<Users aria-hidden="true" className="size-5 text-muted-foreground" \/>\s*<p className="text-sm text-muted-foreground">\{tMembers\("empty"\)\}<\/p>/);
  assert.match(read(MEMBERS), /<Mail aria-hidden="true" className="size-5 text-muted-foreground" \/>\s*<p className="text-sm text-muted-foreground">\{tMembers\("invites\.empty"\)\}<\/p>/);
  assert.match(read(ROLES), /<KeyRound aria-hidden="true" className="size-5 text-muted-foreground" \/>\s*<p className="text-sm text-muted-foreground">\{t\("empty"\)\}<\/p>/);
});

// ---------------------------------------------------------------------------
// Contrast
// ---------------------------------------------------------------------------

test("warning states keep foreground text on the warning tint (text-warning alone is too faint on light presets)", () => {
  assert.match(read(MEMBERS), /<Badge variant="outline" className="border-warning\/40 bg-warning\/15 text-foreground">\s*<Clock data-icon="inline-start" aria-hidden="true" className="text-warning" \/>/);
  assert.doesNotMatch(read(MEMBERS), /text-warning">\s*\{tMembers/);
  assert.match(read(BANNER), /<div className="flex items-center gap-2 text-foreground">\s*<TriangleAlert aria-hidden="true" className="size-4 shrink-0 text-warning" \/>/);
});

// ---------------------------------------------------------------------------
// Invite form
// ---------------------------------------------------------------------------

test("invite form: an invalid email is a FIELD error; a server/action failure is a FORM-level alert (email not marked invalid)", () => {
  const src = read(INVITE);
  assert.match(src, /setFieldError\(t\("inviteForm\.errorInvalidEmail"\)\);/);
  assert.match(src, /setFormError\(t\.has\(`inviteForm\.errors\.\$\{result\.reason\}`\)/);
  assert.match(src, /<FormFieldGroup label=\{t\("inviteForm\.emailLabel"\)\} error=\{fieldError \?\? undefined\}>/);
  assert.match(src, /\{formError \? \(\s*<div\s*role="alert"/);
  assert.doesNotMatch(src, /\bsetError\(/);
});

test("invite form: same fixed header/footer + scrolling body as the other sheets; submit lives in the form footer", () => {
  const src = read(INVITE);
  assert.match(src, /<SheetContent className="gap-0">/);
  assert.match(src, /<form className="flex min-h-0 flex-1 flex-col" onSubmit=\{handleSubmit\}>/);
  const formStart = src.indexOf("<form ");
  const footer = src.indexOf('<SheetFooter className="mt-0 shrink-0 border-t border-border">', formStart);
  const submit = src.indexOf('<Button type="submit"', formStart);
  const formEnd = src.indexOf("</form>");
  assert.ok(formStart < footer && footer < submit && submit < formEnd, "submit button is inside the form's fixed footer");
});

test("invite form: loading and copy states are visible, not only text changes", () => {
  const src = read(INVITE);
  assert.match(src, /<Button type="submit" disabled=\{isPending\} aria-busy=\{isPending \|\| undefined\}>\s*\{isPending \? <Loader2 aria-hidden="true" className="animate-spin" \/> : <Send aria-hidden="true" \/>\}/);
  assert.match(src, /\{copied \? <Check aria-hidden="true" \/> : <Copy aria-hidden="true" \/>\}/);
  assert.match(src, /className="font-mono text-xs"/, "the accept link reads as a link/code value");
});

test("invite behavior unchanged: same validation pattern, same action call, same delivery-failure recovery", () => {
  const src = read(INVITE);
  assert.match(src, /const EMAIL_PATTERN = \/\^\[\^\\s@\]\+@\[\^\\s@\]\+\\\.\[\^\\s@\]\+\$\/;/);
  assert.match(src, /createTenantInviteAction\(email, roleId === NO_ROLE \? null : roleId\)/);
  assert.match(src, /setUndeliveredAcceptUrl\(result\.acceptUrl\)/);
  assert.match(src, /navigator\.clipboard\.writeText\(undeliveredAcceptUrl\)/);
});

// ---------------------------------------------------------------------------
// Sheets + row actions
// ---------------------------------------------------------------------------

test("all three admin sheets share one error callout style (tinted, icon, foreground text)", () => {
  for (const rel of [INVITE, MANAGE, PERMS]) {
    const src = read(rel);
    assert.ok(src.includes(ERROR_CALLOUT), `${rel}: shared error callout classes`);
    assert.match(src, /<CircleAlert aria-hidden="true" className="mt-0\.5 size-4 shrink-0 text-destructive" \/>/, rel);
  }
});

test("row toggles and revoke show a spinner + aria-busy while pending", () => {
  assert.match(read(MANAGE), /aria-busy=\{\(isPending && pendingRoleId === role\.id\) \|\| undefined\}/);
  assert.match(read(MANAGE), /\{isPending && pendingRoleId === role\.id \? <Loader2 aria-hidden="true" className="animate-spin" \/> : null\}/);
  assert.match(read(PERMS), /aria-busy=\{\(isPending && pendingId === permission\.id\) \|\| undefined\}/);
  assert.match(read(PERMS), /\{isPending && pendingId === permission\.id \? <Loader2 aria-hidden="true" className="animate-spin" \/> : null\}/);
  const revoke = read(REVOKE);
  assert.match(revoke, /<Button variant="destructive" size="sm" onClick=\{handleClick\} disabled=\{isPending\} aria-busy=\{isPending \|\| undefined\}>/);
  assert.match(revoke, /\{isPending \? <Loader2 aria-hidden="true" className="animate-spin" \/> : <XCircle aria-hidden="true" \/>\}/);
  assert.match(revoke, /if \(!window\.confirm\(t\("invites\.confirmRevoke"\)\)\) return;/, "revoke confirmation unchanged");
});

test("these screens use theme tokens only — no literal or raw palette colors", () => {
  for (const rel of FILES) {
    const src = read(rel);
    assert.doesNotMatch(src, /#[0-9a-fA-F]{3,8}\b|rgb\(|hsl\(|oklch\(/, `${rel}: no literal colors`);
    assert.doesNotMatch(src, /\b(?:bg|text|border)-(?:black|white)(?:\/\d+)?\b/, rel);
    assert.doesNotMatch(src, /\b(?:bg|text|border)-(?:red|orange|amber|yellow|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|pink|rose|slate|gray|zinc|neutral|stone)-\d{2,3}\b/, rel);
  }
});
