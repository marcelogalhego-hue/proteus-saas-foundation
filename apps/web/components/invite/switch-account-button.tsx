"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

import { signOut } from "@proteus/auth/client";
import { Button } from "@proteus/ui";
import { withReturnTo } from "@/lib/return-to";

/**
 * For an authenticated user whose email is not the invited address: end the
 * current session and send them to the existing login page, carrying the
 * same invite continuation and the invited address as a prefill.
 */
export function SwitchAccountButton({
  returnTo,
  invitedEmail,
}: {
  returnTo: string;
  invitedEmail: string;
}) {
  const t = useTranslations("invite");
  const router = useRouter();
  const [isPending, setIsPending] = useState(false);

  async function handleClick() {
    setIsPending(true);
    await signOut();
    router.push(withReturnTo("/login", returnTo, { email: invitedEmail }));
    router.refresh();
  }

  return (
    <Button variant="outline" size="lg" disabled={isPending} onClick={handleClick}>
      {isPending ? t("switching") : t("switchAccount")}
    </Button>
  );
}
