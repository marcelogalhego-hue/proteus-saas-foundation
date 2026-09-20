"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

import { sendEmailOtp, signInWithEmailOtp, isTwoFactorRedirect } from "@proteus/auth/client";
import { Button, Input, Label } from "@proteus/ui";
import { postAuthDestination, withReturnTo } from "@/lib/return-to";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RESEND_COOLDOWN_SECONDS = 30;

/**
 * Passwordless login via a one-time code — an alternative to email+password,
 * not a substitute for email verification or password reset. An account
 * with TOTP 2FA enabled is routed to the same `/two-factor` challenge as the
 * password flow (see packages/auth/AGENTS.md and
 * packages/auth/src/server/two-factor-gate.ts) rather than getting a
 * complete session directly from the code alone.
 */
export function EmailCodeForm({
  returnTo = null,
  defaultEmail = "",
}: {
  /** A server-validated, app-relative continuation (see `lib/return-to.ts`). */
  returnTo?: string | null;
  defaultEmail?: string;
}) {
  const router = useRouter();
  const t = useTranslations("auth.emailOtp");
  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState(defaultEmail);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);

  function startCooldown() {
    setResendCooldown(RESEND_COOLDOWN_SECONDS);
    const interval = setInterval(() => {
      setResendCooldown((value) => {
        if (value <= 1) {
          clearInterval(interval);
          return 0;
        }
        return value - 1;
      });
    }, 1000);
  }

  async function handleSendCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!EMAIL_PATTERN.test(email)) {
      setError(t("errorInvalidEmail"));
      return;
    }

    setError(null);
    setIsSubmitting(true);
    // Response is intentionally not branched on: an account-less email gets
    // the same {success:true} and no email is actually sent (see AGENTS.md)
    // — the UI can't and shouldn't distinguish the two cases.
    await sendEmailOtp({ email, type: "sign-in" });
    setIsSubmitting(false);
    startCooldown();
    setStep("code");
  }

  async function handleResend() {
    if (resendCooldown > 0) return;
    setError(null);
    await sendEmailOtp({ email, type: "sign-in" });
    startCooldown();
  }

  async function handleVerifyCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (code.length < 6) {
      setError(t("errorShort"));
      return;
    }

    setError(null);
    setIsSubmitting(true);
    const { data, error: verifyError } = await signInWithEmailOtp({ email, otp: code });
    setIsSubmitting(false);

    if (verifyError) {
      setError(
        verifyError.code === "OTP_EXPIRED"
          ? t("errorExpired")
          : verifyError.code === "TOO_MANY_ATTEMPTS"
            ? t("errorTooMany")
            : t("errorInvalid"),
      );
      return;
    }

    // Correct code, but the account has 2FA enabled — the server already
    // discarded the session it briefly created and left only a short-lived
    // pending-challenge cookie (see two-factor-gate.ts). Login isn't
    // complete until /two-factor succeeds.
    if (isTwoFactorRedirect(data)) {
      router.push(withReturnTo("/two-factor", returnTo));
      return;
    }

    router.push(postAuthDestination(returnTo));
    router.refresh();
  }

  if (step === "email") {
    return (
      <form onSubmit={handleSendCode} noValidate className="flex flex-col gap-5">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">{t("step1Title")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t("step1Subtitle")}</p>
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
          {isSubmitting ? t("sending") : t("sendCode")}
        </Button>

        <p className="text-center text-sm text-muted-foreground">
          <Link href={withReturnTo("/login", returnTo, { email: email || null })} className="font-medium text-primary hover:underline">
            {t("backToSignIn")}
          </Link>
        </p>
      </form>
    );
  }

  return (
    <form onSubmit={handleVerifyCode} noValidate className="flex flex-col gap-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">{t("step2Title")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {t.rich("step2Description", {
            email,
            strong: (chunks) => <span className="font-medium text-foreground">{chunks}</span>,
          })}
        </p>
      </div>

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      <div className="space-y-1.5">
        <Label htmlFor="otp-code">{t("codeLabel")}</Label>
        <Input
          id="otp-code"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          value={code}
          onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
          disabled={isSubmitting}
          autoFocus
        />
      </div>

      <Button type="submit" size="lg" disabled={isSubmitting} className="mt-1">
        {isSubmitting ? t("submitting") : t("submit")}
      </Button>

      <div className="flex items-center justify-between text-sm">
        <button
          type="button"
          onClick={() => {
            setStep("email");
            setCode("");
            setError(null);
          }}
          className="text-muted-foreground hover:text-foreground hover:underline"
        >
          {t("useDifferentEmail")}
        </button>
        <button
          type="button"
          onClick={handleResend}
          disabled={resendCooldown > 0}
          className="text-muted-foreground hover:text-foreground hover:underline disabled:pointer-events-none disabled:opacity-50"
        >
          {resendCooldown > 0 ? t("resendIn", { seconds: resendCooldown }) : t("resend")}
        </button>
      </div>
    </form>
  );
}
