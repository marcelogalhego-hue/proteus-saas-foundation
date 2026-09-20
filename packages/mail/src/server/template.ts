import { DEFAULT_MAIL_BRAND, type MailBrand } from "../index.js";

/**
 * Minimal shared layout for Proteus's transactional emails. Deliberately
 * plain: one heading, one short paragraph, one action (a button, or — for a
 * code-based flow like Email OTP, which has no link to click — a plainly
 * displayed code), one expiry/ignore note. Not a marketing template system
 * — see AGENTS.md.
 */
export interface TransactionalEmailContent {
  /** Short, neutral heading, e.g. "Verify your email". */
  heading: string;
  /** One or two sentences of context. */
  intro: string;
  /** A clickable action — omit when the email instead carries a `code`. */
  actionLabel?: string;
  actionUrl?: string;
  /** A short code the user types back in, e.g. a 6-digit sign-in code. */
  code?: string;
  /** e.g. "This link expires in 1 hour." Omit if the caller doesn't know. */
  expiryNote?: string;
  /** e.g. "If you didn't request this, you can safely ignore this email." */
  ignoreNote?: string;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/**
 * Pure (no `server-only` import, like `@proteus/invites`'s `src/server/*`)
 * so `node:test` can load it; the server-only boundary is the `./server`
 * barrel. `brand` defaults to the generic Foundation identity, so callers
 * that pass none render exactly what they always did.
 */
export function renderTransactionalEmail(
  content: TransactionalEmailContent,
  brand: MailBrand = DEFAULT_MAIL_BRAND,
): { text: string; html: string } {
  const { heading, intro, actionLabel, actionUrl, code, expiryNote, ignoreNote } = content;

  const textLines = [heading, "", intro, ""];
  if (code) textLines.push(`Code: ${code}`);
  else if (actionLabel && actionUrl) textLines.push(`${actionLabel}: ${actionUrl}`);
  if (expiryNote) textLines.push("", expiryNote);
  if (ignoreNote) textLines.push("", ignoreNote);
  if (brand.footerText || brand.supportEmail) textLines.push("");
  if (brand.footerText) textLines.push(brand.footerText);
  if (brand.supportEmail) textLines.push(`Support: ${brand.supportEmail}`);
  textLines.push("", `— ${brand.appName}`);
  const text = textLines.join("\n");

  const actionHtml = code
    ? `<tr><td style="padding-bottom:24px;"><div style="display:inline-block;background:#f4f4f5;color:#18181b;font-size:28px;font-weight:600;letter-spacing:0.3em;padding:14px 24px;border-radius:6px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">${escapeHtml(code)}</div></td></tr>`
    : actionLabel && actionUrl
      ? `<tr><td style="padding-bottom:24px;"><a href="${actionUrl}" style="display:inline-block;background:#2563eb;color:#ffffff;font-size:14px;font-weight:500;text-decoration:none;padding:10px 20px;border-radius:6px;">${escapeHtml(actionLabel)}</a></td></tr>`
      : "";

  const headerHtml = brand.logoUrl
    ? `<img src="${escapeHtml(brand.logoUrl)}" alt="${escapeHtml(brand.appName)}" style="display:block;max-height:40px;max-width:200px;border:0;">`
    : escapeHtml(brand.appName);

  const footerParts = [
    brand.footerText ? escapeHtml(brand.footerText) : "",
    brand.supportEmail
      ? `Support: <a href="mailto:${escapeHtml(brand.supportEmail)}" style="color:#71717a;">${escapeHtml(brand.supportEmail)}</a>`
      : "",
  ].filter(Boolean);
  const footerHtml = footerParts.length
    ? `<tr><td style="font-size:12px;line-height:1.5;color:#a1a1aa;padding-top:20px;">${footerParts.join("<br>")}</td></tr>`
    : "";

  const html = `<!doctype html>
<html>
  <body style="margin:0;padding:32px 16px;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      <tr>
        <td align="center">
          <table role="presentation" width="480" cellpadding="0" cellspacing="0" style="max-width:480px;width:100%;background:#ffffff;border-radius:8px;padding:32px;">
            <tr>
              <td style="font-size:14px;font-weight:600;color:#18181b;padding-bottom:16px;">${headerHtml}</td>
            </tr>
            <tr>
              <td style="font-size:18px;font-weight:600;color:#18181b;padding-bottom:8px;">${escapeHtml(heading)}</td>
            </tr>
            <tr>
              <td style="font-size:14px;line-height:1.6;color:#3f3f46;padding-bottom:24px;">${escapeHtml(intro)}</td>
            </tr>
            ${actionHtml}
            ${expiryNote ? `<tr><td style="font-size:13px;color:#71717a;padding-bottom:8px;">${escapeHtml(expiryNote)}</td></tr>` : ""}
            ${ignoreNote ? `<tr><td style="font-size:13px;color:#71717a;">${escapeHtml(ignoreNote)}</td></tr>` : ""}
            ${footerHtml}
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  return { text, html };
}
