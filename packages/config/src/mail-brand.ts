/**
 * Product mail branding configuration (client-safe, framework-agnostic).
 *
 * PRODUCT-OWNER configuration — the identity a Proteus-derived product's
 * transactional emails carry — read from env, exactly like
 * `product-theme.ts`'s `PROTEUS_THEME_PRESET` / `PROTEUS_POWERED_BY_*`. A
 * pure parser: no `import "server-only"`, no `process.env` read at module
 * scope. The caller (`@proteus/mail/server`'s `getMailBrand()`) passes
 * `process.env` in.
 *
 * Every setting is OPTIONAL and never fails loudly — this is product
 * configuration, not required installation input — so a missing or
 * malformed value falls back to the documented default (or is omitted).
 * The Foundation email TEMPLATE stays generic; this only supplies the
 * strings/URLs it slots in.
 */

/** The default application name when `PROTEUS_APP_NAME` is unset. */
export const DEFAULT_MAIL_APP_NAME = "Proteus";

export interface MailBrandConfig {
  /** Application name shown in the email header/sign-off and invite copy (`PROTEUS_APP_NAME`). Default: "Proteus". */
  readonly appName: string;
  /** Public base URL of this deployment (`PROTEUS_PUBLIC_URL`), no trailing slash. `undefined` = caller falls back to the auth origin. */
  readonly publicUrl?: string;
  /** Absolute http(s) URL of a header logo image (`PROTEUS_MAIL_LOGO_URL`). Omitted = the app name is shown as text. */
  readonly logoUrl?: string;
  /** Short plain-text footer line (`PROTEUS_MAIL_FOOTER_TEXT`). */
  readonly footerText?: string;
  /** Support contact address (`PROTEUS_MAIL_SUPPORT_EMAIL`). */
  readonly supportEmail?: string;
}

const MAX_APP_NAME = 80;
const MAX_FOOTER_TEXT = 300;
const EMAIL_SHAPE = /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/;

function clean(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function httpUrl(value: string | undefined): URL | undefined {
  const v = clean(value);
  if (!v) return undefined;
  try {
    const url = new URL(v);
    return url.protocol === "http:" || url.protocol === "https:" ? url : undefined;
  } catch {
    return undefined;
  }
}

export function parseMailBrandConfig(env: Record<string, string | undefined>): MailBrandConfig {
  const appName = clean(env.PROTEUS_APP_NAME);
  const publicUrl = httpUrl(env.PROTEUS_PUBLIC_URL);
  const logoUrl = httpUrl(env.PROTEUS_MAIL_LOGO_URL);
  const footerText = clean(env.PROTEUS_MAIL_FOOTER_TEXT);
  const supportEmail = clean(env.PROTEUS_MAIL_SUPPORT_EMAIL);

  return {
    appName: appName && appName.length <= MAX_APP_NAME ? appName : DEFAULT_MAIL_APP_NAME,
    ...(publicUrl ? { publicUrl: publicUrl.href.replace(/\/+$/, "") } : {}),
    ...(logoUrl ? { logoUrl: logoUrl.href } : {}),
    ...(footerText && footerText.length <= MAX_FOOTER_TEXT ? { footerText } : {}),
    ...(supportEmail && EMAIL_SHAPE.test(supportEmail) ? { supportEmail } : {}),
  };
}
