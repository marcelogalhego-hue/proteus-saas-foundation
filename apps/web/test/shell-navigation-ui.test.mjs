// Admin UI Polish v1 — stage 3: shell + navigation. Presentation only.
//  1. REAL behavior test of the active-section rule (`lib/nav-active.ts`).
//  2. Source-level checks: consistent quiet topbar controls, visible focus,
//     non-color active cue, theme tokens only, and no change to what the
//     menus/navigation actually do.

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

const { isNavItemActive } = await loadTs("lib/nav-active.ts");

const NAV = "components/shell/sidebar-nav.tsx";
const TOPBAR = "components/shell/topbar.tsx";
const LANG = "components/shell/language-switcher.tsx";
const USER = "components/shell/user-menu.tsx";
const APPEARANCE = "components/theme/appearance-selector.tsx";
const MOBILE = "components/shell/mobile-nav.tsx";
const SHELL_FILES = [NAV, TOPBAR, LANG, USER, APPEARANCE, MOBILE, "components/shell/sidebar.tsx"];

// ---------------------------------------------------------------------------
// Active section
// ---------------------------------------------------------------------------

test("isNavItemActive: a section stays active on its sub-pages", () => {
  assert.equal(isNavItemActive("/workspace", "/workspace"), true);
  assert.equal(isNavItemActive("/workspace/members", "/workspace"), true);
  assert.equal(isNavItemActive("/workspace/roles", "/workspace"), true);
});

test("isNavItemActive: \"/\" only matches itself, and prefixes must end at a path segment", () => {
  assert.equal(isNavItemActive("/", "/"), true);
  assert.equal(isNavItemActive("/workspace", "/"), false);
  assert.equal(isNavItemActive("/workspaces", "/workspace"), false);
  assert.equal(isNavItemActive("/settings-old", "/settings"), false);
  assert.equal(isNavItemActive("/activity", "/workspace"), false);
});

test("the sidebar uses isNavItemActive and marks the active item with aria-current, a primary bar and a primary icon — not color alone", () => {
  const src = read(NAV);
  assert.match(src, /import \{ isNavItemActive \} from "@\/lib\/nav-active";/);
  assert.match(src, /const isActive = isNavItemActive\(pathname, item\.href\);/);
  assert.match(src, /aria-current=\{isActive \? "page" : undefined\}/);
  assert.match(src, /before:absolute before:inset-y-2 before:left-0 before:w-0\.5 before:rounded-full before:bg-primary/);
  assert.match(src, /isActive \? "text-primary" : "text-muted-foreground group-hover\/nav:text-foreground"/);
});

test("navigation items and destinations are unchanged (no new nav controls or routes)", () => {
  const items = read("components/shell/nav-items.ts");
  for (const href of ['"/"', '"/workspace"', '"/activity"', '"/settings"']) assert.match(items, new RegExp(`href: ${href}`));
  assert.equal([...items.matchAll(/href: "/g)].length, 4);
});

// ---------------------------------------------------------------------------
// Focus + interaction states
// ---------------------------------------------------------------------------

test("sidebar links and every custom topbar trigger show a visible focus ring from the theme's ring token", () => {
  assert.match(read(NAV), /outline-none focus-visible:ring-3 focus-visible:ring-ring\/50/);
  assert.match(read(USER), /outline-none transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring\/50 data-\[state=open\]:bg-muted/);
  // Button (appearance, mobile nav) and SelectTrigger (language) carry the primitives' own focus-visible ring.
});

test("topbar controls share one quiet style: borderless ghost triggers, 44px on phones, 36px from md", () => {
  assert.match(read(APPEARANCE), /variant="ghost"\s*\n\s*size="icon"\s*\n\s*className="size-11 text-muted-foreground hover:text-foreground aria-expanded:text-foreground md:size-9"/);
  assert.match(read(MOBILE), /variant="ghost"\s*\n\s*size="icon"\s*\n\s*className="size-11 text-muted-foreground hover:text-foreground md:hidden"/);
  // SelectTrigger sizes itself with data-[size=default]:h-8 — a plain h-* would lose to that attribute variant.
  assert.match(read(LANG), /className="w-auto gap-1\.5 rounded-lg border-none bg-transparent px-2\.5 text-muted-foreground shadow-none! hover:bg-muted hover:text-foreground data-\[size=default\]:h-11 data-\[state=open\]:bg-muted md:data-\[size=default\]:h-9 dark:bg-transparent dark:hover:bg-muted"/);
  assert.match(read(USER), /h-11 items-center gap-2 rounded-lg px-1\.5[^"]*md:h-9/);
  assert.match(read(TOPBAR), /<div className="flex shrink-0 items-center gap-0\.5 sm:gap-1">/);
});

test("phones keep accessible names when labels are hidden (language value, user name)", () => {
  assert.match(read(LANG), /aria-label=\{t\("label"\)\}/);
  assert.match(read(LANG), /<SelectValue className="max-sm:sr-only" \/>/);
  assert.match(read(USER), /<span className="sr-only sm:hidden">\{t\("account"\)\}<\/span>/);
});

// ---------------------------------------------------------------------------
// Menus: same actions, clearer presentation
// ---------------------------------------------------------------------------

test("the user menu keeps exactly its two actions (Security, Sign out), now with icons and the account identity in the header", () => {
  const src = read(USER);
  assert.match(src, /<Link href="\/account\/security">\s*<ShieldCheck aria-hidden="true" \/>\s*\{tNav\("security"\)\}/);
  assert.match(src, /<DropdownMenuItem disabled=\{isSigningOut\} onSelect=\{handleSignOut\}>\s*<LogOut aria-hidden="true" \/>/);
  assert.equal([...src.matchAll(/<DropdownMenuItem\b/g)].length, 2);
  assert.match(src, /await signOut\(\);\s*router\.push\("\/login"\);\s*router\.refresh\(\);/, "sign-out flow unchanged");
});

test("the language switcher still sets the locale through the same action", () => {
  const src = read(LANG);
  assert.match(src, /await setLocale\(next as Locale\);\s*router\.refresh\(\);/);
  assert.match(src, /SUPPORTED_LOCALES\.map/);
});

test("the mobile nav brand row matches the desktop sidebar's h-14 row", () => {
  assert.match(read(MOBILE), /<SheetHeader className="h-14 shrink-0 justify-center border-b border-border px-4 py-0">/);
  assert.match(read("components/shell/sidebar.tsx"), /<div className="flex h-14 items-center border-b border-border px-4">/);
});

// ---------------------------------------------------------------------------
// Theme tokens only
// ---------------------------------------------------------------------------

test("shell controls use theme tokens only — no literal or raw palette colors (preset swatch colors come from preset data)", () => {
  for (const rel of SHELL_FILES) {
    const src = read(rel);
    assert.doesNotMatch(src, /#[0-9a-fA-F]{3,8}\b|rgb\(|hsl\(|oklch\(/, `${rel}: no literal colors`);
    assert.doesNotMatch(src, /\b(?:bg|text|border|ring)-(?:black|white)(?:\/\d+)?\b/, `${rel}: no black/white utilities`);
    assert.doesNotMatch(src, /\b(?:bg|text|border)-(?:red|orange|amber|yellow|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|pink|rose|slate|gray|zinc|neutral|stone)-\d{2,3}\b/, `${rel}: no palette colors`);
  }
  assert.match(read(APPEARANCE), /className="size-2\.5 rounded-full border border-foreground\/15"/);
});
