import "server-only";

/**
 * OAuth provider configuration for `@proteus/auth`. Every provider is
 * OPTIONAL — Proteus boots and email/password works with none of these set.
 * A provider is only "available" once both its Client ID and Client Secret
 * are present; setting only one of the pair is treated as a real
 * misconfiguration (someone half-configured it) and fails loudly, the same
 * posture `getMailEnv()` takes for `SMTP_HOST` vs `SMTP_FROM`.
 */

export interface GoogleOAuthEnv {
  clientId: string;
  clientSecret: string;
}

export interface MicrosoftOAuthEnv {
  clientId: string;
  clientSecret: string;
  /**
   * Which Microsoft accounts may sign in. Left unset here, Better Auth
   * itself defaults to `"common"` (both personal Microsoft accounts and
   * work/school Entra ID accounts) — deliberately not narrowed by Proteus,
   * since that's a per-product decision, not a Foundation one. See
   * packages/auth/AGENTS.md for the other valid values.
   */
  tenantId?: string;
}

export interface OAuthEnv {
  google: GoogleOAuthEnv | null;
  microsoft: MicrosoftOAuthEnv | null;
}

let cached: OAuthEnv | undefined;

function readPairOrNull(
  providerLabel: string,
  clientIdVar: string,
  clientSecretVar: string,
): { clientId: string; clientSecret: string } | null {
  const clientId = process.env[clientIdVar];
  const clientSecret = process.env[clientSecretVar];

  if (!clientId && !clientSecret) return null;
  if (!clientId || !clientSecret) {
    throw new Error(
      `${providerLabel} OAuth is partially configured: both ${clientIdVar} and ${clientSecretVar} must be set together, or neither (to leave ${providerLabel} disabled).`,
    );
  }
  return { clientId, clientSecret };
}

export function getOAuthEnv(): OAuthEnv {
  if (cached) return cached;

  const google = readPairOrNull("Google", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET");

  const microsoftPair = readPairOrNull(
    "Microsoft",
    "MICROSOFT_CLIENT_ID",
    "MICROSOFT_CLIENT_SECRET",
  );
  const microsoft = microsoftPair
    ? { ...microsoftPair, tenantId: process.env.MICROSOFT_TENANT_ID || undefined }
    : null;

  cached = { google, microsoft };
  return cached;
}
