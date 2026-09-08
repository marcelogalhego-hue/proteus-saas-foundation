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
