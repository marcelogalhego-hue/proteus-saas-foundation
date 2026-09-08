// Shared runtime/environment configuration boundary.
export {
  SUPPORTED_LOCALES,
  DEFAULT_LOCALE,
  LOCALE_COOKIE_NAME,
  isSupportedLocale,
  resolveLocale,
  type Locale,
} from "./locale.js";

// Reverse-proxy Origin compatibility primitives (ADR-009). Client-safe and
// framework-agnostic on purpose: the single implementation reused by
// `packages/auth` (Better Auth API path) and `apps/web/proxy.ts` (Next.js
// Server Action / app-route path).
export {
  parseProxyCompatMode,
  resolveCompatOrigin,
  normalizeProxyCompatRequest,
  normalizeDuplicatedOrigin,
  isValidSerializedOrigin,
  type ProxyCompatMode,
} from "./proxy-compat.js";
