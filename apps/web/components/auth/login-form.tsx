"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

import { signIn, isTwoFactorRedirect } from "@proteus/auth/client";
import { Button, Input, Label, Separator } from "@proteus/ui";
import { OAuthButtons } from "@/components/auth/oauth-buttons";
import { postAuthDestination, withReturnTo } from "@/lib/return-to";

export function LoginForm({
  passwordResetSuccess = false,
  providers = { google: false, microsoft: false },
  returnTo = null,
  defaultEmail = "",
}: {
  passwordResetSuccess?: boolean;
  providers?: { google: boolean; microsoft: boolean };
  /** A server-validated, app-relative continuation (see `lib/return-to.ts`). */
  returnTo?: string | null;
  defaultEmail?: string;
}) {
  const router = useRouter();
  const t = useTranslations("auth.login");
  const tCommon = useTranslations("common");
  const [email, setEmail] = useState(defaultEmail);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (!email || !password) {
      setError(t("errorMissingFields"));
      return;
    }

    setIsSubmitting(true);
    const { data, error: signInError } = await signIn.email({ email, password });
    setIsSubmitting(false);

    if (signInError) {
      setError(t("errorInvalidCredentials"));
      return;
    }

    // Correct credentials, but the account has 2FA enabled — Better Auth
    // already discarded the session it briefly created (see
    // packages/auth/AGENTS.md) and left only a short-lived pending-challenge
    // cookie. Login isn't complete until /two-factor succeeds.
    if (isTwoFactorRedirect(data)) {
      router.push(withReturnTo("/two-factor", returnTo));
      return;
    }

    router.push(postAuthDestination(returnTo));
    router.refresh();
  }

  const hasOAuth = providers.google || providers.microsoft;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">{t("title")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t("subtitle")}</p>
      </div>

      {passwordResetSuccess && !error ? (
        <p className="text-sm text-success">{t("passwordResetSuccess")}</p>
      ) : null}

      {hasOAuth ? (
        <>
          <OAuthButtons google={providers.google} microsoft={providers.microsoft} returnTo={returnTo} />
          <div className="flex items-center gap-3">
            <Separator className="flex-1" />
            <span className="text-xs text-muted-foreground">{tCommon("or")}</span>
            <Separator className="flex-1" />
          </div>
        </>
      ) : null}

      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-5">
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}

        <div className="space-y-1.5">
          <Label htmlFor="email">{t("emailLabel")}</Label>
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            disabled={isSubmitting}
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor="password">{t("passwordLabel")}</Label>
            <Link
              href="/forgot-password"
              className="text-sm text-muted-foreground hover:text-foreground hover:underline"
            >
              {t("forgotPassword")}
            </Link>
          </div>
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            disabled={isSubmitting}
          />
        </div>

        <Button type="submit" size="lg" disabled={isSubmitting} className="mt-1">
          {isSubmitting ? t("submitting") : t("submit")}
        </Button>
      </form>

      <p className="text-center text-sm text-muted-foreground">
        <Link href={withReturnTo("/login/email-code", returnTo, { email: email || null })} className="font-medium text-primary hover:underline">
          {t("continueWithEmailCode")}
        </Link>
      </p>

      <p className="text-center text-sm text-muted-foreground">
        {t("noAccount")}{" "}
        <Link href={withReturnTo("/signup", returnTo, { email: email || null })} className="font-medium text-primary hover:underline">
          {t("createOne")}
        </Link>
      </p>
    </div>
  );
}
