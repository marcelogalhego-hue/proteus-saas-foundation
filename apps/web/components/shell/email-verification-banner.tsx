import { TriangleAlert } from "lucide-react";
import { getTranslations } from "next-intl/server";

import { ResendVerificationButton } from "@/components/auth/resend-verification-button";

/**
 * Discreet, non-blocking notice (Section 5 of the task this was built for
 * — see AGENTS.md's unverified-email policy note): login is allowed with
 * an unverified email, this just makes the state visible. Not a modal, not
 * a redirect, nothing blocked.
 */
export async function EmailVerificationBanner({ email }: { email: string }) {
  const t = await getTranslations("shell.emailVerificationBanner");

  return (
    <div className="flex flex-col items-start gap-2 border-b border-warning/30 bg-warning/10 px-4 py-2.5 text-sm sm:flex-row sm:items-center sm:justify-between">
      {/* Foreground text on the warning tint (text-warning alone is too faint on light presets). */}
      <div className="flex items-center gap-2 text-foreground">
        <TriangleAlert aria-hidden="true" className="size-4 shrink-0 text-warning" />
        <span>{t("message")}</span>
      </div>
      <ResendVerificationButton email={email} />
    </div>
  );
}
