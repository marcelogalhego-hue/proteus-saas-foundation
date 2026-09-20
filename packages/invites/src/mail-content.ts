import type { Locale } from "@proteus/config";

import type { InviteEmailContent } from "./types.js";

/**
 * Generic, localized invite email copy (ADR-015 §24, §35). `@proteus/invites`
 * does NOT depend on `@proteus/mail` — this helper only produces content data.
 * The application builds the absolute `acceptUrl` from its own configured public
 * base, then renders + sends via `@proteus/mail` (or replaces this copy with its
 * own branded content). No product wording ships here.
 */

interface InviteMailCopy {
  subject: (ctx: { tenantName: string; inviterName?: string }) => string;
  heading: (ctx: { tenantName: string }) => string;
  intro: (ctx: { tenantName: string; inviterName?: string; appName: string }) => string;
  actionLabel: string;
  expiryNote: (ctx: { expiresAtLabel: string }) => string;
  ignoreNote: string;
}

export const INVITE_MAIL_MESSAGES: Record<Locale, InviteMailCopy> = {
  "en-US": {
    subject: ({ tenantName }) => `You've been invited to join ${tenantName}`,
    heading: ({ tenantName }) => `Join ${tenantName}`,
    intro: ({ tenantName, inviterName, appName }) =>
      inviterName
        ? `${inviterName} invited you to join ${tenantName} on ${appName}. Use the button below to accept.`
        : `You've been invited to join ${tenantName} on ${appName}. Use the button below to accept.`,
    actionLabel: "Accept invitation",
    expiryNote: ({ expiresAtLabel }) =>
      `This invitation expires on ${expiresAtLabel} and can only be used once.`,
    ignoreNote:
      "If you weren't expecting this invitation, you can safely ignore this email.",
  },
  "pt-BR": {
    subject: ({ tenantName }) => `Você foi convidado para participar de ${tenantName}`,
    heading: ({ tenantName }) => `Participe de ${tenantName}`,
    intro: ({ tenantName, inviterName, appName }) =>
      inviterName
        ? `${inviterName} convidou você para participar de ${tenantName} no ${appName}. Use o botão abaixo para aceitar.`
        : `Você foi convidado para participar de ${tenantName} no ${appName}. Use o botão abaixo para aceitar.`,
    actionLabel: "Aceitar convite",
    expiryNote: ({ expiresAtLabel }) =>
      `Este convite expira em ${expiresAtLabel} e só pode ser usado uma vez.`,
    ignoreNote:
      "Se você não esperava este convite, pode ignorar este email com segurança.",
  },
};

/** The generic Foundation identity used when the caller supplies no Product brand. */
const DEFAULT_INVITE_APP_NAME = "Proteus";

export interface BuildInviteEmailContentInput {
  readonly locale: Locale;
  /** The tenant's DISPLAY name (`CreatedInvite.tenantName`) — never the slug. */
  readonly tenantName: string;
  readonly inviterName?: string;
  /** The Product's application name (its mail brand). Default: "Proteus" (the generic Foundation identity). */
  readonly appName?: string;
  /** The absolute acceptance URL the application built (Proteus does not build it). */
  readonly acceptUrl: string;
  readonly expiresAt: Date;
}

export function buildInviteEmailContent(input: BuildInviteEmailContentInput): InviteEmailContent {
  const copy = INVITE_MAIL_MESSAGES[input.locale];
  const expiresAtLabel = new Intl.DateTimeFormat(input.locale, {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(input.expiresAt);
  return {
    subject: copy.subject({ tenantName: input.tenantName, inviterName: input.inviterName }),
    heading: copy.heading({ tenantName: input.tenantName }),
    intro: copy.intro({
      tenantName: input.tenantName,
      inviterName: input.inviterName,
      appName: input.appName ?? DEFAULT_INVITE_APP_NAME,
    }),
    actionLabel: copy.actionLabel,
    actionUrl: input.acceptUrl,
    expiryNote: copy.expiryNote({ expiresAtLabel: `${expiresAtLabel} UTC` }),
    ignoreNote: copy.ignoreNote,
  };
}
