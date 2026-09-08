/**
 * The ONE central redaction helper (ADR-016 §33). Everything the installer
 * prints to stdout/stderr/log — including child-process (`prisma`, `pg`) error
 * text — passes through `redact()` first.
 *
 * The installer NEVER prints: an app-DB password, an admin password,
 * `BETTER_AUTH_SECRET`, `SMTP_PASSWORD`, or a credential-bearing URL. The final
 * summary is allowlist-based (only known-safe fields).
 */

const PLACEHOLDER = "<redacted>";

/** Sensitive env-var name fragments (case-insensitive). */
const SENSITIVE_KEY = /(SECRET|PASSWORD|PASSWD|TOKEN|_KEY\b|APIKEY|API_KEY|ADMIN_DATABASE_URL|DATABASE_URL)/i;

/** `scheme://user:pass@host...` — collapse the credentials. */
const CRED_URL = /\b([a-z][a-z0-9+.-]*:\/\/)[^\s/:@]+:[^\s/@]+@/gi;

/** `KEY=value` / `KEY: value` / `KEY "value"` where KEY looks sensitive. */
const KEY_VALUE = new RegExp(
  String.raw`([A-Za-z_][A-Za-z0-9_]*(?:SECRET|PASSWORD|PASSWD|TOKEN|_KEY|APIKEY|API_KEY|DATABASE_URL)[A-Za-z0-9_]*)` +
    String.raw`(\s*[:=]\s*)("?)([^\s"'#]+)(\3)`,
  "gi",
);

export function isSensitiveKey(name: string): boolean {
  return SENSITIVE_KEY.test(name);
}

export function redact(input: unknown): string {
  let s = typeof input === "string" ? input : String(input);
  s = s.replace(CRED_URL, (_m, scheme: string) => `${scheme}${PLACEHOLDER}:${PLACEHOLDER}@`);
  s = s.replace(KEY_VALUE, (_m, key: string, sep: string, q: string) => `${key}${sep}${q}${PLACEHOLDER}${q}`);
  return s;
}

/** Redact the value half of an env entry unless the key is known-safe. */
export function redactEnvValue(key: string, value: string): string {
  return isSensitiveKey(key) ? PLACEHOLDER : value;
}

/** `alice@example.com` -> `a***@example.com` (summary display only). */
export function maskEmail(email: string): string {
  const at = email.indexOf("@");
  if (at <= 1) return `***${email.slice(at)}`;
  return `${email[0]}***${email.slice(at)}`;
}
