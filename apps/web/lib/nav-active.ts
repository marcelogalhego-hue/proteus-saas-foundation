/**
 * Whether a navigation item is the active section for `pathname`: its own
 * page or any page beneath it (e.g. "Workspace" stays active on
 * /workspace/members and /workspace/roles). "/" only matches itself.
 * Presentation only.
 */
export function isNavItemActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}
