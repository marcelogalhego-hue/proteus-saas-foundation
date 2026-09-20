"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

import { acceptTenantInviteAction } from "@/app/actions/accept-invite";
import { Button } from "@proteus/ui";

/**
 * The single, explicit acceptance step — a deliberate click (POST via a
 * Server Action), never a side effect of loading the URL (link scanners and
 * prefetchers open URLs; they must not be able to accept an invitation).
 */
export function AcceptInviteButton({ token }: { token: string }) {
  const t = useTranslations("invite");
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleClick() {
    setError(null);
    startTransition(async () => {
      const result = await acceptTenantInviteAction(token);
      if (!result.ok) {
        setError(t.has(`errors.${result.reason}`) ? t(`errors.${result.reason}`) : t("errors.generic"));
        return;
      }
      router.push(result.destination);
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-3">
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <Button size="lg" disabled={isPending} onClick={handleClick}>
        {isPending ? t("accepting") : t("accept")}
      </Button>
    </div>
  );
}
