import "server-only";

import type { Locale } from "@proteus/config";

/**
 * Localized copy for the three transactional emails `packages/auth` sends.
 * Deliberately owned here, not read from `apps/web/messages/*.json` —
 * packages never depend on apps (root AGENTS.md) — see docs/I18N.md's
 * "Transactional email localization" section for the full rationale. Keep
 * this in sync with `apps/web/messages/*.json`'s `auth.*` copy when either
 * changes; they describe the same user-facing moments but are two
 * catalogs, not one shared file, by design.
 */
export interface MailCopy {
  verification: { heading: string; intro: string; actionLabel: string; expiryNote: string; ignoreNote: string };
  passwordReset: { heading: string; intro: string; actionLabel: string; expiryNote: string; ignoreNote: string };
  otpSignIn: { heading: string; intro: string; expiryNote: string; ignoreNote: string };
}

export const MAIL_MESSAGES: Record<Locale, MailCopy> = {
  "en-US": {
    verification: {
      heading: "Verify your email",
      intro: "Confirm this is your email address to finish setting up your Proteus account.",
      actionLabel: "Verify email",
      expiryNote: "This link expires in 1 hour.",
      ignoreNote: "If you didn't create a Proteus account, you can safely ignore this email.",
    },
    passwordReset: {
      heading: "Reset your password",
      intro: "We received a request to reset the password for your Proteus account.",
      actionLabel: "Reset password",
      expiryNote: "This link expires in 1 hour and can only be used once.",
      ignoreNote: "If you didn't request this, you can safely ignore this email — your password won't change.",
    },
    otpSignIn: {
      heading: "Your sign-in code",
      intro: "Use this code to sign in to your Proteus account.",
      expiryNote: "This code expires in 5 minutes and can only be used once.",
      ignoreNote: "If you didn't request this, you can safely ignore this email.",
    },
  },
  "pt-BR": {
    verification: {
      heading: "Verifique seu email",
      intro: "Confirme que este é o seu endereço de email para concluir a criação da sua conta Proteus.",
      actionLabel: "Verificar email",
      expiryNote: "Este link expira em 1 hora.",
      ignoreNote: "Se você não criou uma conta Proteus, pode ignorar este email com segurança.",
    },
    passwordReset: {
      heading: "Redefina sua senha",
      intro: "Recebemos uma solicitação para redefinir a senha da sua conta Proteus.",
      actionLabel: "Redefinir senha",
      expiryNote: "Este link expira em 1 hora e só pode ser usado uma vez.",
      ignoreNote: "Se você não solicitou isso, pode ignorar este email com segurança — sua senha não será alterada.",
    },
    otpSignIn: {
      heading: "Seu código de login",
      intro: "Use este código para entrar na sua conta Proteus.",
      expiryNote: "Este código expira em 5 minutos e só pode ser usado uma vez.",
      ignoreNote: "Se você não solicitou isso, pode ignorar este email com segurança.",
    },
  },
};
