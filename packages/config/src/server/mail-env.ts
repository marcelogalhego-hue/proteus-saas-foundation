import "server-only";

/**
 * SMTP transport configuration for `@proteus/mail` (see that package's
 * AGENTS.md). Validated once, on first read, mirroring `getAuthEnv()`'s
 * fail-loudly-at-startup pattern.
 *
 * Unlike `getAuthEnv()`, a missing configuration is not itself an error:
 * `SMTP_HOST` unset means "no SMTP configured," which `@proteus/mail`
 * treats as a normal, expected state in non-production environments (it
 * falls back to a local dev-capture adapter — see `packages/mail/AGENTS.md`).
 * Only a *partial*, broken configuration (host set, other required fields
 * missing) fails loudly here — that's a real misconfiguration, not "not
 * configured yet."
 */

export interface MailEnv {
  host: string;
  port: number;
  /** SMTP auth username. Omitted for relays that allow unauthenticated local submission. */
  user?: string;
  /** SMTP auth password. Never logged, never sent to the client. */
  password?: string;
  /** The `From:` header for every email Proteus sends. */
  from: string;
  /** Use implicit TLS (port 465). STARTTLS on 587 does not need this. */
  secure: boolean;
}

let cached: MailEnv | null | undefined;

export function getMailEnv(): MailEnv | null {
  if (cached !== undefined) return cached;

  const host = process.env.SMTP_HOST;
  if (!host) {
    cached = null;
    return cached;
  }

  const from = process.env.SMTP_FROM;
  if (!from) {
    throw new Error(
      "SMTP_HOST is set but SMTP_FROM is not. Set SMTP_FROM to the address Proteus should send email as (see .env.example).",
    );
  }

  const portRaw = process.env.SMTP_PORT ?? "587";
  const port = Number(portRaw);
  if (!Number.isInteger(port) || port <= 0) {
    throw new Error(`SMTP_PORT is set to "${portRaw}", which is not a valid port number.`);
  }

  cached = {
    host,
    port,
    user: process.env.SMTP_USER || undefined,
    password: process.env.SMTP_PASSWORD || undefined,
    from,
    secure: process.env.SMTP_SECURE === "true",
  };
  return cached;
}
