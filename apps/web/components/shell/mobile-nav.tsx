"use client";

import { useState } from "react";
import { Menu } from "lucide-react";
import { useTranslations } from "next-intl";

import { Button, Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@proteus/ui";
import { BrandMark } from "@/components/shell/brand-mark";
import { SidebarNav } from "@/components/shell/sidebar-nav";

/**
 * Mobile equivalent of components/shell/sidebar.tsx (Section 11 — sidebar
 * "must never dominate the composition" and collapses to an overlay/drawer
 * below the md breakpoint). Reuses <SidebarNav>; no separate nav
 * implementation for mobile.
 */
export function MobileNav() {
  const [open, setOpen] = useState(false);
  const t = useTranslations("navigation");

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="size-11 text-muted-foreground hover:text-foreground md:hidden"
          aria-label={t("openNavigation")}
        >
          <Menu aria-hidden="true" />
        </Button>
      </SheetTrigger>
      <SheetContent side="left" className="w-72 bg-surface p-0">
        {/* Same h-14 brand row as the desktop sidebar and the top bar. */}
        <SheetHeader className="h-14 shrink-0 justify-center border-b border-border px-4 py-0">
          <SheetTitle asChild>
            <div>
              <BrandMark />
            </div>
          </SheetTitle>
        </SheetHeader>
        <div className="py-3">
          <SidebarNav onNavigate={() => setOpen(false)} />
        </div>
      </SheetContent>
    </Sheet>
  );
}
