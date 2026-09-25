// Harness-only stand-ins, written into .output/ next to the transpiled app
// code. They replace what cannot run in a plain Node SSR render:
//  - Next.js router/link, server actions and the auth client (stubs);
//  - overlays that Radix only mounts client-side through a portal (Sheet,
//    DropdownMenu, Popover, AlertDialog): drawn inline, FORCED OPEN per
//    scenario, with class strings read from @proteus/ui's source so they
//    cannot drift;
//  - SelectValue, which Radix fills in the browser only: shows the label.
// Everything else is the real @proteus/ui and the real app component.

const ACTIONS = [
  "assignMemberRoleAction", "unassignMemberRoleAction",
  "createTenantInviteAction", "revokeTenantInviteAction",
  "grantRolePermissionAction", "revokeRolePermissionAction", "setLocale",
];

export function stubModules(pkg) {
  const J = pkg("react/jsx-runtime");
  return {
    "stub-navigation.mjs": `export function usePathname(){ return globalThis.__VR__?.path ?? "/"; }\nexport function useRouter(){ return { refresh(){}, push(){} }; }\n`,
    "stub-link.mjs": `import { jsx } from "${J}";\nexport default function Link({ href, children, ...p }){ return jsx("a", { href, ...p, children }); }\n`,
    "stub-auth.mjs": `export async function signOut(){}\n`,
    "stub-actions.mjs": ACTIONS.map((n) => `export async function ${n}(){ return { ok: true }; }`).join("\n") + "\n",
  };
}

/** Class strings of a primitive, read from @proteus/ui's source (cn's first argument). */
export function primitiveClasses(uiSrcDir, readFile, file, slot) {
  const src = readFile(`${uiSrcDir}/components/ui/${file}`);
  const at = src.indexOf(`data-slot="${slot}"`);
  if (at < 0) throw new Error(`no data-slot="${slot}" in ${file}`);
  const m = src.slice(at).match(/cn\(\s*"([^"]+)"/);
  if (!m) throw new Error(`no cn("...") after ${slot} in ${file}`);
  return m[1];
}

export function uiShim(pkg, classes) {
  const J = pkg("react/jsx-runtime"), R = pkg("react"), UI = pkg("@proteus/ui"), CN = pkg("cn"), LU = pkg("lucide-react");
  return `
import { jsx, jsxs, Fragment } from "${J}";
import * as React from "${R}";
import * as UI from "${UI}";
import { XIcon } from "${LU}";
import { cn } from "${CN}";
export * from "${UI}";
const open = (k) => globalThis.__VR__?.open === k;
const C = ${JSON.stringify(classes)};
const SelCtx = React.createContext(null);
export function Select(props) { return jsx(SelCtx.Provider, { value: props.value, children: jsx(UI.Select, props) }); }
export function SelectValue(props) { const v = React.useContext(SelCtx); return jsx("span", { "data-slot": "select-value", className: props.className, children: (globalThis.__VR__?.labels || {})[v] ?? v }); }

export function Sheet(props) { return jsx(UI.Sheet, open("sheet") || open("mobilenav") ? { ...props, open: true } : props); }
export function SheetContent({ className, children, side = "right" }) {
  if (!open("sheet") && !open("mobilenav")) return null;
  return jsxs(Fragment, { children: [
    jsx("div", { "data-slot": "sheet-overlay", className: C.sheetOverlay }),
    jsxs("div", { role: "dialog", "data-slot": "sheet-content", "data-side": side, className: cn(C.sheetContent, className), children: [
      children,
      jsx(UI.Button, { variant: "ghost", className: "absolute top-3 right-3", size: "icon-sm", children: [jsx(XIcon, {}, "x"), jsx("span", { className: "sr-only", children: "Close" }, "s")] }),
    ] }),
  ] });
}

export function DropdownMenu(props) { return jsx(UI.DropdownMenu, open("user") ? { ...props, open: true, modal: false } : props); }
export function DropdownMenuContent({ className, children }) {
  if (!open("user")) return null;
  return jsx("div", { role: "menu", "data-slot": "dropdown-menu-content", "data-overlay": "", className: cn("fixed top-13 right-2", C.menuContent, className), children });
}
export function DropdownMenuLabel({ className, ...p }) { return jsx("div", { "data-slot": "dropdown-menu-label", className: cn(C.menuLabel, className), ...p }); }
export function DropdownMenuSeparator({ className }) { return jsx("div", { role: "separator", className: cn(C.menuSeparator, className) }); }
export function DropdownMenuItem({ asChild, className, children, disabled, onSelect, ...p }) {
  if (asChild && React.isValidElement(children)) return React.cloneElement(children, { role: "menuitem", className: cn(C.menuItem, className, children.props.className) });
  return jsx("div", { role: "menuitem", "data-disabled": disabled ? "" : undefined, className: cn(C.menuItem, className), ...p, children });
}

export function Popover(props) { return jsx(UI.Popover, open("appearance") ? { ...props, open: true } : props); }
export function PopoverContent({ className, children }) {
  if (!open("appearance")) return null;
  return jsx("div", { "data-slot": "popover-content", "data-overlay": "", className: cn("fixed top-13 right-2", C.popoverContent, className), children });
}

// AlertDialog: Root stays real (context for Title/Description); Content, Action
// and Cancel are drawn inline because Radix mounts them through a portal.
export function AlertDialog(props) { return jsx(UI.AlertDialog, open("dialog") ? { ...props, open: true } : props); }
export function AlertDialogContent({ className, children }) {
  if (!open("dialog")) return null;
  return jsxs(Fragment, { children: [
    jsx("div", { "data-slot": "alert-dialog-overlay", className: C.dialogOverlay }),
    jsx("div", { role: "alertdialog", "data-slot": "alert-dialog-content", "data-overlay": "", className: cn(C.dialogContent, className), children }),
  ] });
}
export function AlertDialogAction({ className, variant = "default", ...p }) {
  return jsx("button", { type: "button", "data-slot": "alert-dialog-action", "data-variant": variant, "data-size": "default", className: cn(UI.buttonVariants({ variant }), className), ...p });
}
export function AlertDialogCancel({ className, ...p }) {
  return jsx("button", { type: "button", "data-slot": "alert-dialog-cancel", "data-variant": "outline", "data-size": "default", className: cn(UI.buttonVariants({ variant: "outline" }), className), ...p });
}
`;
}

/** Scenario-controlled component state (harness only): seeds useState/useTransition. */
export function seedState(js) {
  let out = js.replace(/const \[(\w+), (\w+)\] = useState\(([^;]*)\);/g, (_m, name, setter, init) =>
    `const [${name}, ${setter}] = useState(__vrSeed("${name}", ${init || "undefined"}));`);
  out = out.replace(/const \[isPending, startTransition\] = useTransition\(\);/,
    `const [__vrPending, startTransition] = useTransition(); const isPending = __vrSeed("isPending", __vrPending);`);
  if (out !== js) out = `const __vrSeed = (k, v) => (globalThis.__VR__?.seed && k in globalThis.__VR__.seed ? globalThis.__VR__.seed[k] : v);\n` + out;
  return out;
}
