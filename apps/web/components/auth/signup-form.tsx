"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

import { signUp } from "@proteus/auth/client";
import { Button, Input, Label } from "@proteus/ui";
import { postAuthDestination, withReturnTo } from "@/lib/return-to";

const MIN_PASSWORD_LENGTH = 8;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function SignupForm({
  returnTo = null,
  defaultEmail = "",
}: {
  /** A server-validated, app-relative continuation (see `lib/return-to.ts`). */
  returnTo?: string | null;
  defaultEmail?: string;
}) {
  const router = useRouter();
  const t = useTranslations("auth.signup");
  const [name, setName] = useState("");
  const [email, setEmail] = useState(defaultEmail);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  function validate(): string | null {
    if (!name.trim()) return t("errorEnterName");
    if (!EMAIL_PATTERN.test(email)) return t("errorInvalidEmail");
    if (password.length < MIN_PASSWORD_LENGTH) {
      return t("errorPasswordLength", { min: MIN_PASSWORD_LENGTH });
    }
    if (password !== confirmPassword) return t("errorPasswordMismatch");
    return null;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const validationError = validate();
    if (validationError) {
      setError(validationError);
      return;
    }

    setError(null);
    setIsSubmitting(true);
    const { error: signUpError } = await signUp.email({
      name: name.trim(),
      email,
      password,
      // Where Better Auth redirects the browser after the verification
      // email's link is clicked — see /verify-email. The continuation rides
      // along so verifying (possibly in another tab/device) still lands the
      // user back where they were going.
      callbackURL: withReturnTo("/verify-email", returnTo),
    });
    setIsSubmitting(false);

    if (signUpError) {
      setError(signUpError.message ?? t("errorGeneric"));
      return;
    }

    router.push(postAuthDestination(returnTo));
    router.refresh();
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
        <Label htmlFor="name">{t("nameLabel")}</Label>
        <Input
          id="name"
          name="name"
          type="text"
          autoComplete="name"
          required
          value={name}
          onChange={(event) => setName(event.target.value)}
          disabled={isSubmitting}
        />
      </div>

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
        <Label htmlFor="password">{t("passwordLabel")}</Label>
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="new-password"
          required
          minLength={MIN_PASSWORD_LENGTH}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          disabled={isSubmitting}
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="confirm-password">{t("confirmPasswordLabel")}</Label>
        <Input
          id="confirm-password"
          name="confirm-password"
          type="password"
          autoComplete="new-password"
          required
          minLength={MIN_PASSWORD_LENGTH}
          value={confirmPassword}
          onChange={(event) => setConfirmPassword(event.target.value)}
          disabled={isSubmitting}
        />
      </div>

      <Button type="submit" size="lg" disabled={isSubmitting} className="mt-1">
        {isSubmitting ? t("submitting") : t("submit")}
      </Button>

      <p className="text-center text-sm text-muted-foreground">
        {t("haveAccount")}{" "}
        <Link href={withReturnTo("/login", returnTo, { email: email || null })} className="font-medium text-primary hover:underline">
          {t("signIn")}
        </Link>
      </p>
    </form>
  );
}
