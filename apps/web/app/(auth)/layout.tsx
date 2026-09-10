import type { ReactNode } from "react";

import { BrandMark } from "@/components/shell/brand-mark";
import { PoweredBy } from "@/components/shell/powered-by";

/**
 * Shared shell for the unauthenticated auth screens (/login, /signup).
 * Deliberately not the AppShell (no sidebar/topbar — there is no session
 * yet) and deliberately not a heavy card — just the brand mark and a
 * narrow, centered column, matching the rest of Proteus's restrained
 * visual language (docs/design/PROTEUS_DESIGN_SYSTEM.md).
 */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <div className="px-4 pt-6 sm:px-6 lg:px-8">
        <BrandMark />
      </div>
      <div className="flex flex-1 items-center justify-center px-4 py-10">
        <div className="w-full max-w-sm">{children}</div>
      </div>
      <PoweredBy />
    </div>
  );
}
