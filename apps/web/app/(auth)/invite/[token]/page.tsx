import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { CircleAlert, MailCheck, MailWarning } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";

import { getAuthenticatedActor } from "@proteus/auth/server";
import { createInviteService } from "@proteus/invites/server";
import { emailsMatch } from "@proteus/invites";
import { Button, LocalDateTime } from "@proteus/ui";
import { ResendVerificationButton } from "@/components/auth/resend-verification-button";
import { AcceptInviteButton } from "@/components/invite/accept-invite-button";
import { SwitchAccountButton } from "@/components/invite/switch-account-button";
import { decideInviteView } from "@/lib/invite-view";
import { withReturnTo } from "@/lib/return-to";

// The raw token is in this URL (ADR-015): keep it out of Referer headers and
// search indexes.
export const metadata: Metadata = {
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

const invites = createInviteService();
const MAX_TOKEN_LENGTH = 200;

/**
 * The canonical public tenant-invitation landing page (ADR-028, refining
 * ADR-015). It only ever COMPOSES existing capabilities: `resolveInvite`
 * (public, account-existence-neutral), the existing Auth pages (login /
 * signup / email verification, continued via `?returnTo=`), and the explicit
 * `acceptTenantInviteAction`. It creates no session, no membership and no
 * state of its own by being viewed.
 */
export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const t = await getTranslations("invite");

  const resolved =
    token.length > 0 && token.length <= MAX_TOKEN_LENGTH
      ? await invites.resolveInvite(token)
      : ({ usable: false } as const);

  if (!resolved.usable) {
    // Not found / expired / revoked / declined / already used — one neutral
    // state (ADR-015 §30); the page must not reveal which.
    return (
      <div className="flex flex-col items-center gap-4 text-center">
        <CircleAlert aria-hidden="true" className="size-10 text-destructive" />
        <div>
          <h1 className="text-xl font-semibold tracking-tight">{t("invalidTitle")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t("invalidDescription")}</p>
        </div>
        <Link href="/login">
          <Button size="lg" variant="outline">
            {t("goToSignIn")}
          </Button>
        </Link>
      </div>
    );
  }

  const actor = await getAuthenticatedActor(await headers());
  const returnTo = `/invite/${encodeURIComponent(token)}`;
  const state = decideInviteView({
    usable: true,
    hasActor: actor !== null,
    emailVerified: actor?.user.emailVerified ?? false,
    emailMatches: actor ? emailsMatch(actor.user.email, resolved.invitedEmail) : false,
  });

  // The expiry is shown in the viewer's own time zone (the server only knows UTC).
  const locale = await getLocale();

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">
          {t("joinTitle", { tenantName: resolved.tenantName })}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {t("invitedAs", { email: resolved.invitedEmail })}
        </p>
        {resolved.roleName ? (
          <p className="text-sm text-muted-foreground">{t("roleLine", { role: resolved.roleName })}</p>
        ) : null}
        <p className="text-sm text-muted-foreground">{t.rich("expiresLine", { date: () => <LocalDateTime value={resolved.expiresAt} locale={locale} /> })}</p>
      </div>

      {state === "sign-in-required" ? (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-muted-foreground">
            {t("signInPrompt", { email: resolved.invitedEmail })}
          </p>
          <Link href={withReturnTo("/login", returnTo, { email: resolved.invitedEmail })}>
            <Button size="lg" className="w-full">
              {t("signIn")}
            </Button>
          </Link>
          <Link href={withReturnTo("/signup", returnTo, { email: resolved.invitedEmail })}>
            <Button size="lg" variant="outline" className="w-full">
              {t("createAccount")}
            </Button>
          </Link>
        </div>
      ) : null}

      {state === "email-mismatch" && actor ? (
        <div className="flex flex-col gap-3">
          <div className="flex items-start gap-2 text-sm text-destructive" role="alert">
            <MailWarning aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <div>
              <p className="font-medium">{t("mismatchTitle")}</p>
              <p className="text-muted-foreground">
                {t("mismatchDescription", {
                  invitedEmail: resolved.invitedEmail,
                  currentEmail: actor.user.email,
                })}
              </p>
            </div>
          </div>
          <SwitchAccountButton returnTo={returnTo} invitedEmail={resolved.invitedEmail} />
        </div>
      ) : null}

      {state === "verify-email" && actor ? (
        <div className="flex flex-col gap-3">
          <div className="flex items-start gap-2 text-sm">
            <MailCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <div>
              <p className="font-medium">{t("verifyTitle")}</p>
              <p className="text-muted-foreground">{t("verifyDescription", { email: actor.user.email })}</p>
            </div>
          </div>
          <ResendVerificationButton email={actor.user.email} size="lg" returnTo={returnTo} />
        </div>
      ) : null}

      {state === "ready" ? <AcceptInviteButton token={token} /> : null}
    </div>
  );
}
