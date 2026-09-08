import { AppearanceSelector } from "@/components/theme/appearance-selector";
import { LanguageSwitcher } from "@/components/shell/language-switcher";
import { MobileNav } from "@/components/shell/mobile-nav";
import { UserMenu } from "@/components/shell/user-menu";

/**
 * Top bar (Section 11): slim, holds only global concerns — page context,
 * the temporary appearance selector, and the account area (now backed by
 * a real authenticated session, see `UserMenu`).
 */
export function Topbar({
  pageTitle,
  user,
}: {
  pageTitle: string;
  user: { name: string | null; email: string; emailVerified: boolean };
}) {
  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border bg-background px-4">
      <MobileNav />
      <h1 className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
        {pageTitle}
      </h1>
      <LanguageSwitcher />
      <AppearanceSelector />
      <UserMenu name={user.name} email={user.email} />
    </header>
  );
}
