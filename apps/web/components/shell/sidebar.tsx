import { BrandMark } from "@/components/shell/brand-mark";
import { SidebarNav } from "@/components/shell/sidebar-nav";

/**
 * Desktop sidebar (docs/design/PROTEUS_DESIGN_SYSTEM.md, Section 11).
 * Fixed, narrow, visually secondary to content — never removed outright on
 * desktop. Hidden below `md`; see mobile-nav.tsx for the small-screen
 * equivalent (a Sheet, not a second implementation of the nav itself).
 *
 * Deliberately not built on shadcn's official Sidebar/SidebarProvider block:
 * that primitive brings its own token namespace, cookie-based persisted
 * state, and keyboard-shortcut machinery this evaluation build doesn't need
 * yet ("estrutura pronta para collapse, sem exagerar na implementação").
 * `<SidebarNav>` is deliberately separated from this width/chrome wrapper so
 * a future icon-only collapsed rail can reuse it without a rewrite.
 */
export function Sidebar() {
  return (
    <aside className="hidden w-60 shrink-0 border-r border-border bg-surface md:flex md:flex-col">
      <div className="flex h-14 items-center border-b border-border px-4">
        <BrandMark />
      </div>
      <div className="flex-1 overflow-y-auto py-3">
        <SidebarNav />
      </div>
    </aside>
  );
}
