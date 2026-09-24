// Admin UI Polish v1 — Members + Manage Access. Presentation only.
//  1. REAL behavior tests of the pure helpers in `lib/role-badge.ts`.
//  2. Source-level checks that badges use theme tokens only (no hardcoded or
//     Product colors), the row action is a compact outline button with an
//     accessible name, and the sheet's identity/section hierarchy is present.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = (rel) => readFileSync(root + rel, "utf8");

async function loadTs(rel) {
  const { outputText } = ts.transpileModule(read(rel), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  return import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);
}

const { roleBadgeTone, memberInitials } = await loadTs("lib/role-badge.ts");

const BADGE = "components/workspace/role-badge.tsx";
const IDENTITY = "components/workspace/member-identity.tsx";
const SHEET = "components/workspace/manage-access-sheet.tsx";
const PAGE = "app/workspace/members/page.tsx";

// ---------------------------------------------------------------------------
// Behavior
// ---------------------------------------------------------------------------

test("roleBadgeTone: any protected role (OWNER / system / grants-all) is 'protected', whatever its key", () => {
  assert.equal(roleBadgeTone({ key: "owner", protected: true }), "protected");
  assert.equal(roleBadgeTone({ key: "sysrole", protected: true }), "protected");
  assert.equal(roleBadgeTone({ key: "admin", protected: true }), "protected");
});

test("roleBadgeTone: Foundation ADMIN is 'elevated'; MEMBER, Product roles and key-less roles are 'standard'", () => {
  assert.equal(roleBadgeTone({ key: "admin", protected: false }), "elevated");
  assert.equal(roleBadgeTone({ key: "member", protected: false }), "standard");
  assert.equal(roleBadgeTone({ key: "pilot", protected: false }), "standard");
  assert.equal(roleBadgeTone({ protected: false }), "standard");
});

test("memberInitials: first + last initials, single names, extra whitespace, and email fallback", () => {
  assert.equal(memberInitials("Ada Lovelace", "ada@example.com"), "AL");
  assert.equal(memberInitials("  maria  da  silva ", "m@example.com"), "MS");
  assert.equal(memberInitials("Cher", "cher@example.com"), "C");
  assert.equal(memberInitials("   ", "zoe@example.com"), "ZO");
});

// ---------------------------------------------------------------------------
// Theme-aware badges
// ---------------------------------------------------------------------------

test("role badges use theme tokens only — no hardcoded colors, palette utilities or Product styling", () => {
  for (const rel of [BADGE, IDENTITY]) {
    const src = read(rel);
    assert.doesNotMatch(src, /#[0-9a-fA-F]{3,8}\b|rgb\(|hsl\(|oklch\(/, `${rel}: no literal colors`);
    assert.doesNotMatch(
      src,
      /\b(?:bg|text|border)-(?:red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone)-\d{2,3}\b/,
      `${rel}: no raw Tailwind palette colors`,
    );
    assert.doesNotMatch(src, /pilotapp/i, rel);
  }
  const src = read(BADGE);
  assert.match(src, /protected: "border-primary\/40 bg-primary\/10 text-foreground"/);
  assert.match(src, /elevated: "border-information\/40 bg-information\/10 text-foreground"/);
  assert.match(src, /variant=\{tone === "standard" \? "secondary" : "outline"\}/);
  assert.match(src, /data-tone="none" variant="outline" className="border-dashed text-muted-foreground"/);
});

test("the badge tone is presentation only — never used for an access decision anywhere in this slice", () => {
  for (const rel of [PAGE, SHEET, "app/actions/tenant-members.ts"]) {
    assert.doesNotMatch(read(rel), /roleBadgeTone/, `${rel} must not branch on the visual tone`);
  }
});

// ---------------------------------------------------------------------------
// Row action + sheet hierarchy
// ---------------------------------------------------------------------------

test("\"Manage access\" is a compact outline button whose accessible name includes the member", () => {
  const src = read(SHEET);
  assert.match(src, /<Button variant="outline" size="sm" aria-label=\{t\("triggerLabel", \{ name: member\.name \}\)\}>/);
  for (const locale of ["en-US", "pt-BR"]) {
    const m = JSON.parse(read(`messages/${locale}.json`)).workspace.members.manageAccess;
    assert.match(m.triggerLabel, /\{name\}/, locale);
  }
});

test("the sheet header carries the member identity; sections are labelled h3s under the dialog title", () => {
  const src = read(SHEET);
  assert.match(src, /<MemberIdentity name=\{member\.name\} email=\{member\.email\} size="lg" \/>/);
  assert.match(src, /<span className="sr-only"> — \{member\.name\}<\/span>/, "the dialog's accessible name still includes the member");
  assert.match(src, /<section aria-labelledby="manage-access-current"/);
  assert.match(src, /<section aria-labelledby="manage-access-available"/);
  assert.match(src, /<h3 id="manage-access-current"/);
  assert.match(src, /<h3 id="manage-access-available"/);
});

test("an assigned available role is marked visually AND for screen readers", () => {
  const src = read(SHEET);
  assert.match(src, /role\.assigned \? "border-primary\/40 bg-primary\/5" : "border-border"/);
  assert.match(src, /\{role\.assigned \? <span className="sr-only">\{t\("assignedStatus"\)\}<\/span> : null\}/);
});

test("the members table aligns its edge cells with the section header (pl-4 / pr-4) and wraps member cells on mobile", () => {
  const src = read(PAGE);
  assert.match(src, /<TableHead className="pl-4">\{tMembers\("columnMember"\)\}<\/TableHead>/);
  assert.match(src, /<TableCell className="max-w-0 py-3 pl-4 whitespace-normal sm:max-w-none">/);
  assert.match(src, /<TableHead className="pl-4">\{tMembers\("invites\.columnEmail"\)\}<\/TableHead>/);
});
