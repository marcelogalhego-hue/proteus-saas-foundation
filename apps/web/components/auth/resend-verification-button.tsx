"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";

import { sendVerificationEmail } from "@proteus/auth/client";
import { Button } from "@proteus/ui";
import { withReturnTo } from "@/lib/return-to";

/**
 * Shared "resend verification email" action — used both in the App Shell's
 * unverified-email banner and on /verify-email's error state. Always shows
 * the same "sent" confirmation once clicked; Better Auth's own endpoint
 * already no-ops safely if the email turns out to already be verified.
 */
export function ResendVerificationButton({
  email,
  size = "sm",
  returnTo = null,
}: {
  email: string;
  size?: "sm" | "lg";
  /** A server-validated, app-relative continuation (see `lib/return-to.ts`). */
  returnTo?: string | null;
}) {
  const [isSending, setIsSending] = useState(false);
  const [sent, setSent] = useState(false);
  const t = useTranslations("auth.resendVerification");

  async function handleClick() {
    setIsSending(true);
    await sendVerificationEmail({ email, callbackURL: withReturnTo("/verify-email", returnTo) });
    setIsSending(false);
    setSent(true);
  }

  if (sent) {
    return <p className="text-sm text-muted-foreground">{t("sent")}</p>;
  }

  return (
    <Button type="button" variant="outline" size={size} disabled={isSending} onClick={handleClick}>
      {isSending ? t("sending") : t("button")}
    </Button>
  );
}
