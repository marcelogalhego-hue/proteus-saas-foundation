import { CircleCheck, CircleX } from "lucide-react";
import Link from "next/link";
import { headers } from "next/headers";
import { getTranslations } from "next-intl/server";

import { getAuthenticatedActor } from "@proteus/auth/server";
import { Button } from "@/components/ui/button";
import { ResendVerificationButton } from "@/components/auth/resend-verification-button";

/**
 * Reached only via Better Auth's own GET /api/auth/verify-email callback
 * redirect (see packages/auth/AGENTS.md) — never carries the raw token,
 * only success (no query params) or `?error=CODE` on failure. Verification
 * itself already happened server-side before this redirect; this page is
 * purely the confirmation screen the task asks for ("o usuário deve
 * entender claramente o que aconteceu").
 */
export default async function VerifyEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  const actor = await getAuthenticatedActor(await headers());
  const t = await getTranslations("auth.emailVerification");

  if (error) {
    return (
      <div className="flex flex-col items-center gap-4 text-center">
        <CircleX aria-hidden="true" className="size-10 text-destructive" />
        <div>
          <h1 className="text-xl font-semibold tracking-tight">{t("invalidTitle")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t("invalidDescription")}</p>
        </div>
        {actor ? (
          <ResendVerificationButton email={actor.user.email} size="lg" />
        ) : (
          <Link href="/login">
            <Button size="lg">{t("goToSignIn")}</Button>
          </Link>
        )}
      </div>
    );
  }

  // No `?error=` means Better Auth's own callback considered the token
  // valid — but that callback also only ever reaches this page after
  // `autoSignInAfterVerification` has attached a session (reusing one or
  // creating a fresh one). No `actor` here means this wasn't actually
  // reached via that redirect (e.g. someone typed the URL directly) — show
  // a neutral state rather than falsely claiming success.
  if (!actor) {
    return (
      <div className="flex flex-col items-center gap-4 text-center">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">{t("nothingTitle")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t("nothingDescription")}</p>
        </div>
        <Link href="/login">
          <Button size="lg">{t("goToSignIn")}</Button>
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center gap-4 text-center">
      <CircleCheck aria-hidden="true" className="size-10 text-success" />
      <div>
        <h1 className="text-xl font-semibold tracking-tight">{t("verifiedTitle")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t("verifiedDescription")}</p>
      </div>
      <Link href="/">
        <Button size="lg">{t("goToDashboard")}</Button>
      </Link>
    </div>
  );
}
