"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";

import { signInWithOAuth } from "@proteus/auth/client";
import type { OAuthProvider } from "@proteus/auth/client";
import { Button } from "@proteus/ui";
import { GoogleIcon, MicrosoftIcon } from "@/components/auth/oauth-icons";
import { postAuthDestination } from "@/lib/return-to";

/**
 * Only rendered for providers the server says are actually configured (see
 * app/(auth)/login/page.tsx's `getEnabledAuthProviders()`) — a provider with
 * no Client ID/Secret is simply absent here, not shown disabled.
 * `signInWithOAuth` triggers a full browser redirect on success (Better
 * Auth's own core `redirect` fetch plugin does this — see
 * packages/auth/AGENTS.md), so the only client-side state worth tracking is
 * "a redirect is in flight" and "the provider rejected the request before
 * ever redirecting."
 */
export function OAuthButtons({
  google,
  microsoft,
  returnTo = null,
}: {
  google: boolean;
  microsoft: boolean;
  /** A server-validated, app-relative continuation (see `lib/return-to.ts`). */
  returnTo?: string | null;
}) {
  const [pending, setPending] = useState<OAuthProvider | null>(null);
  const [error, setError] = useState<string | null>(null);
  const t = useTranslations("auth.oauth");

  if (!google && !microsoft) return null;

  async function handleClick(provider: OAuthProvider) {
    setError(null);
    setPending(provider);
    const { error: oauthError } = await signInWithOAuth(provider, { callbackURL: postAuthDestination(returnTo) });
    if (oauthError) {
      setPending(null);
      setError(t("errorGeneric"));
    }
    // On success the browser is already navigating away — no state to reset.
  }

  return (
    <div className="flex flex-col gap-3">
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {google ? (
        <Button
          type="button"
          variant="outline"
          size="lg"
          disabled={pending !== null}
          onClick={() => handleClick("google")}
        >
          <GoogleIcon className="size-4" data-icon="inline-start" />
          {pending === "google" ? t("redirecting") : t("continueWithGoogle")}
        </Button>
      ) : null}
      {microsoft ? (
        <Button
          type="button"
          variant="outline"
          size="lg"
          disabled={pending !== null}
          onClick={() => handleClick("microsoft")}
        >
          <MicrosoftIcon className="size-4" data-icon="inline-start" />
          {pending === "microsoft" ? t("redirecting") : t("continueWithMicrosoft")}
        </Button>
      ) : null}
    </div>
  );
}
