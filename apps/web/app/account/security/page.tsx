import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";

import { getAuthenticatedActor } from "@proteus/auth/server";
import { AppShell } from "@/components/shell/app-shell";
import { TwoFactorPanel } from "@/components/account/two-factor-panel";

/**
 * Minimal account-security area (this task's explicit scope — not a full
 * account/profile module, see AGENTS.md). Server-guarded the same way as
 * `/`: no session → `/login`. Reauthentication for the sensitive actions
 * themselves (enable/disable/regenerate) happens per-action, via password,
 * inside `TwoFactorPanel` — not as a page-level "recent login" gate.
 */
export default async function AccountSecurityPage() {
  const actor = await getAuthenticatedActor(await headers());
  if (!actor) {
    redirect("/login");
  }

  const t = await getTranslations("account.security");

  return (
    <AppShell
      pageTitle={t("title")}
      user={{
        name: actor.user.name,
        email: actor.user.email,
        emailVerified: actor.user.emailVerified,
      }}
    >
      <div className="mx-auto flex max-w-2xl flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">{t("title")}</h2>
          <p className="text-sm text-muted-foreground">{t("subtitle")}</p>
        </div>
        <TwoFactorPanel initiallyEnabled={actor.user.twoFactorEnabled} />
      </div>
    </AppShell>
  );
}
