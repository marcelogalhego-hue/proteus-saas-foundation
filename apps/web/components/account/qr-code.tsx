"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";

/**
 * Renders a TOTP `otpauth://` URI as a QR code entirely in the browser
 * (`qrcode`'s browser build — no network request, no external QR service;
 * the secret embedded in the URI never leaves this tab). See
 * packages/auth/AGENTS.md for where `totpURI` comes from.
 */
export function QrCode({ data, size = 200 }: { data: string; size?: number }) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(data, { width: size, margin: 1 })
      .then((url) => {
        if (!cancelled) setDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setDataUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [data, size]);

  if (!dataUrl) {
    return (
      <div
        style={{ width: size, height: size }}
        className="flex items-center justify-center rounded-lg border border-border bg-muted text-xs text-muted-foreground"
      >
        Generating…
      </div>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element -- a locally generated data: URI, not a remote image next/image would optimize.
    <img
      src={dataUrl}
      alt="Scan this QR code with your authenticator app"
      width={size}
      height={size}
      className="rounded-lg border border-border"
    />
  );
}
