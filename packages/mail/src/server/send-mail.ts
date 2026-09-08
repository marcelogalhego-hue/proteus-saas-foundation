import "server-only";

import { getMailEnv } from "@proteus/config/server";
import type { MailMessage } from "../index.js";
import { getSmtpTransport } from "./smtp-transport.js";
import { captureForDev } from "./dev-outbox.js";

/**
 * Proteus Mail's single send entrypoint (see AGENTS.md for the transport
 * decision this makes):
 *
 * - `SMTP_HOST` configured → real SMTP send via nodemailer.
 * - Not configured, not production → local dev-capture (no network send).
 * - Not configured, production → throws. A production deployment with no
 *   mail transport is a real misconfiguration, not something to silently
 *   degrade into writing files nobody will read.
 */
export async function sendMail(message: MailMessage): Promise<void> {
  const env = getMailEnv();

  if (env) {
    const transport = getSmtpTransport(env);
    await transport.sendMail({
      from: env.from,
      to: message.to,
      subject: message.subject,
      text: message.text,
      html: message.html,
    });
    return;
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "Email sending was requested but no SMTP transport is configured. Set SMTP_HOST, SMTP_PORT, and SMTP_FROM (plus SMTP_USER/SMTP_PASSWORD if your relay requires auth) — see .env.example. Refusing to fall back to the dev-capture adapter in production.",
    );
  }

  await captureForDev(message);
}
