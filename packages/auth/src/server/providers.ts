import "server-only";

import { getOAuthEnv } from "@proteus/config/server";

/**
 * Which OAuth providers `apps/web` should offer on `/login` — computed from
 * config presence only, never from `better-auth`'s own types. Server-only:
 * `apps/web`'s login page calls this and passes plain booleans down to the
 * client `LoginForm`, so no environment variable ever needs to reach the
 * browser just to decide which buttons to render.
 */
export interface EnabledAuthProviders {
  google: boolean;
  microsoft: boolean;
}

export function getEnabledAuthProviders(): EnabledAuthProviders {
  const oauth = getOAuthEnv();
  return {
    google: oauth.google !== null,
    microsoft: oauth.microsoft !== null,
  };
}
