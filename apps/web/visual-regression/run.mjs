// Visual regression harness for the admin screens (see README.md).
// Usage (from apps/web):  node visual-regression/run.mjs [--only <substring>]
// Exit code 1 when any layout/state assertion fails.

import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";

import { buildScenarios } from "./scenarios.mjs";
import { primitiveClasses, seedState, stubModules, uiShim } from "./shims.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const web = resolve(here, "..");
const uiSrc = resolve(web, "../../packages/ui/src");
const out = join(here, ".output");
const only = process.argv.includes("--only") ? process.argv[process.argv.indexOf("--only") + 1] : null;

const req = createRequire(join(web, "package.json"));
const pkg = (spec) => pathToFileURL(req.resolve(spec)).href;
const ts = req("typescript");
const read = (p) => readFileSync(p, "utf8");

// ---- 1. transpile the real app components (flat .output/app__*.mjs) ------
const APP_FILES = [
  "lib/utils.ts", "lib/role-badge.ts", "lib/nav-active.ts",
  "components/workspace/role-badge.tsx", "components/workspace/member-identity.tsx",
  "components/workspace/manage-access-sheet.tsx", "components/workspace/role-permissions-sheet.tsx",
  "components/workspace/invite-member-sheet.tsx", "components/workspace/revoke-invite-button.tsx",
  "components/shell/sidebar.tsx", "components/shell/sidebar-nav.tsx", "components/shell/nav-items.ts",
  "components/shell/brand-mark.tsx", "components/shell/topbar.tsx", "components/shell/language-switcher.tsx",
  "components/shell/user-menu.tsx", "components/shell/mobile-nav.tsx",
  "components/theme/appearance-selector.tsx", "components/theme/preset-constants.ts", "components/theme/preset-provider.tsx",
];
const flat = (rel) => `app__${rel.replace(/\.(tsx|ts)$/, "").replaceAll("/", "__")}.mjs`;
const alias = Object.fromEntries(APP_FILES.map((f) => [`@/${f.replace(/\.(tsx|ts)$/, "")}`, `./${flat(f)}`]));
Object.assign(alias, {
  "@proteus/ui": "./ui-shim.mjs", "next/navigation": "./stub-navigation.mjs", "next/link": "./stub-link.mjs",
  "@proteus/auth/client": "./stub-auth.mjs",
});

rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, "shots"), { recursive: true });
for (const rel of APP_FILES) {
  let js = ts.transpileModule(read(join(web, rel)), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  js = seedState(js).replace(/from "([^"]+)"/g, (_m, spec) => {
    if (alias[spec]) return `from "${alias[spec]}"`;
    if (spec.startsWith("@/app/actions/")) return 'from "./stub-actions.mjs"';
    if (spec.startsWith(".")) {
      const target = relative(web, resolve(dirname(join(web, rel)), spec)).replace(/\.(tsx|ts|js)$/, "");
      const hit = APP_FILES.find((f) => f.replace(/\.(tsx|ts)$/, "") === target);
      if (!hit) throw new Error(`unmapped relative import ${spec} in ${rel}`);
      return `from "./${flat(hit)}"`;
    }
    if (spec.startsWith("@/")) throw new Error(`add ${spec} (imported by ${rel}) to APP_FILES`);
    return `from "${pkg(spec)}"`;
  });
  writeFileSync(join(out, flat(rel)), js);
}
for (const [name, src] of Object.entries(stubModules(pkg))) writeFileSync(join(out, name), src);
const cls = (file, slot) => primitiveClasses(uiSrc, read, file, slot);
writeFileSync(join(out, "ui-shim.mjs"), uiShim(pkg, {
  sheetOverlay: cls("sheet.tsx", "sheet-overlay"), sheetContent: cls("sheet.tsx", "sheet-content"),
  menuContent: cls("dropdown-menu.tsx", "dropdown-menu-content"), menuLabel: cls("dropdown-menu.tsx", "dropdown-menu-label"),
  menuSeparator: cls("dropdown-menu.tsx", "dropdown-menu-separator"), menuItem: cls("dropdown-menu.tsx", "dropdown-menu-item"),
  popoverContent: cls("popover.tsx", "popover-content"),
  dialogOverlay: cls("alert-dialog.tsx", "alert-dialog-overlay"), dialogContent: cls("alert-dialog.tsx", "alert-dialog-content"),
}));

// ---- 2. render scenarios × themes to static HTML -------------------------
const messages = { "en-US": JSON.parse(read(join(web, "messages/en-US.json"))), "pt-BR": JSON.parse(read(join(web, "messages/pt-BR.json"))) };
const load = (name) => import(pathToFileURL(join(out, name === "ui-shim" ? "ui-shim.mjs" : `app__${name.replaceAll("/", "__")}.mjs`)).href);
const toastClasses = {
  viewport: cls("toast.tsx", "toast-viewport"), toast: cls("toast.tsx", "toast"), title: cls("toast.tsx", "toast-title"),
  description: cls("toast.tsx", "toast-description"), close: cls("toast.tsx", "toast-close"),
};
const THEMES = [["slate", false], ["violet-bloom", true], ["neo-brutalism", false]];
const VIEWPORTS = { desktop: { width: 1280, height: 860 }, mobile: { width: 390, height: 844 } };

const scenarios = (await buildScenarios({ load, pkg, messages, toastClasses })).filter((s) => !only || s.name.includes(only));
const pages = [];
for (const s of scenarios) for (const [theme, dark] of THEMES) {
  const file = `${s.name}--${theme}${dark ? "-dark" : ""}.html`;
  writeFileSync(join(out, file), `<!doctype html><html data-theme="${theme}" class="${dark ? "dark" : ""}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="app.css"></head><body class="bg-background text-foreground antialiased">${s.body}</body></html>`);
  pages.push({ file, scenario: s });
}
writeFileSync(join(out, "markup.html"), scenarios.map((s) => s.body).join(""));

