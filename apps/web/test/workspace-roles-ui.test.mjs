// Admin UI Polish v1 — stage 2: Roles page + "Edit permissions" sheet.
// Presentation only. Source-level checks (apps/web's convention); the
// grant/revoke/authorization behavior is proven by packages/access's real-DB
// suite (test/manage-role-permissions.test.mjs) and is unchanged here.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = (rel) => readFileSync(root + rel, "utf8");

const PAGE = "app/workspace/roles/page.tsx";
const SHEET = "components/workspace/role-permissions-sheet.tsx";
const PERMS = "lib/permissions.ts";

// ---------------------------------------------------------------------------
// Foundation vs Product origin — derived, never hardcoded
// ---------------------------------------------------------------------------

test("foundationPermissionIds is derived from the SAME Foundation lists the registry is built from (one source, no drift)", () => {
  const src = read(PERMS);
  const lists = src.match(/const foundationPermissionLists = \[([\s\S]*?)\];/);
  assert.ok(lists, "Foundation lists are named once");
  for (const name of ["PROTEUS_ACCESS_PERMISSIONS", "PROTEUS_AUDIT_PERMISSIONS", "PROTEUS_INVITE_PERMISSIONS", "PROTEUS_DIRECTORY_PERMISSIONS"]) {
    assert.match(lists[1], new RegExp(`\\b${name}\\b`), name);
  }
  assert.match(src, /buildPermissionRegistry\(\[\s*\.\.\.foundationPermissionLists,\s*\/\/ productPermissions,/);
  assert.match(src, /export const foundationPermissionIds: ReadonlySet<string> = new Set\(\s*foundationPermissionLists\.flatMap\(\(list\) => list\.map\(\(d\) => d\.id\)\),\s*\);/);
});

test("the page labels each namespace group's origin from foundationPermissionIds, Foundation first — no namespace literal", () => {
  const src = read(PAGE);
  assert.match(src, /origin: permissions\.every\(\(p\) => foundationPermissionIds\.has\(p\.id\)\) \? \("foundation" as const\) : \("product" as const\)/);
  assert.match(src, /a\.origin === b\.origin \? a\.namespace\.localeCompare\(b\.namespace\) : a\.origin === "foundation" \? -1 : 1/);
  for (const rel of [PAGE, SHEET]) {
    assert.doesNotMatch(read(rel), /["']proteus["']|namespace\s*===\s*["']/, `${rel}: no namespace literal`);
  }
});

test("origin and role tone are presentation only — never used by the server actions", () => {
  const actions = read("app/actions/tenant-role-permissions.ts");
  assert.doesNotMatch(actions, /foundationPermissionIds|origin|roleBadgeTone/);
});

test("the origin chip uses theme tokens only — neutral for Foundation, primary tint for Product", () => {
  const src = read(SHEET);
  assert.match(src, /variant=\{group\.origin === "product" \? "outline" : "secondary"\}/);
  assert.match(src, /group\.origin === "product" \? "border-primary\/40 bg-primary\/10 text-foreground" : undefined/);
  assert.match(src, /t\("permissionsSheet\.originProduct"\)/);
  assert.match(src, /t\("permissionsSheet\.originFoundation"\)/);
  for (const rel of [PAGE, SHEET]) {
    const s = read(rel);
    assert.doesNotMatch(s, /#[0-9a-fA-F]{3,8}\b|rgb\(|hsl\(|oklch\(/, `${rel}: no literal colors`);
    assert.doesNotMatch(s, /\b(?:bg|text|border)-(?:red|orange|amber|yellow|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|pink|rose|slate|gray|zinc|neutral|stone)-\d{2,3}\b/, `${rel}: no palette colors`);
  }
});

// ---------------------------------------------------------------------------
// Roles table
// ---------------------------------------------------------------------------

test("roles use the shared stage-1 RoleBadge (OWNER / ADMIN / MEMBER / additional roles) in the table and the sheet", () => {
  assert.match(read(PAGE), /<RoleBadge role=\{\{ key: role\.key, name: role\.name, protected: role\.protected \}\} \/>/);
  assert.match(read(SHEET), /<RoleBadge role=\{\{ key: role\.key, name: role\.name, protected: false \}\} \/>/);
});

test("the table aligns edge cells with the section header and moves the permission summary under the role on phones", () => {
  const src = read(PAGE);
  assert.match(src, /<TableHead className="pl-4">\{t\("columnName"\)\}<\/TableHead>/);
  assert.match(src, /<TableHead className="hidden sm:table-cell">\{t\("columnPermissions"\)\}<\/TableHead>/);
  assert.match(src, /<span className="sr-only">\{t\("columnActions"\)\}<\/span>/);
  assert.match(src, /<p className="mt-1 text-sm text-muted-foreground sm:hidden">\{summary\}<\/p>/);
  // long role names truncate on phones instead of pushing the action off-screen
  assert.match(src, /<TableCell className="max-w-0 py-3 pl-4 whitespace-normal sm:max-w-none">/);
  assert.match(src, /<TableCell className="hidden py-3 text-sm text-muted-foreground sm:table-cell">\{summary\}<\/TableCell>/);
});

test("\"Edit permissions\" is a compact outline button (icon-only on phones) whose accessible name includes the role", () => {
  const src = read(SHEET);
  assert.match(src, /<Button variant="outline" size="sm" aria-label=\{t\("editPermissionsLabel", \{ name: role\.name \}\)\}>/);
  assert.match(src, /<span className="sr-only sm:not-sr-only sm:whitespace-nowrap">\{t\("editPermissions"\)\}<\/span>/);
});

test("permissionCount uses ICU plurals in both locales", () => {
  for (const locale of ["en-US", "pt-BR"]) {
    const roles = JSON.parse(read(`messages/${locale}.json`)).workspace.roles;
    assert.match(roles.permissionCount, /\{count, plural, =0 \{[^}]+\} one \{# [^}]+\} other \{# [^}]+\}\}/, locale);
    assert.match(roles.editPermissionsLabel, /\{name\}/, locale);
    assert.match(roles.permissionsSheet.summary, /\{granted\}[\s\S]*\{total\}/, locale);
  }
});

// ---------------------------------------------------------------------------
// Sheet hierarchy and list legibility
// ---------------------------------------------------------------------------

test("the sheet header carries the role identity and a granted/total summary; the dialog name still includes the role", () => {
  const src = read(SHEET);
  assert.match(src, /<span className="sr-only"> — \{role\.name\}<\/span>/);
  assert.match(src, /t\("permissionsSheet\.summary", \{ granted: grantedCount, total \}\)/);
  const headerStart = src.indexOf("<SheetHeader");
  const headerEnd = src.indexOf("</SheetHeader>");
  assert.ok(src.indexOf("<RoleBadge", headerStart) < headerEnd, "role identity sits in the fixed header");
});

test("each namespace group is a labelled h3 section with its own granted/total count", () => {
  const src = read(SHEET);
  assert.match(src, /<section key=\{group\.namespace\} aria-labelledby=\{headingId\}/);
  assert.match(src, /<h3 id=\{headingId\} className="truncate font-mono text-xs font-medium text-muted-foreground">/);
  assert.match(src, /\{groupGranted\}\/\{group\.permissions\.length\}/);
  assert.doesNotMatch(src, /FormSection/, "no h2 FormSection nested under the dialog's h2 title");
});

test("each permission leads with its human description, then its id; granted rows are marked visually AND for screen readers", () => {
  const src = read(SHEET);
  const desc = src.indexOf("{permission.description}");
  const id = src.indexOf("{permission.id}</span>");
  assert.ok(desc > 0 && desc < id, "description before id");
  assert.match(src, /isGranted \? "border-primary\/40 bg-primary\/5" : "border-border"/);
  assert.match(src, /\{isGranted \? <span className="sr-only">\{t\("permissionsSheet\.grantedStatus"\)\}<\/span> : null\}/);
});
