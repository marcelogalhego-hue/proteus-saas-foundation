import "server-only";

import nodemailer from "nodemailer";
import type { Transporter } from "nodemailer";
import type { MailEnv } from "@proteus/config/server";

let cached: Transporter | undefined;

/** Lazily-constructed, cached SMTP transporter — built once from `getMailEnv()`. */
export function getSmtpTransport(env: MailEnv): Transporter {
  if (cached) return cached;
  cached = nodemailer.createTransport({
    host: env.host,
    port: env.port,
    secure: env.secure,
    auth: env.user && env.password ? { user: env.user, pass: env.password } : undefined,
  });
  return cached;
}
