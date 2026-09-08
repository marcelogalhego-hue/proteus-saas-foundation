import type { LucideIcon } from "lucide-react";
import { Activity, LayoutDashboard, Settings, Shapes } from "lucide-react";

export type NavItem = {
  href: string;
  /** A key under the `navigation` message namespace, e.g. "overview". */
  labelKey: "overview" | "workspace" | "activity" | "settings";
  icon: LucideIcon;
};

// Placeholder navigation content only (Proteus core, no product domain).
// A consuming product may relabel/reorder this content, never the shell
// mechanism itself (docs/design/PROTEUS_DESIGN_SYSTEM.md, Section 15).
// Labels are translation keys, not literal strings — see docs/I18N.md.
export const NAV_ITEMS: NavItem[] = [
  { href: "/", labelKey: "overview", icon: LayoutDashboard },
  { href: "/workspace", labelKey: "workspace", icon: Shapes },
  { href: "/activity", labelKey: "activity", icon: Activity },
  { href: "/settings", labelKey: "settings", icon: Settings },
];
