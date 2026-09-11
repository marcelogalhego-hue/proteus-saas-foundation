import "server-only";

export { getAuthEnv, resetAuthEnvForTest, type AuthEnv } from "./auth-env.js";
export { getMailEnv, type MailEnv } from "./mail-env.js";
export {
  getOAuthEnv,
  type OAuthEnv,
  type GoogleOAuthEnv,
  type MicrosoftOAuthEnv,
} from "./oauth-env.js";
export {
  getProxyCompatEnv,
  type ProxyCompatEnv,
  type ProxyCompatMode,
} from "./proxy-compat-env.js";
export {
  getStorageEnv,
  resetStorageEnvForTest,
  DEFAULT_STORAGE_MAX_BYTES,
  type StorageEnv,
  type StorageProviderKind,
} from "./storage-env.js";
export {
  getInviteEnv,
  resetInviteEnvForTest,
  DEFAULT_INVITE_TTL_HOURS,
  DEFAULT_INVITE_RESEND_COOLDOWN_SECONDS,
  type InviteEnv,
} from "./invite-env.js";