// ---- 3. compile the app's real theme CSS against that markup -------------
const tailwind = req("@tailwindcss/postcss");
const postcss = createRequire(req.resolve("@tailwindcss/postcss"))("postcss");
const css = await postcss([tailwind({ base: web })]).process(
  `@import "${join(web, "app/globals.css")}";\n@source "${join(out, "markup.html")}";\n`,
  { from: join(web, "app/__visual-regression.css") }, // virtual — never written
);
writeFileSync(join(out, "app.css"), css.css);

// ---- 4. screenshot + assert in headless Chromium --------------------------
const playwright = await import(process.env.PLAYWRIGHT_CORE_PATH ? pathToFileURL(join(process.env.PLAYWRIGHT_CORE_PATH, "index.mjs")).href : "playwright-core")
  .catch(() => { throw new Error("playwright-core not found: set PLAYWRIGHT_CORE_PATH or install it (see README.md)"); });
const browser = await playwright.chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--no-sandbox"] });

// Runs in the page. Plain function source (no bundler), browser globals via globalThis.
const MEASURE = `(() => {
  const w = globalThis, d = w.document, vw = w.innerWidth, vh = w.innerHeight, r = (e) => e.getBoundingClientRect();
  const inView = (e) => { const x = r(e); return x.width > 0 && x.left >= -0.5 && x.right <= vw + 0.5 && x.top >= -0.5 && x.bottom <= vh + 0.5; };
  const o = { overflowX: d.documentElement.scrollWidth > vw, dark: d.documentElement.classList.contains("dark") };
  o.rowActionsInView = [...d.querySelectorAll('[data-slot="table-body"] td:last-child button')].filter((b) => r(b).width > 0).every((b) => r(b).right <= vw + 0.5);
  const sheet = d.querySelector('[data-slot="sheet-content"]');
  if (sheet) {
    const hd = sheet.querySelector('[data-slot="sheet-header"]'), ft = sheet.querySelector('[data-slot="sheet-footer"]');
    o.sheetHeaderInView = !hd || inView(hd);
    o.sheetFooterInView = !ft || (inView(ft) && [...ft.querySelectorAll("button")].every(inView));
  }
  o.overlaysInView = [...d.querySelectorAll('[data-overlay], [data-slot="toast"]')].every(inView);
  const header = d.querySelector("header");
  if (header) o.topbarHeights = [...new Set([...header.querySelectorAll(':scope > button, :scope > div > button, :scope > div > [data-slot="select-trigger"]')]
    .filter((e) => r(e).width > 0 && !e.closest('[data-slot="sheet-content"]')).map((e) => Math.round(r(e).height)))].join(",");
  o.spinner = !!d.querySelector("svg.animate-spin");
  o.invalidField = !!d.querySelector('[aria-invalid="true"]');
  // form/dialog-level alert (field errors are measured separately via invalidField)
  o.alert = !!d.querySelector('[data-overlay] [role="alert"]:not([data-slot="form-field-group-error"]), [data-slot="sheet-content"] [role="alert"]:not([data-slot="form-field-group-error"])');
  o.activeNav = [...d.querySelectorAll("nav")].filter((n) => r(n).width > 0).flatMap((n) => [...n.querySelectorAll('[aria-current="page"]')].map((a) => a.textContent.trim())).join("|");
  return o;
})()`;

let failures = 0, checks = 0;
for (const { file, scenario } of pages) {
  for (const [vn, vp] of Object.entries(VIEWPORTS)) {
    if (scenario.viewports && !scenario.viewports.includes(vn)) continue;
    const page = await browser.newPage({ viewport: vp });
    await page.goto(pathToFileURL(join(out, file)).href);
    await page.waitForTimeout(450); // let enter animations (fade/zoom-in) settle
    const m = await page.evaluate(MEASURE);
    const e = scenario.expect ?? {};
    const problems = [];
    if (m.dark !== file.includes("-dark")) problems.push(`color mode: dark=${m.dark}`);
    if (m.overflowX) problems.push("horizontal overflow");
    if (!m.rowActionsInView) problems.push("row action off-screen");
    if (m.sheetHeaderInView === false) problems.push("sheet header not in view");
    if (m.sheetFooterInView === false) problems.push("sheet footer/buttons not in view");
    if (!m.overlaysInView) problems.push("overlay not fully in view");
    for (const k of ["spinner", "invalidField", "alert"]) if (k in e && m[k] !== e[k]) problems.push(`${k}: expected ${e[k]}, got ${m[k]}`);
    if (e.topbar && m.topbarHeights !== (vn === "mobile" ? "44" : "36")) problems.push(`top-bar control heights ${m.topbarHeights}`);
    const expectNav = e.activeNav && (vn === "desktop" || scenario.name.includes("mobile-nav")) ? e.activeNav : null;
    if (expectNav && m.activeNav !== expectNav && !(scenario.name.endsWith("ptBR") && m.activeNav)) problems.push(`active nav "${m.activeNav}"`);
    checks++;
    if (problems.length) { failures++; console.log(`FAIL ${file.replace(".html", "")} ${vn}: ${problems.join("; ")}`); }
    await page.screenshot({ path: join(out, "shots", `${file.replace(".html", "")}-${vn}.png`) });
    await page.close();
  }
}
await browser.close();
console.log(`\n${checks - failures}/${checks} checks passed · ${scenarios.length} scenarios × ${THEMES.length} themes · screenshots: ${relative(process.cwd(), join(out, "shots"))}`);
process.exit(failures ? 1 : 0);
