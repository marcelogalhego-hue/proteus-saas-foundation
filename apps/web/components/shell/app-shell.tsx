import type { ReactNode } from "react";

import { Sidebar } from "@/components/shell/sidebar";
import { Topbar } from "@/components/shell/topbar";
import { EmailVerificationBanner } from "@/components/shell/email-verification-banner";
import { PoweredBy } from "@/components/shell/powered-by";

/**
 * App Shell (Section 11): sidebar + top bar + main content. Structure and
 * proportions are identical across every Theme Preset and product accent
 * override — only colors/surface treatment change (Section 4).
 */
export function AppShell({
  pageTitle,
  user,
  children,
}: {
  pageTitle: string;
  user: { name: string | null; email: string; emailVerified: boolean };
  children: ReactNode;
}) {
  return (
    <div className="flex h-dvh overflow-hidden bg-background">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar pageTitle={pageTitle} user={user} />
        {!user.emailVerified ? <EmailVerificationBanner email={user.email} /> : null}
        <main className="flex-1 overflow-y-auto">{children}</main>
        <PoweredBy />
      </div>
    </div>
  );
}
