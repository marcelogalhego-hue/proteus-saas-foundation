"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";

import { requestPasswordReset } from "@proteus/auth/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function ForgotPasswordForm() {
  const t = useTranslations("auth.forgotPassword");
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  // Deliberately a single "request sent" state regardless of outcome — the
  // server's own response is already generic (see requestPasswordReset's
  // response shape), and the UI must not add a way to tell them apart.
  const [requestSent, setRequestSent] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!EMAIL_PATTERN.test(email)) {
      setError(t("errorInvalidEmail"));
      return;
    }

    setError(null);
    setIsSubmitting(true);
    // Ignore the result on purpose: whether or not this email exists, the
    // UI response is identical (see requestSent below) — no enumeration.
    await requestPasswordReset({ email, redirectTo: "/reset-password" });
    setIsSubmitting(false);
    setRequestSent(true);
  }

  if (requestSent) {
    return (
      <div className="flex flex-col gap-5">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">{t("sentTitle")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t.rich("sentDescription", {
              email,
              strong: (chunks) => <span className="font-medium text-foreground">{chunks}</span>,
            })}
          </p>
        </div>
        <Link href="/login" className="text-sm font-medium text-primary hover:underline">
          {t("backToSignIn")}
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">{t("title")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t("subtitle")}</p>
      </div>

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

      <Button type="submit" size="lg" disabled={isSubmitting} className="mt-1">
        {isSubmitting ? t("submitting") : t("submit")}
      </Button>

      <p className="text-center text-sm text-muted-foreground">
        <Link href="/login" className="font-medium text-primary hover:underline">
          {t("backToSignIn")}
        </Link>
      </p>
    </form>
  );
}
