import "server-only";

import { sendMail, renderTransactionalEmail, getMailBrand } from "@proteus/mail/server";
import { resolveMailLocale } from "./mail-locale.js";
import { MAIL_MESSAGES } from "./mail-messages.js";

/**
 * The only place `packages/auth` talks to email. Each function resolves
 * the request's locale (see mail-locale.ts and docs/I18N.md), builds copy
 * from `MAIL_MESSAGES` in that language, and hands a finished
 * `MailMessage` to `@proteus/mail`'s `sendMail()` — no SMTP, no provider
 * SDK, no transport decision lives here (ADR-004 mirror: Better Auth
 * authenticates, Proteus Mail delivers, this package only wires the two
 * together). Called from `auth.ts`'s `emailVerification`, `emailAndPassword`,
 * and `emailOTP` config blocks, where Better Auth hands us the already-built
 * `url` (its own callback route, carrying the token) or `otp`.
 */

export async function sendVerificationEmail(
  data: { user: { email: string }; url: string },
  request?: Request,
): Promise<void> {
  const locale = resolveMailLocale(request);
  const { subject, text, html } = buildVerificationEmail(data.url, locale);
  await sendMail({ to: data.user.email, subject, text, html });
}

export async function sendPasswordResetEmail(
  data: { user: { email: string }; url: string },
  request?: Request,
): Promise<void> {
  const locale = resolveMailLocale(request);
  const { subject, text, html } = buildPasswordResetEmail(data.url, locale);
  await sendMail({ to: data.user.email, subject, text, html });
}

/**
 * Email OTP (`auth.ts`'s `emailOTP` plugin) — Proteus only ever requests
 * `type: "sign-in"` (see packages/auth/AGENTS.md's Email OTP section for
 * why the other three types the plugin supports are out of scope here).
 * Handled generically anyway since Better Auth's own callback signature
 * always includes `type`. The second callback argument is an endpoint
 * context, not a raw `Request` (unlike the two functions above) — the
 * request lives at `ctx.request`.
 */
export async function sendOtpEmail(
  data: { email: string; otp: string; type: string },
  ctx?: { request?: Request },
): Promise<void> {
  const locale = resolveMailLocale(ctx?.request);
  const { subject, text, html } = buildOtpEmail(data.otp, locale);
  await sendMail({ to: data.email, subject, text, html });
}

function buildVerificationEmail(url: string, locale: keyof typeof MAIL_MESSAGES) {
  const copy = MAIL_MESSAGES[locale].verification;
  const { text, html } = renderTransactionalEmail({
    heading: copy.heading,
    intro: copy.intro,
    actionLabel: copy.actionLabel,
    actionUrl: url,
    expiryNote: copy.expiryNote,
    ignoreNote: copy.ignoreNote,
  }, getMailBrand());
  return { subject: copy.heading, text, html };
}

function buildPasswordResetEmail(url: string, locale: keyof typeof MAIL_MESSAGES) {
  const copy = MAIL_MESSAGES[locale].passwordReset;
  const { text, html } = renderTransactionalEmail({
    heading: copy.heading,
    intro: copy.intro,
    actionLabel: copy.actionLabel,
    actionUrl: url,
    expiryNote: copy.expiryNote,
    ignoreNote: copy.ignoreNote,
  }, getMailBrand());
  return { subject: copy.heading, text, html };
}

function buildOtpEmail(otp: string, locale: keyof typeof MAIL_MESSAGES) {
  const copy = MAIL_MESSAGES[locale].otpSignIn;
  const { text, html } = renderTransactionalEmail({
    heading: copy.heading,
    intro: copy.intro,
    code: otp,
    expiryNote: copy.expiryNote,
    ignoreNote: copy.ignoreNote,
  }, getMailBrand());
  return { subject: copy.heading, text, html };
}
