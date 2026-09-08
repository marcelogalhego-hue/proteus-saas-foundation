import "server-only";

import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { MailMessage } from "../index.js";

/**
 * Development-only "transport": never sends anything over the network.
 * Writes the fully-rendered email (HTML + plain text, including whatever
 * link/token it carries) to a local, gitignored directory on the server's
 * own filesystem, and logs a token-free pointer to it.
 *
 * This directory is never served over HTTP by any route in this repo —
 * "capture" here means a plain file on disk, not a running service. It is
 * never used when `NODE_ENV === "production"` (see `send-mail.ts`).
 */

function outboxDir(): string {
  return process.env.MAIL_DEV_OUTBOX_DIR ?? join(process.cwd(), ".dev-outbox");
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replaceAll(/(^-|-$)/g, "")
    .slice(0, 60);
}

export async function captureForDev(message: MailMessage): Promise<string> {
  const dir = outboxDir();
  await mkdir(dir, { recursive: true });

  const timestamp = new Date().toISOString().replaceAll(/[:.]/g, "-");
  const base = `${timestamp}__${slugify(message.to)}__${slugify(message.subject)}`;
  const htmlPath = join(dir, `${base}.html`);
  const textPath = join(dir, `${base}.txt`);

  await writeFile(htmlPath, message.html, "utf8");
  await writeFile(
    textPath,
    `To: ${message.to}\nSubject: ${message.subject}\n\n${message.text}\n`,
    "utf8",
  );

  // Deliberately no link/token here — open the file to read it.
  console.log(`[mail:dev] captured email for ${message.to} ("${message.subject}") → ${htmlPath}`);
  return htmlPath;
}
