/**
 * Proteus Mail — provider-neutral email contracts (see AGENTS.md).
 *
 * Zero runtime dependencies, zero secrets, zero transport code. Safe to
 * import from anywhere, including client bundles, mirroring the shape of
 * `@proteus/auth`'s root contracts export.
 */

/** A fully-rendered transactional email, ready to hand to a transport. */
export interface MailMessage {
  to: string;
  subject: string;
  /** Plain-text fallback. Always provided — never HTML-only. */
  text: string;
  html: string;
}

/**
 * The product identity a transactional email carries. Generic on purpose —
 * a Product supplies these values (via env, see `@proteus/config`'s
 * `parseMailBrandConfig`); the Foundation template only slots them in.
 */
export interface MailBrand {
  /** Application name (header text, sign-off, invite copy). */
  appName: string;
  /** Public base URL of the deployment, no trailing slash — what callers build absolute links against. */
  baseUrl?: string;
  /** Absolute http(s) header logo image URL. When set it replaces the text app name in the header. */
  logoUrl?: string;
  /** Short plain-text footer line. */
  footerText?: string;
  /** Support contact address shown in the footer. */
  supportEmail?: string;
}

/** The generic Foundation identity used when a caller supplies no brand. */
export const DEFAULT_MAIL_BRAND: MailBrand = Object.freeze({ appName: "Proteus" });
