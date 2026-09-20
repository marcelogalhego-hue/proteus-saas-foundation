"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

import { verifyTwoFactorTotp, verifyTwoFactorBackupCode } from "@proteus/auth/client";
import { Button, Input, Label } from "@proteus/ui";
import { postAuthDestination } from "@/lib/return-to";

/**
 * The login-time 2FA challenge. Reachable by anyone (no server guard — see
 * app/(auth)/two-factor/page.tsx), but submitting either code only works if
 * this browser is holding a real, still-valid pending-challenge cookie that
 * Better Auth itself set right after a correct password (see
 * packages/auth/AGENTS.md); with no such cookie, both endpoints reject with
 * `INVALID_TWO_FACTOR_COOKIE`. There is no bypass here to protect on the
 * client — the protection is that server-side cookie, not this form.
 */
export function TwoFactorChallengeForm({ returnTo = null }: { returnTo?: string | null }) {
  const router = useRouter();
  const t = useTranslations("auth.twoFactorChallenge");
  const [useBackupCode, setUseBackupCode] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!code) {
      setError(t("errorEmpty"));
      return;
    }

    setError(null);
    setIsSubmitting(true);
    const { error: verifyError } = useBackupCode
      ? await verifyTwoFactorBackupCode({ code })
      : await verifyTwoFactorTotp({ code });
    setIsSubmitting(false);

    if (verifyError) {
      setError(useBackupCode ? t("errorInvalidBackup") : t("errorInvalid"));
      return;
    }

    router.push(postAuthDestination(returnTo));
    router.refresh();
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">{t("title")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {useBackupCode ? t("subtitleBackup") : t("subtitleTotp")}
        </p>
      </div>

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      <div className="space-y-1.5">
        <Label htmlFor="two-factor-code">{useBackupCode ? t("backupCodeLabel") : t("codeLabel")}</Label>
        <Input
          id="two-factor-code"
          autoComplete="one-time-code"
          inputMode={useBackupCode ? "text" : "numeric"}
          maxLength={useBackupCode ? 11 : 6}
          value={code}
          onChange={(event) =>
            setCode(useBackupCode ? event.target.value : event.target.value.replace(/\D/g, ""))
          }
          disabled={isSubmitting}
          autoFocus
        />
      </div>

      <Button type="submit" size="lg" disabled={isSubmitting} className="mt-1">
        {isSubmitting ? t("submitting") : t("submit")}
      </Button>

      <button
        type="button"
        onClick={() => {
          setUseBackupCode((value) => !value);
          setCode("");
          setError(null);
        }}
        className="text-center text-sm text-muted-foreground hover:text-foreground hover:underline"
      >
        {useBackupCode ? t("useAuthenticatorApp") : t("useBackupCode")}
      </button>
    </form>
  );
}
