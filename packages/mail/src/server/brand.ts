import "server-only";

import { parseMailBrandConfig } from "@proteus/config";
import { getAuthEnv } from "@proteus/config/server";

import type { MailBrand } from "../index.js";

/**
 * The runtime product identity for transactional email — the ONE place a
 * Product's mail branding is read (from env, via `@proteus/config`'s
 * `parseMailBrandConfig`, mirroring `PROTEUS_THEME_PRESET` /
 * `PROTEUS_POWERED_BY_*`). Read per call (cheap; matches how the theme
 * config is read at request time), so it is runtime-configurable.
 *
 * `baseUrl` is the Product's `PROTEUS_PUBLIC_URL` when set, else the
 * deployment's auth origin (`BETTER_AUTH_URL`) — callers building absolute
 * links (e.g. the invite acceptance URL) use this instead of reading either
 * env themselves.
 */
export function getMailBrand(): MailBrand {
  const config = parseMailBrandConfig(process.env);
  return {
    appName: config.appName,
    baseUrl: config.publicUrl ?? getAuthEnv().origin,
    ...(config.logoUrl ? { logoUrl: config.logoUrl } : {}),
    ...(config.footerText ? { footerText: config.footerText } : {}),
    ...(config.supportEmail ? { supportEmail: config.supportEmail } : {}),
  };
}
