"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ShieldCheck, ShieldOff } from "lucide-react";

import {
  enableTwoFactor,
  verifyTwoFactorTotp,
  disableTwoFactor,
  generateTwoFactorBackupCodes,
} from "@proteus/auth/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { QrCode } from "@/components/account/qr-code";

type Mode =
  | "view"
  | "enable-password"
  | "setup"
  | "disable-password"
  | "regenerate-password"
  | "regenerate-result";

const MIN_TOTP_LENGTH = 6;

export function TwoFactorPanel({ initiallyEnabled }: { initiallyEnabled: boolean }) {
  const router = useRouter();
  const t = useTranslations("account.security.twoFactor");
  const [enabled, setEnabled] = useState(initiallyEnabled);
  const [mode, setMode] = useState<Mode>("view");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [totpURI, setTotpURI] = useState<string | null>(null);
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null);
  const [savedCodesAck, setSavedCodesAck] = useState(false);
  const [totpCode, setTotpCode] = useState("");

  function resetToView() {
    setMode("view");
    setPassword("");
    setError(null);
    setTotpURI(null);
    setBackupCodes(null);
    setSavedCodesAck(false);
    setTotpCode("");
  }

  async function handleStartEnable(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!password) {
      setError(t("errorEnterPassword"));
      return;
    }
    setError(null);
    setIsSubmitting(true);
    const { data, error: enableError } = await enableTwoFactor({ password, issuer: "Proteus" });
    setIsSubmitting(false);

    if (enableError || !data) {
      setError(t("errorIncorrectPassword"));
      return;
    }
    setTotpURI(data.totpURI);
    setBackupCodes(data.backupCodes);
    setPassword("");
    setMode("setup");
  }

  async function handleConfirmTotp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (totpCode.length < MIN_TOTP_LENGTH) {
      setError(t("errorEnterCode"));
      return;
    }
    setError(null);
    setIsSubmitting(true);
    const { error: verifyError } = await verifyTwoFactorTotp({ code: totpCode });
    setIsSubmitting(false);

    if (verifyError) {
      setError(t("errorInvalidCode"));
      return;
    }
    setEnabled(true);
    resetToView();
    router.refresh();
  }

  async function handleDisable(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!password) {
      setError(t("errorEnterPassword"));
      return;
    }
    setError(null);
    setIsSubmitting(true);
    const { error: disableError } = await disableTwoFactor({ password });
    setIsSubmitting(false);

    if (disableError) {
      setError(t("errorIncorrectPassword"));
      return;
    }
    setEnabled(false);
    resetToView();
    router.refresh();
  }

  async function handleRegenerate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!password) {
      setError(t("errorEnterPassword"));
      return;
    }
    setError(null);
    setIsSubmitting(true);
    const { data, error: regenError } = await generateTwoFactorBackupCodes({ password });
    setIsSubmitting(false);

    if (regenError || !data) {
      setError(t("errorIncorrectPassword"));
      return;
    }
    setBackupCodes(data.backupCodes);
    setPassword("");
    setMode("regenerate-result");
  }

  // --- Setup wizard: password generated a secret/QR/backup codes, waiting on TOTP confirmation.
  if (mode === "setup" && totpURI && backupCodes) {
    return (
      <div className="flex flex-col gap-5 rounded-lg border border-border bg-card p-4">
        <div>
          <h2 className="text-sm font-medium">{t("scanTitle")}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{t("scanDescription")}</p>
        </div>

        <QrCode data={totpURI} />

        <div className="space-y-1.5">
          <Label>{t("setupKeyLabel")}</Label>
          <code className="block break-all rounded-md bg-muted px-2.5 py-1.5 text-xs">
            {new URL(totpURI).searchParams.get("secret")}
          </code>
        </div>

        <div className="space-y-1.5">
          <Label>{t("backupCodesLabel")}</Label>
          <p className="text-sm text-muted-foreground">{t("backupCodesDescription")}</p>
          <div className="grid grid-cols-2 gap-1.5 rounded-md bg-muted p-3 font-mono text-sm">
            {backupCodes.map((code) => (
              <span key={code}>{code}</span>
            ))}
          </div>
        </div>

        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            checked={savedCodesAck}
            onChange={(event) => setSavedCodesAck(event.target.checked)}
            className="mt-0.5"
          />
          {t("savedAck")}
        </label>

        <form onSubmit={handleConfirmTotp} noValidate className="flex flex-col gap-3">
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <div className="space-y-1.5">
            <Label htmlFor="totp-code">{t("codeFromAppLabel")}</Label>
            <Input
              id="totp-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={totpCode}
              onChange={(event) => setTotpCode(event.target.value.replace(/\D/g, ""))}
              disabled={isSubmitting}
            />
          </div>
          <div className="flex gap-2">
            <Button type="submit" disabled={isSubmitting || !savedCodesAck}>
              {isSubmitting ? t("confirming") : t("confirmAndEnable")}
            </Button>
            <Button type="button" variant="outline" onClick={resetToView} disabled={isSubmitting}>
              {t("cancel")}
            </Button>
          </div>
        </form>
      </div>
    );
  }

  // --- Backup codes just regenerated: show once, same "saved them" pattern as initial setup.
  if (mode === "regenerate-result" && backupCodes) {
    return (
      <div className="flex flex-col gap-4 rounded-lg border border-border bg-card p-4">
        <div>
          <h2 className="text-sm font-medium">{t("newCodesTitle")}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{t("newCodesDescription")}</p>
        </div>
        <div className="grid grid-cols-2 gap-1.5 rounded-md bg-muted p-3 font-mono text-sm">
          {backupCodes.map((code) => (
            <span key={code}>{code}</span>
          ))}
        </div>
        <Button type="button" onClick={resetToView} className="self-start">
          {t("done")}
        </Button>
      </div>
    );
  }

  // --- Password prompt, shared shape for enable / disable / regenerate.
  if (mode === "enable-password" || mode === "disable-password" || mode === "regenerate-password") {
    const handlers = {
      "enable-password": { submit: handleStartEnable, label: t("continue"), cta: t("enablePasswordCta") },
      "disable-password": { submit: handleDisable, label: t("disableButton"), cta: t("disablePasswordCta") },
      "regenerate-password": {
        submit: handleRegenerate,
        label: t("generateNewCodes"),
        cta: t("regeneratePasswordCta"),
      },
    } as const;
    const { submit, label, cta } = handlers[mode];

    return (
      <form
        onSubmit={submit}
        noValidate
        className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4"
      >
        <p className="text-sm text-muted-foreground">{cta}</p>
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <div className="space-y-1.5">
          <Label htmlFor="security-password">{t("passwordLabel")}</Label>
          <Input
            id="security-password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            disabled={isSubmitting}
          />
        </div>
        <div className="flex gap-2">
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? t("pleaseWait") : label}
          </Button>
          <Button type="button" variant="outline" onClick={resetToView} disabled={isSubmitting}>
            {t("cancel")}
          </Button>
        </div>
      </form>
    );
  }

  // --- Default view: current status + entry points.
  return (
    <div className="flex flex-col gap-4 rounded-lg border border-border bg-card p-4">
      <div className="flex items-center gap-3">
        {enabled ? (
          <ShieldCheck aria-hidden="true" className="size-5 text-success" />
        ) : (
          <ShieldOff aria-hidden="true" className="size-5 text-muted-foreground" />
        )}
        <div>
          <h2 className="text-sm font-medium">{enabled ? t("onTitle") : t("offTitle")}</h2>
          <p className="text-sm text-muted-foreground">
            {enabled ? t("onDescription") : t("offDescription")}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {!enabled ? (
          <Button
            type="button"
            onClick={() => {
              setError(null);
              setMode("enable-password");
            }}
          >
            {t("enableButton")}
          </Button>
        ) : (
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setError(null);
                setMode("regenerate-password");
              }}
            >
              {t("regenerateButton")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                setError(null);
                setMode("disable-password");
              }}
            >
              {t("disableButton")}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
